import { describe, expect, test, vi } from "vitest";
import { createMetrics } from "../../src/analytics/metrics-core.js";
import { filterRumRequest } from "../../src/analytics/rum.js";

function harness(overrides = {}) {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  const send = vi.fn();
  const loadTransport = vi.fn(async () => ({ send }));
  let clock = 1000;
  let sequence = 0;
  const options = { enabled: true, storage: () => storage, now: () => clock, uuid: () => `uuid-${++sequence}`, loadTransport, ...overrides };
  return { metrics: createMetrics(options), options, send, loadTransport, advance: (ms) => { clock += ms; } };
}

describe("visitor metrics", () => {
  test("disabled collection never touches storage or loads the SDK", async () => {
    const storage = vi.fn();
    const h = harness({ enabled: false, storage });
    await h.metrics.start();
    h.metrics.track("download_click", "desktop");
    h.metrics.track("calculation_ready", "calculator", { result_kind: "damage" });
    h.metrics.track("lineup_use", "teams", { action: "apply_member", side: "attacker" });
    h.metrics.activity();
    expect(storage).not.toHaveBeenCalled();
    expect(h.loadTransport).not.toHaveBeenCalled();
  });

  test("starts once and distinguishes a page view from a session", async () => {
    const h = harness();
    await Promise.all([h.metrics.start(), h.metrics.start()]);
    expect(h.send.mock.calls.map(([event]) => event.name)).toEqual(["session_start", "page_view", "feature_view"]);
    const secondPage = createMetrics(h.options);
    await secondPage.start();
    expect(h.send.mock.calls.map(([event]) => event.name)).toEqual(["session_start", "page_view", "feature_view", "page_view", "feature_view"]);
    expect(h.loadTransport.mock.calls[0][0].visitorId).toBe(h.loadTransport.mock.calls[1][0].visitorId);
  });

  test("activity extends a session; 30 minutes of inactivity starts another", async () => {
    const h = harness();
    await h.metrics.start();
    h.advance(29 * 60 * 1000);
    h.metrics.activity();
    h.advance(29 * 60 * 1000);
    h.metrics.track("feature_view", "skills");
    expect(h.send.mock.calls.filter(([event]) => event.name === "session_start")).toHaveLength(1);
    h.advance(30 * 60 * 1000);
    h.metrics.track("download_click", "desktop");
    expect(h.send.mock.calls.filter(([event]) => event.name === "session_start")).toHaveLength(2);
  });

  test("allows only known events and fixed feature names", async () => {
    const h = harness();
    await h.metrics.start();
    h.send.mockClear();
    h.metrics.track("some-private-input", "calculator");
    h.metrics.track("feature_view", "private-team-name");
    h.metrics.track("lineup_use", "teams", { secret: "must not leave the browser" });
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(Object.keys(h.send.mock.calls[0][0]).sort()).toEqual(["at", "feature", "id", "name", "sessionId"]);
  });

  test("storage denial and SDK failure cannot break calculations", async () => {
    const h = harness({ storage: () => { throw new Error("denied"); }, loadTransport: async () => { throw new Error("offline"); } });
    await expect(h.metrics.start()).resolves.toBeUndefined();
    expect(() => h.metrics.track("calculation_ready")).not.toThrow();
  });

  test("filters unwanted SDK traffic and removes full source URLs", () => {
    expect(filterRumRequest({ url: "https://rumt-zh.com/collect" })).toBe(false);
    expect(filterRumRequest({ url: "https://rumt-zh.com/speed" })).toBe(false);
    const result = filterRumRequest({ url: "https://rumt-zh.com/collect/pv?originFrom=https%3A%2F%2Frococalc.top%2F%3Fsecret%3D1&referer=secret" });
    expect(result.url).not.toContain("secret");
    expect(new URL(result.url).searchParams.get("from")).toBe("https://rococalc.top/");
  });
});

test("route changes count one view per transition including browser back", async () => {
  const h = harness({ initialFeature: "deer" });
  await h.metrics.start();
  h.metrics.route("deer");
  h.metrics.route("calculator");
  h.metrics.route("calculator");
  h.metrics.route("deer");
  h.metrics.route("private-query");
  expect(h.send.mock.calls.filter(([e]) => e.name === "page_view").map(([e]) => e.feature)).toEqual(["deer", "calculator", "deer"]);
  expect(h.send.mock.calls.filter(([e]) => e.name === "feature_view")).toHaveLength(3);
  expect(h.send.mock.calls.filter(([e]) => e.name === "feature_view").map(([e]) => e.entry_source)).toEqual(["initial", "navigate", "reopen"]);
  expect(h.send.mock.calls.filter(([e]) => e.name === "session_start")).toHaveLength(1);
});

