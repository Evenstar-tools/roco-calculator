// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { preloadServerSnapshot } from "../../src/runtime/preload-snapshot.js";
import { loadServerSnapshot } from "../../src/runtime/load-snapshot.js";
import { preferredSnapshotUrl } from "../../src/runtime/public-resource-url.js";

afterEach(() => {
  document.querySelector('meta[name="roco-runtime-br"]')?.remove();
  document.head.querySelectorAll('link[rel="preload"]').forEach((link) => link.remove());
  vi.unstubAllEnvs();
});

test.each([
  ["cn", "/", "/data/runtime.json"],
  ["cn", "/pre/", "/pre/data/runtime.json"],
  ["global", "/global-assets/", "/global-assets/data/global-runtime.json"],
])("preloads only %s data at its own %s mount before the workspace requests it", (serverId, base, href) => {
  vi.stubEnv("BASE_URL", base);
  preloadServerSnapshot(serverId);
  preloadServerSnapshot(serverId);
  const links = [...document.head.querySelectorAll('link[rel="preload"]')];
  expect(links).toHaveLength(1);
  expect(links[0].getAttribute("href")).toBe(href);
  expect(links[0].getAttribute("as")).toBe("fetch");
  expect(links[0].crossOrigin).toBe("anonymous");
});

test("non-document callers can skip the optional hint", () => {
  expect(() => preloadServerSnapshot("cn", { document: null })).not.toThrow();
});

test("the formal CN preload and calculator use the same representation, with JSON fallback", async () => {
  const meta = document.createElement("meta");
  meta.name = "roco-runtime-br";
  document.head.append(meta);
  preloadServerSnapshot("cn");
  expect(document.querySelector('link[rel="preload"]').getAttribute("href")).toBe("/data/runtime.br");
  const valid = { meta: { id: "s4-2026-09-10", rulesVersion: "s4-2026-09-10" }, spirits: [] };
  const fetcher = vi.fn().mockResolvedValueOnce(new Response("invalid"))
    .mockResolvedValueOnce(Response.json(valid));
  expect(await loadServerSnapshot("cn", { fetcher })).toEqual(valid);
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/data/runtime.br", "/data/runtime.json"]);
  expect(preferredSnapshotUrl("/data/runtime.json", {
    location: { protocol: "app:" }, querySelector: () => meta,
  })).toBe("/data/runtime.json");
});