test("only controlled event metadata can leave the browser", async () => {
  const h = harness();
  await h.metrics.start();
  h.send.mockClear();
  h.metrics.track("calculation_ready", "calculator", { result_kind: "damage", secret: "private", entry_source: "private" });
  h.metrics.track("lineup_use", "teams", { action: "apply_member", side: "defender", member: { spiritId: "private" } });
  expect(h.send.mock.calls[0][0]).toMatchObject({ result_kind: "damage" });
  expect(h.send.mock.calls[1][0]).toMatchObject({ action: "apply_member", side: "defender" });
  expect(JSON.stringify(h.send.mock.calls)).not.toContain("private");
});


test("disposing metrics before SDK resolves destroys it without flushing queued events", async () => {
  let resolveTransport;
  const send = vi.fn();
  const destroy = vi.fn();
  const h = harness({ loadTransport: () => new Promise((resolve) => { resolveTransport = resolve; }) });
  const starting = h.metrics.start();
  await Promise.resolve();
  h.metrics.destroy();
  resolveTransport({ send, destroy });
  await starting;
  h.metrics.activity();
  h.metrics.track("calculation_ready");
  expect(send).not.toHaveBeenCalled();
  expect(destroy).toHaveBeenCalledOnce();
});

test("only fixed canonical URLs are collected without query or share payloads", async () => {
  const { metricsPageUrl } = await import("../../src/analytics/page-url.js");
  for (const [path, canonical] of [
    ["/", "/"], ["/cn", "/"], ["/cn/", "/"], ["/cn/?share=secret#team", "/"],
    ["/dianlu", "/"], ["/dianlu/", "/"], ["/en/?secret=1#team", "/en/"],
    ["/jp/", "/jp/"], ["/global/ja/", "/jp/"], ["/global/zh-CN/", "/global/zh-CN/"],
  ]) {
    const pageUrl = metricsPageUrl(`https://rococalc.top${path}`);
    expect(pageUrl, path).toBe(`https://rococalc.top${canonical}`);
    const result = filterRumRequest({ url: "https://rumt-zh.com/collect/events?originFrom=secret&referer=secret" }, pageUrl);
    expect(new URL(result.url).searchParams.get("from")).toBe(`https://rococalc.top${canonical}`);
    expect(result.url).not.toContain("secret");
  }
  for (const url of [
    "https://rococalc.top/unknown/", "https://rococalc.top/cn/tools/", "https://rococalc.top/cn-test/",
    "https://rococalc.top/pre/", "https://rococalc.top/preview/", "https://rococalc.top/pre/cn/",
    "https://other.example/cn/", "https://other.example/en/", "http://localhost/en/",
  ]) {
    expect(metricsPageUrl(url)).toBe(null);
    expect(filterRumRequest({ url: "https://rumt-zh.com/collect/events" }, url)).toBe(false);
  }
});

test("EN to JP navigation preserves queued event URLs and one shared session", async () => {
  let resolveTransport;
  const send = vi.fn();
  const h = harness({ pageUrl: "https://rococalc.top/en/", loadTransport: () => new Promise((resolve) => { resolveTransport = resolve; }) });
  const starting = h.metrics.start();
  await Promise.resolve();
  h.metrics.track("feature_view", "skills");
  h.metrics.page("https://rococalc.top/jp/");
  h.metrics.page("https://rococalc.top/jp/");
  h.metrics.track("calculation_ready", "calculator", { result_kind: "damage" });
  resolveTransport({ send });
  await starting;
  const events = send.mock.calls.map(([event]) => event);
  expect(events.filter(e => e.name === "session_start")).toHaveLength(1);
  expect(events.filter(e => e.name === "page_view").map(e => e.pageUrl)).toEqual(["https://rococalc.top/en/", "https://rococalc.top/jp/"]);
  expect(events.find(e => e.feature === "skills").pageUrl).toBe("https://rococalc.top/en/");
  expect(events.find(e => e.name === "calculation_ready").pageUrl).toBe("https://rococalc.top/jp/");
  expect(new Set(events.map(e => e.sessionId)).size).toBe(1);
});
