import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, test, vi } from "vitest";

const serviceWorkerSource = readFileSync("public/sw.js", "utf8");
const packageVersion = JSON.parse(readFileSync("package.json", "utf8")).version;

function requestKey(request) {
  return typeof request === "string" ? request : request.url;
}

function createHarness({ cached = {}, cachedRequestHeaders = {}, fetchImpl, clientPaths = ["/"], compressed = false, activePreview = false, retired = "" } = {}) {
  const listeners = {};
  const stores = new Map();
  const match = async (request, { ignoreVary = false } = {}) => {
    const key = requestKey(request);
    const response = cached[key];
    if (!response) return undefined;
    const vary = response.headers.get("vary");
    const requestedHeaders = new Headers(typeof request === "string" ? {} : request.headers);
    const storedHeaders = new Headers(cachedRequestHeaders[key]);
    if (!ignoreVary && vary && vary.split(",").some((header) => {
      const name = header.trim().toLowerCase();
      return name === "*" || requestedHeaders.get(name) !== storedHeaders.get(name);
    })) return undefined;
    return response;
  };
  const cacheApi = {
    keys: vi.fn(async (request) => {
      const key = requestKey(request);
      return cached[key] ? [{ url: key, headers: new Headers(cachedRequestHeaders[key]) }] : [];
    }),
    add: vi.fn(),
    addAll: vi.fn(async () => undefined),
    delete: vi.fn(async (request) => delete cached[requestKey(request)]),
    match: vi.fn(match),
    put: vi.fn(async (request, response) => {
      cached[requestKey(request)] = response;
      cachedRequestHeaders[requestKey(request)] = typeof request === "string" ? {} : request.headers;
    }),
  };
  const caches = {
    delete: vi.fn(async (key) => stores.delete(key)),
    keys: vi.fn(async () => [...stores.keys()]),
    match: vi.fn(async (request) => cached[requestKey(request)]),
    open: vi.fn(async (key) => {
      if (stores.has(key)) return stores.get(key);
      stores.set(key, cacheApi);
      return cacheApi;
    }),
  };
  const self = {
    addEventListener(type, listener) {
      listeners[type] = listener;
    },
    clients: {
      claim: vi.fn(async () => undefined),
      matchAll: vi.fn(async () => clientPaths.map((path) => ({ url: `https://calculator.test${path}` }))),
    },
    location: { origin: "https://calculator.test" },
    skipWaiting: vi.fn(async () => undefined),
  };
  const source = serviceWorkerSource.replace('const RETIRED_ENCOUNTER_HTML = "";', () => "const RETIRED_ENCOUNTER_HTML = " + JSON.stringify(retired) + ";");
  const worker = compressed ? source.replace("const COMPRESSED_CATALOG = false;", "const COMPRESSED_CATALOG = true;") : source;
  vm.runInNewContext(activePreview ? worker.replace("const PREVIEW_ACTIVE = false;", "const PREVIEW_ACTIVE = true;") : worker, {
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    Request,
    Headers,
    Response,
    caches,
    fetch: fetchImpl ?? vi.fn(),
    Promise,
    self,
  });
  return { cacheApi, caches, listeners, self, stores };
}

function dispatchFetch(listener, path, { mode = "cors", headers = {}, signal, request } = {}) {
  const background = [];
  let responsePromise;
  listener({
    request: request ?? {
      method: "GET",
      mode,
      signal,
      url: `https://calculator.test${path}`,
      headers: new Headers(headers),
    },
    respondWith(value) {
      responsePromise = Promise.resolve(value);
    },
    waitUntil(value) {
      background.push(Promise.resolve(value));
    },
  });
  return { background, responsePromise };
}

describe("service worker cache policy", () => {
  test("retirement overrides bookmarked pages, cached bundles and fresh dice data even offline", async () => {
    const paths = ["", "/", "/index.html?old=1", "/manual.html", "/data/dice.json", "/data/catalog.json", "/ui-Ab12_cd9.js"];
    const urls = paths.map(suffix => "/tools/s5-nature" + suffix);
    const fetchImpl = vi.fn().mockRejectedValue(new Error("offline"));
    const cached = Object.fromEntries(urls.map(url => ["https://calculator.test" + url, new Response("S5")]));
    const harness = createHarness({ cached, fetchImpl, retired: "奇遇性格计算已下线" });
    for (const [index, url] of urls.entries()) {
      const response = await dispatchFetch(harness.listeners.fetch, url).responsePromise;
      expect(response.status).toBe(index < 4 ? 200 : 404);
      expect(await response.text()).toBe(index < 4 ? "奇遇性格计算已下线" : "");
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(harness.caches.open).not.toHaveBeenCalled();
  });

  test("a verified S5 startup can activate the installed policy worker", async () => {
    const harness = createHarness();
    let activation;
    harness.listeners.message({ data: { type: "ACTIVATE_S5_TOOL_CACHE_POLICY", policy: "network-first-v2" },
      waitUntil(value) { activation = value; } });
    await activation;
    expect(harness.self.skipWaiting).toHaveBeenCalledOnce();
    for (const policy of ["network-first-v1", "unknown"]) {
      harness.listeners.message({ data: { type: "ACTIVATE_S5_TOOL_CACHE_POLICY", policy } });
    }
    expect(harness.self.skipWaiting).toHaveBeenCalledOnce();
  });

  test("S5 startup can confirm the network-first policy directly from its controlling worker", () => {
    const harness = createHarness();
    const reply = vi.fn();
    const waitUntil = vi.fn();
    harness.listeners.message({ data: { type: "GET_S5_TOOL_CACHE_POLICY" }, ports: [{ postMessage: reply }], waitUntil });
    expect(reply).toHaveBeenCalledWith({ type: "S5_TOOL_CACHE_POLICY", policy: "network-first-v2", path: "/tools/s5-nature/" });
    expect(waitUntil).not.toHaveBeenCalled();
    expect(harness.caches.open).not.toHaveBeenCalled();
  });

  test("active preview navigation bypasses both the retirement redirect and the stable cache", () => {
    const harness = createHarness({ activePreview: true, fetchImpl: vi.fn() });
    const event = dispatchFetch(harness.listeners.fetch, "/pre/?theme=s6", { mode: "navigate" });
    expect(event.responsePromise).toBeUndefined();
    expect(harness.caches.open).not.toHaveBeenCalled();
  });

  test.each(["/pre", "/pre/", "/pre/index.html", "/pre?source=pwa&theme=s5", "/pre/?theme=s5", "/pre/index.html?build-check=1",
    "/preview", "/preview/", "/preview/index.html?source=pwa", "/pre/dianlu/", "/pre/dianlu/index.html?source=pwa"])("retired preview navigation %s redirects without replaying stale preview HTML", async (path) => {
    const fetchImpl = vi.fn(async () => { throw new Error("offline"); });
    const harness = createHarness({ fetchImpl, cached: {
      [path]: new Response("old preview"),
      [`https://calculator.test${path}`]: new Response("old preview"),
      "/": new Response("current root"),
      "/dianlu/": new Response("current root"),
    } });
    const event = dispatchFetch(harness.listeners.fetch, path, { mode: "navigate" });
    const response = await event.responsePromise;
    expect(response?.status).toBe(301);
    const destination = new URL(path, "https://calculator.test");
    destination.pathname = path.startsWith("/pre/dianlu/") ? "/dianlu/" : "/";
    expect(response.headers.get("location")).toBe(destination.href);
    expect(event.background).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(harness.caches.open).not.toHaveBeenCalled();
    expect(harness.cacheApi.match).not.toHaveBeenCalled();
    const rootEvent = dispatchFetch(harness.listeners.fetch, destination.pathname + destination.search, { mode: "navigate" });
    if (destination.searchParams.has("build-check")) expect(rootEvent.responsePromise).toBeUndefined();
    else await expect((await rootEvent.responsePromise).text()).resolves.toBe("current root");
  });

  test.each(["/pre", "/pre/", "/pre/index.html", "/pre/redirect.js", "/pre/assets/main-Ab12_cd9.js", "/pre/data/runtime.json"])("preview non-navigation request %s bypasses the stable worker entirely", (path) => {
    const fetchImpl = vi.fn();
    const harness = createHarness({ fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, path);
    expect(event.responsePromise).toBeUndefined();
    expect(event.background).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(harness.caches.open).not.toHaveBeenCalled();
  });

  test("similarly named stable paths retain the existing worker policy", async () => {
    const response = new Response("stable path");
    const fetchImpl = vi.fn(async () => response);
    const harness = createHarness({ fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, "/prefix/");
    await expect(event.responsePromise).resolves.toBe(response);
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(harness.cacheApi.put).toHaveBeenCalledOnce();
  });
  test("visited asset messages cache lazy resources once and reject external/API/data URLs", async () => {
    const existing = "https://calculator.test/assets/main-Ab12_cd9.js";
    const lazy = "https://calculator.test/assets/GlobalWorkspace-NewBuild.js";
    const globalLazy = "https://calculator.test/global-assets/assets/GlobalWorkspace-NewBuild.js";
    const fetchImpl = vi.fn(async () => new Response("lazy chunk"));
    const harness = createHarness({ cached: { [existing]: new Response("existing build") }, fetchImpl });
    const reply = vi.fn();
    let caching;
    harness.listeners.message({
      data: { type: "CACHE_VISITED_ASSETS", urls: [existing, lazy, lazy, globalLazy, globalLazy + "#visited",
        "https://external.test/assets/other.js", "https://calculator.test/api/location",
        "https://calculator.test/data/runtime.json", "https://calculator.test/assets/../api/location",
        "https://calculator.test/global-assets/data/global-runtime.json", "https://calculator.test/global-assets/assets/../data/global-runtime.json",
        "https://calculator.test/pre/assets/preview.js",
        "blob:https://calculator.test/assets/module", null, {}] },
      ports: [{ postMessage: reply }],
      waitUntil(value) { caching = value; },
    });
    await caching;
    expect(fetchImpl.mock.calls.map(([input]) => requestKey(input))).toEqual([lazy, globalLazy]);
    expect(harness.cacheApi.put.mock.calls.map(([input]) => requestKey(input))).toEqual([lazy, globalLazy]);
    expect(reply).toHaveBeenCalledWith({ type: "VISITED_ASSETS_CACHED", failed: 0 });
  });

  test("visited asset failures settle independently and are reported without disrupting the worker", async () => {
    const harness = createHarness();
    const reply = vi.fn();
    harness.cacheApi.add.mockImplementation(async (url) => {
      if (url.endsWith("missing.js")) throw new Error("offline");
    });
    let caching;
    harness.listeners.message({ data: { type: "CACHE_VISITED_ASSETS", urls: ["/assets/loaded.js", "/assets/missing.js"] },
      ports: [{ postMessage: reply }], waitUntil(value) { caching = value; } });
    await caching;
    expect(harness.cacheApi.add).toHaveBeenCalledTimes(2);
    expect(reply).toHaveBeenCalledWith({ type: "VISITED_ASSETS_CACHED", failed: 1 });
    const waitUntil = vi.fn();
    harness.listeners.message({ data: { type: "OTHER_MESSAGE", urls: [] }, waitUntil });
    harness.listeners.message({ data: { type: "CACHE_VISITED_ASSETS", urls: "not-an-array" }, waitUntil });
    expect(waitUntil).not.toHaveBeenCalled();
  });

  test.each(["/en/", "/jp/", "/global/zh-CN/", "/global/ja/"])("Global first visit to %s caches its isolated shell/assets/runtime", async (shell) => {
    const fetchImpl = vi.fn(async input => new Response(input === shell
      ? '<script src="/global-assets/assets/main-Ab12_cd9.js"></script><link rel="stylesheet" href="/global-assets/assets/main-12345678.css">'
      : "global chunk"));
    const harness = createHarness({ clientPaths: [shell], fetchImpl });
    let install;
    harness.listeners.install({ waitUntil(value) { install = value; } });
    await install;
    expect(fetchImpl).toHaveBeenCalledWith(shell, { cache: "reload" });
    expect(fetchImpl).not.toHaveBeenCalledWith("/", expect.anything());
    expect(harness.cacheApi.add).not.toHaveBeenCalledWith("/data/runtime.json");
    expect(harness.cacheApi.addAll.mock.calls.flat(2)).not.toContain("/data/runtime.json");
    for (const chunk of ["main-Ab12_cd9.js", "main-12345678.css"]) {
      expect(await (await harness.cacheApi.match("https://calculator.test/global-assets/assets/" + chunk)).text()).toBe("global chunk");
    }
    expect(harness.cacheApi.add).toHaveBeenCalledWith("/global-assets/data/global-runtime.json");
  });

  test("CN first visit still prepares its runtime for offline startup", async () => {
    const harness = createHarness({ fetchImpl: vi.fn(async () => new Response("CN shell")) });
    let install;
    harness.listeners.install({ waitUntil(value) { install = value; } });
    await install;
    expect(harness.cacheApi.add).toHaveBeenCalledWith("/data/runtime.json");
  });

  test.each(["br", null])("the CN shell precaches one usable runtime with encoding %s", async (encoding) => {
    const fetchImpl = vi.fn(async (url) => url === "/data/runtime.br"
      ? new Response("{}", { headers: encoding ? { "Content-Encoding": encoding } : {} })
      : new Response('<meta name="roco-runtime-br" content="/data/runtime.br">'));
    const harness = createHarness({ clientPaths: ["/cn/"], fetchImpl });
    let install;
    harness.listeners.install({ waitUntil(value) { install = value; } });
    await install;
    if (encoding) {
      expect(harness.cacheApi.put).toHaveBeenCalledWith("/data/runtime.br", expect.any(Response));
      expect(harness.cacheApi.add).not.toHaveBeenCalledWith("/data/runtime.json");
    } else {
      expect(harness.cacheApi.add).toHaveBeenCalledWith("/data/runtime.json");
    }
  });

  test.each([200, 304])("a worker update reuses unchanged chunks and validates the runtime and icons (%i)", async status => {
    const existing = "/assets/calculator-core-Ab12_cd9.js";
    const added = "/assets/main-12345678.js";
    const runtime = "/data/runtime.br";
    const icon = "/app-icon-512.png";
    const fetchImpl = vi.fn(async (path, options) => {
      if (requestKey(path) === absolute(added)) return new Response("new code");
      if (path === runtime || path === icon) {
        expect(options.headers.get("If-None-Match")).toBe('"previous"');
        return new Response(status === 200 ? "updated" : null, { status, headers: { "content-encoding": "br" } });
      }
      return new Response(`<meta name="roco-runtime-br"><script src="${existing}"></script><script src="${added}"></script>`);
    });
    const absolute = path => `https://calculator.test${path}`;
    const harness = createHarness({ clientPaths: ["/", "/cn/"], fetchImpl, cached: {
      [absolute(existing)]: new Response("unchanged script"),
      [absolute(runtime)]: new Response("previous data", { headers: { etag: '"previous"', "content-encoding": "br" } }),
      [absolute(icon)]: new Response("previous icon", { headers: { etag: '"previous"' } }),
    } });
    let install;
    harness.listeners.install({ waitUntil(value) { install = value; } });
    await install;
    expect(harness.self.skipWaiting).toHaveBeenCalledOnce();
    const downloads = fetchImpl.mock.calls.map(([input]) => requestKey(input));
    expect(downloads).not.toContain(absolute(existing));
    expect(downloads.filter(path => path === absolute(added))).toHaveLength(1);
    expect(await (await harness.cacheApi.match(absolute(added))).text()).toBe("new code");
    expect(harness.cacheApi.add).not.toHaveBeenCalledWith("/data/runtime.json");
    for (const path of [runtime, icon]) {
      expect(fetchImpl.mock.calls.filter(([target]) => target === path)).toHaveLength(1);
      expect(harness.cacheApi.put.mock.calls.filter(([target]) => target === path)).toHaveLength(status === 200 ? 1 : 0);
    }
  });

  test("upgrading to an empty release cache copies matching chunks and server-validated data from the prior version", async () => {
    const chunk = "/assets/calculator-core-Ab12_cd9.js";
    const old = createHarness({ cached: {
      ["https://calculator.test" + chunk]: new Response("unchanged script"),
      "https://calculator.test/data/runtime.br": new Response("skill data", { headers: { etag: '"v1"', "content-encoding": "br" } }),
      "https://calculator.test/app-icon-512.png": new Response("old icon", { headers: { etag: '"v1"' } }),
    } });
    const fetchImpl = vi.fn(async (path, options) => {
      if (path === "/") return new Response(`<meta name="roco-runtime-br"><script src="${chunk}"></script>`);
      expect(options.headers.get("If-None-Match")).toBe('"v1"');
      return path === "/data/runtime.br" ? new Response(null, { status: 304 }) : new Response("new icon");
    });
    const harness = createHarness({ fetchImpl });
    harness.stores.set("rock-calculator-webapp-v2.2.5", old.cacheApi);
    harness.stores.set("another-tool", { match: () => { throw new Error("private"); } });
    let install;
    harness.listeners.install({ waitUntil(value) { install = value; } });
    await install;
    expect(fetchImpl.mock.calls.map(([input]) => requestKey(input))).not.toContain("https://calculator.test" + chunk);
    expect(await (await harness.cacheApi.match("https://calculator.test" + chunk)).text()).toBe("unchanged script");
    expect(await (await harness.cacheApi.match("https://calculator.test/data/runtime.br")).text()).toBe("skill data");
    expect(await (await harness.cacheApi.match("/app-icon-512.png")).text()).toBe("new icon");
  });

  test("an old tab cannot backfill an HTML fallback as a script or a stylesheet after a season change", async () => {
    const fetchImpl = vi.fn(async () => new Response("<!doctype html>", { headers: { "Content-Type": "text/html; charset=utf-8" } }));
    const harness = createHarness({ fetchImpl });
    const paths = ["/assets/main-OldSeason.js", "/assets/main-OldSeason.css"];
    const visited = dispatchVisited(harness.listeners.message, paths);
    await visited.completed;
    expect(visited.reply).toHaveBeenCalledWith({ type: "VISITED_ASSETS_CACHED", failed: 2 });
    for (const path of paths) {
      const response = await dispatchFetch(harness.listeners.fetch, path).responsePromise;
      expect(response?.ok).toBeFalsy();
    }
    expect(harness.cacheApi.add).not.toHaveBeenCalled();
    expect(harness.cacheApi.put).not.toHaveBeenCalled();
  });

  test("rollback repairs poisoned same-name and previous-release chunks, even on an offline reload", async () => {
    const path = "/assets/main-Rollback.js";
    const key = "https://calculator.test" + path;
    const poisoned = () => new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } });
    const fetchImpl = vi.fn(async (input, options) => {
      if (input === "/") return new Response(`<script src="${path}"></script>`);
      if (requestKey(input) === key && options?.cache === "no-cache") return new Response("restored script");
      return poisoned();
    });
    const harness = createHarness({ fetchImpl, cached: { [key]: poisoned() } });
    harness.stores.set("rock-calculator-webapp-previous", createHarness({ cached: { [key]: poisoned() } }).cacheApi);
    let install;
    harness.listeners.install({ waitUntil(value) { install = value; } });
    await install;
    fetchImpl.mockRejectedValue(new Error("offline"));
    expect(await (await dispatchFetch(harness.listeners.fetch, path).responsePromise).text()).toBe("restored script");
  });

  test.each(["/data/runtime.br", "/data/runtime.json"])("a cold %s entry revalidates the HTTP cache across seasons", async path => {
    const fetchImpl = vi.fn(async (_input, options) => new Response(options?.cache === "no-cache" ? "S6" : "S5"));
    const harness = createHarness({ fetchImpl });
    expect(await (await dispatchFetch(harness.listeners.fetch, path).responsePromise).text()).toBe("S6");
  });

  test("a lazy chunk recovers when only the browser HTTP cache contains the stale fallback", async () => {
    const path = "/assets/team-Rollback.js";
    const fetchImpl = vi.fn(async (_input, options) => options?.cache === "no-cache"
      ? new Response("team code")
      : new Response("retired path", { headers: { "Content-Type": "text/html" } }));
    const harness = createHarness({ fetchImpl });
    const load = () => dispatchFetch(harness.listeners.fetch, path).responsePromise;
    expect(await (await load()).text()).toBe("team code");
    expect(await (await load()).text()).toBe("team code");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("switching seasons with no previous validator refreshes both runtime formats before going offline", async () => {
    const fetchImpl = vi.fn(async (path, options) => {
      if (path === "/") return new Response('<meta name="roco-runtime-br">');
      // Missing Content-Encoding on .br forces the normal JSON fallback.
      return new Response(options?.cache === "no-cache" ? "S6" : "S5");
    });
    const harness = createHarness({ fetchImpl });
    harness.stores.set("rock-calculator-webapp-previous", createHarness().cacheApi);
    let install;
    harness.listeners.install({ waitUntil(value) { install = value; } });
    await install;
    for (const path of ["/data/runtime.br", "/data/runtime.json"]) {
      expect(fetchImpl).toHaveBeenCalledWith(path, { cache: "no-cache" });
    }
    expect(await (await harness.cacheApi.match("/data/runtime.json")).text()).toBe("S6");
  });

  test.each(["/data/runtime.br", "/data/runtime.json", "/global-assets/data/global-runtime.json",
    "/tools/s5-nature/data/catalog.json"])("fresh public data %s skips the network for five minutes only", async path => {
    const key = "https://calculator.test" + path;
    const rules = JSON.parse(readFileSync("edgeone.json", "utf8")).headers;
    const policy = rules.find(rule => rule.source === path).headers.find(h => h.key === "Cache-Control").value;
    expect(policy).toContain("max-age=300, s-maxage=300");
    const fetchImpl = vi.fn(async () => new Response("new"));
    const cached = { [key]: new Response("fresh", { headers: {
      date: new Date(Date.now() - 60000).toUTCString(), "cache-control": policy,
    } }) };
    const harness = createHarness({ cached, fetchImpl });
    const fresh = dispatchFetch(harness.listeners.fetch, path);
    expect(await (await fresh.responsePromise).clone().text()).toBe("fresh");
    expect(fresh.background).toHaveLength(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    cached[key].headers.set("age", "241");
    const expired = dispatchFetch(harness.listeners.fetch, path);
    expect(await (await expired.responsePromise).text()).toBe("new");
    await Promise.all(expired.background);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test.each(["/data/runtime.br", "/tools/s5-nature/data/catalog.json"])("a dated 304 on %s starts a new five-minute window once", async path => {
    const key = "https://calculator.test" + path;
    const cached = { [key]: new Response("copy", { headers: {
      "cache-control": "public, max-age=300, must-revalidate",
      date: new Date(Date.now() - 305000).toUTCString(), etag: '"prior"', age: "500",
    } }) };
    const fetchImpl = vi.fn(async () => new Response(null, { status: 304, headers: {
      date: new Date().toUTCString(), age: "12",
    } }));
    const harness = createHarness({ cached, fetchImpl });
    for (let i = 0; i < 2; i++) {
      const result = await dispatchFetch(harness.listeners.fetch, path).responsePromise;
      expect(await result.clone().text()).toBe("copy");
      expect(result.headers.get("age")).toBe("12");
    }
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(harness.cacheApi.put).toHaveBeenCalledOnce();
  });

  test.each(["unchanged", "offline"])("expired public data retains its validated or offline copy (%s)", async mode => {
    const path = "/data/runtime.br";
    const old = new Response("copy", { headers: {
      "cache-control": "public, max-age=300, must-revalidate",
      date: new Date(Date.now() - 301000).toUTCString(), etag: '"prior"',
    } });
    const fetchImpl = vi.fn(async () => {
      if (mode === "offline") throw new Error("offline");
      return new Response(null, { status: 304 });
    });
    const harness = createHarness({ cached: { ["https://calculator.test" + path]: old }, fetchImpl });
    expect(await dispatchFetch(harness.listeners.fetch, path).responsePromise).toBe(old);
    expect(fetchImpl.mock.calls[0][1].headers.get("if-none-match")).toBe('"prior"');
    expect(harness.cacheApi.put).not.toHaveBeenCalled();
  });

  test.each([
    [{ age: "302" }, {}],
    [{ "cache-control": "private, max-age=300" }, {}],
    [{ "cache-control": "public, no-cache, max-age=300" }, {}],
    [{}, { cache: "reload" }],
    [{}, { headers: { "if-none-match": '"force"' } }],
  ])("a stale edge copy or explicit validation must contact the network (%j, %j)", async (headers, init) => {
    const path = "/data/runtime.json";
    const key = "https://calculator.test" + path;
    const fetchImpl = vi.fn(async () => new Response("new"));
    const cached = { [key]: new Response("old", { headers: {
      date: new Date().toUTCString(), "cache-control": "public, max-age=300", ...headers,
    } }) };
    const harness = createHarness({ cached, fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, path, { request: new Request(key, init) });
    await event.responsePromise;
    await Promise.all(event.background);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test.each(["br", "no-header", "bad-body", "offline"])("S5 catalog %s uses the original cache key and a verified response", async mode => {
    const path = "/tools/s5-nature/data/catalog.json";
    const key = "https://calculator.test" + path;
    const data = JSON.stringify({ skills: ["水弹枪"] });
    const fetchImpl = vi.fn(async request => {
      if (String(request).endsWith("/catalog.br")) {
        if (mode === "offline") throw new Error("offline");
        return new Response(mode === "bad-body" ? "<html>" : data, { headers: {
          "content-type": "application/json", "content-encoding": mode === "no-header" ? "identity" : "br",
        } });
      }
      if (mode === "offline") throw new Error("offline");
      return new Response(data);
    });
    const harness = createHarness({ compressed: true, fetchImpl, cached: mode === "offline" ? { [key]: new Response(data) } : {} });
    const result = await dispatchFetch(harness.listeners.fetch, path).responsePromise;
    expect(await result.clone().text()).toBe(data);
    expect(fetchImpl).toHaveBeenCalledTimes(mode === "br" ? 1 : 2);
    expect(await (await harness.cacheApi.match(key)).text()).toBe(data);
  });

  test("activation removes only obsolete caches owned by this application", async () => {
    const harness = createHarness();
    const current = /const CACHE_NAME = "([^"]+)"/.exec(serviceWorkerSource)[1];
    for (const key of [current, "rock-calculator-webapp-v2.2.5", "another-tool-cache"]) harness.stores.set(key, harness.cacheApi);
    let activation;
    harness.listeners.activate({ waitUntil(value) { activation = value; } });
    await activation;
    expect(harness.caches.delete.mock.calls).toEqual([["rock-calculator-webapp-v2.2.5"]]);
  });

  test.each(["/en/", "/jp/", "/global/zh-CN/", "/global/ja/", "/cn/"])("offline %s returns its own shell", async (path) => {
    const target = new Response(path);
    const harness = createHarness({ cached: { [path]: target, "/": new Response("CN root") }, fetchImpl: vi.fn(async () => { throw new Error("offline"); }) });
    const event = dispatchFetch(harness.listeners.fetch, `${path}?source=pwa`, { mode: "navigate" });
    await expect(event.responsePromise).resolves.toBe(target);
  });

  test.each(["/en/", "/jp/"])("Global offline navigation %s cannot return a cached CN shell", async (shell) => {
    const harness = createHarness({ cached: { "/": new Response("CN root") }, fetchImpl: vi.fn(async () => { throw new Error("offline"); }) });
    const event = dispatchFetch(harness.listeners.fetch, shell, { mode: "navigate" });
    expect((await event.responsePromise).type).toBe("error");
  });

  test.each([
    ["/global/ja/", "/en/"],
    ["/jp/", "/en/"],
    ["/en/", "/jp/"],
    ["/en/", "/global/zh-CN/"],
    ["/global/zh-CN/", "/global/ja/"],
  ])("offline locale navigation %s can reuse the same-server shell %s", async (path, cachedPath) => {
    const target = new Response("Global shell");
    const harness = createHarness({ cached: { [cachedPath]: target, "/": new Response("CN") }, fetchImpl: vi.fn(async () => { throw new Error("offline"); }) });
    const event = dispatchFetch(harness.listeners.fetch, path, { mode: "navigate" });
    await expect(event.responsePromise).resolves.toBe(target);
  });

  test.each(["/cn/", "/", "/global/fr/", "/unknown/"])("offline %s cannot borrow a Global shell", async (path) => {
    const harness = createHarness({ cached: { "/en/": new Response("Global shell") }, fetchImpl: vi.fn(async () => { throw new Error("offline"); }) });
    const event = dispatchFetch(harness.listeners.fetch, path, { mode: "navigate" });
    expect((await event.responsePromise).type).toBe("error");
  });

  test("location responses bypass all SW and browser caches", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"countryCode":"JP"}'));
    const harness = createHarness({ fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, "/api/location");
    await event.responsePromise;
    expect(fetchImpl).toHaveBeenCalledWith(expect.objectContaining({ url: "https://calculator.test/api/location" }), { cache: "no-store" });
    expect(harness.caches.open).not.toHaveBeenCalled();
    expect(harness.cacheApi.put).not.toHaveBeenCalled();
  });

  test("uses a cache version matching the application release", () => {
    const cacheName = /const CACHE_NAME = "([^"]+)"/.exec(serviceWorkerSource)?.[1];
    expect(cacheName).toMatch(new RegExp(`^rock-calculator-webapp-v${packageVersion.replaceAll(".", "\\.")}(?:-[a-z0-9-]+)?$`));
  });

  test.each(["/data/runtime.json", "/global-assets/data/global-runtime.json"])("returns cached %s immediately and refreshes it in the background", async (runtime) => {
    let resolveNetwork;
    const cachedResponse = new Response("cached-runtime");
    const networkResponse = new Response("fresh-runtime");
    const fetchImpl = vi.fn(
      () => new Promise((resolve) => {
        resolveNetwork = resolve;
      }),
    );
    const harness = createHarness({
      cached: {
        [`https://calculator.test${runtime}`]: cachedResponse,
      },
      fetchImpl,
    });
    const event = dispatchFetch(
      harness.listeners.fetch,
      runtime,
    );

    await expect(event.responsePromise).resolves.toBe(cachedResponse);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    resolveNetwork(networkResponse);
    await Promise.all(event.background);
    expect(harness.cacheApi.put).toHaveBeenCalledWith(
      expect.objectContaining({
        url: `https://calculator.test${runtime}`,
      }),
      expect.anything(),
    );
  });

  test.each(["/data/runtime.json", "/tools/s5-nature/data/catalog.json?v=reviewed"])(
    "validates the Cache Storage copy of %s even after the HTTP cache is gone", async path => {
      const cached = new Response("current dataset", { headers: { etag: '"v1"' } });
      const fetchImpl = vi.fn(async (_request, options) => {
        expect(options.headers.get("if-none-match")).toBe('"v1"');
        return new Response(null, { status: 304 });
      });
      const harness = createHarness({ cached: { [`https://calculator.test${path}`]: cached }, fetchImpl });
      const event = dispatchFetch(harness.listeners.fetch, path);
      expect(await event.responsePromise).toBe(cached);
      await Promise.all(event.background);
      expect(fetchImpl).toHaveBeenCalledOnce();
      expect(harness.cacheApi.put).not.toHaveBeenCalled();
    });

  test.each(["/", "/cn/?from=old", "/dianlu/", "/en/"])(
    "navigation revalidates the HTTP-cached shell %s after the worker takes over",
    async (path) => {
      const cachedResponse = new Response("old-page");
      const networkResponse = new Response("new-page");
      const fetchImpl = vi.fn(async (_input, options) =>
        options?.cache === "no-cache" ? networkResponse : new Response("stale HTML within max-age"));
      const harness = createHarness({ cached: { [path]: cachedResponse }, fetchImpl });
      const event = dispatchFetch(harness.listeners.fetch, path, { mode: "navigate" });

      await expect(event.responsePromise).resolves.toBe(networkResponse);
      expect(fetchImpl).toHaveBeenCalledOnce();
      expect(harness.cacheApi.put).toHaveBeenCalledWith(
        expect.objectContaining({ url: "https://calculator.test" + path }),
        expect.anything(),
      );
    },
  );

  test.each(["/tools/s5-nature/matchup-ui.mjs", "/tools/s5-nature/matchup.css", "/tools/s5-nature/data/catalog.json"])(
    "S5 %s waits for the online revision instead of mixing cached resources with new HTML", async (path) => {
      const key = `https://calculator.test${path}`;
      const network = deferred();
      const fetchImpl = vi.fn(() => network.promise);
      const harness = createHarness({ cached: { [key]: new Response("old S5 revision") }, fetchImpl });
      const event = dispatchFetch(harness.listeners.fetch, path);
      let settled = false;
      event.responsePromise.then(() => { settled = true; });
      await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
      expect(settled).toBe(false);
      expect(event.background).toEqual([]);
      expect(fetchImpl).toHaveBeenCalledWith(expect.objectContaining({ url: key }), { cache: "no-cache", signal: expect.any(AbortSignal) });

      network.resolve(new Response("current S5 revision"));
      await expect((await event.responsePromise).text()).resolves.toBe("current S5 revision");
      expect(harness.cacheApi.put).toHaveBeenCalledOnce();
      fetchImpl.mockRejectedValue(new Error("offline"));
      const offline = dispatchFetch(harness.listeners.fetch, path);
      await expect((await offline.responsePromise).text()).resolves.toBe("current S5 revision");
    });

  test.each(["/tools/s5-nature/ui.mjs", "/tools/s5-nature/styles.css", "/tools/s5-nature/data/traits.json"])(
    "S5 %s keeps the previously cached revision available offline", async (path) => {
      const harness = createHarness({
        cached: { [`https://calculator.test${path}`]: new Response("offline S5 revision") },
        fetchImpl: vi.fn(async () => { throw new Error("offline"); }),
      });
      const event = dispatchFetch(harness.listeners.fetch, path);
      await expect((await event.responsePromise).text()).resolves.toBe("offline S5 revision");
      expect(harness.cacheApi.put).not.toHaveBeenCalled();
      expect(event.background).toEqual([]);
    });

  test.each(["/tools/s5-nature/ui-Ab12_cd9.js", "/tools/s5-nature/assets/ui-Ab12_cd9.css"])(
    "S5 content-addressed %s reuses the exact cached revision without networking", async (path) => {
      const cachedResponse = new Response("cached S5 bundle");
      const fetchImpl = vi.fn();
      const harness = createHarness({ cached: { [`https://calculator.test${path}`]: cachedResponse }, fetchImpl });
      await expect(dispatchFetch(harness.listeners.fetch, path).responsePromise).resolves.toBe(cachedResponse);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(harness.cacheApi.put).not.toHaveBeenCalled();
    });

  test.each([
    ["cached", true, 4000],
    ["uncached", false, 65000],
  ])("a truly pending %s S5 request reaches its deadline and never caches a late response", async (_, hasCached, deadline) => {
    vi.useFakeTimers();
    try {
      const path = "/tools/s5-nature/data/catalog.json?v=current";
      const key = `https://calculator.test${path}`;
      const cached = hasCached ? { [key]: new Response("current cached data") } : {};
      const network = deferred();
      const fetchImpl = vi.fn(() => network.promise);
      const harness = createHarness({ cached, fetchImpl });
      const event = dispatchFetch(harness.listeners.fetch, path);
      let settled = false;
      event.responsePromise.then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(deadline - 1);
      expect(fetchImpl).toHaveBeenCalledOnce();
      expect(settled).toBe(false);
      expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const response = await event.responsePromise;
      if (hasCached) await expect(response.text()).resolves.toBe("current cached data");
      else expect(response.type).toBe("error");
      expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(true);
      network.resolve(new Response("late data must be discarded"));
      await vi.advanceTimersByTimeAsync(0);
      expect(harness.cacheApi.put).not.toHaveBeenCalled();
      expect(harness.caches.match).not.toHaveBeenCalled();
      expect(event.background).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("S5 also reaches its cached deadline when response headers arrive but the body hangs", async () => {
    vi.useFakeTimers();
    let body;
    try {
      const path = "/tools/s5-nature/data/catalog.json?v=current";
      const networkResponse = new Response(new ReadableStream({ start(controller) { body = controller; } }));
      const harness = createHarness({ cached: { [`https://calculator.test${path}`]: new Response("complete cached data") },
        fetchImpl: vi.fn(async () => networkResponse) });
      const event = dispatchFetch(harness.listeners.fetch, path);
      await vi.advanceTimersByTimeAsync(4000);
      await expect((await event.responsePromise).text()).resolves.toBe("complete cached data");
      expect(harness.cacheApi.put).not.toHaveBeenCalled();
      body.enqueue(new TextEncoder().encode("late body"));
      body.close();
      body = null;
      await networkResponse.arrayBuffer();
      await vi.advanceTimersByTimeAsync(0);
      expect(harness.cacheApi.put).not.toHaveBeenCalled();
    } finally {
      body?.close();
      vi.useRealTimers();
    }
  });

  test("an uncached S5 catalog can finish a slow body transfer and be served offline", async () => {
    vi.useFakeTimers();
    let body;
    try {
      const path = "/tools/s5-nature/data/catalog.json";
      const response = new Response(new ReadableStream({ start(controller) { body = controller; } }));
      const fetchImpl = vi.fn(async () => response);
      const harness = createHarness({ fetchImpl });
      const event = dispatchFetch(harness.listeners.fetch, path);
      await vi.advanceTimersByTimeAsync(35000);
      expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(false);
      expect(harness.cacheApi.put).not.toHaveBeenCalled();
      body.enqueue(new TextEncoder().encode("complete catalog"));
      body.close();
      body = null;
      await expect((await event.responsePromise).text()).resolves.toBe("complete catalog");
      expect(harness.cacheApi.put).toHaveBeenCalledOnce();
      fetchImpl.mockRejectedValue(new Error("offline"));
      const offline = dispatchFetch(harness.listeners.fetch, path);
      await expect((await offline.responsePromise).text()).resolves.toBe("complete catalog");
    } finally {
      body?.close();
      vi.useRealTimers();
    }
  });

  test("an uncached S5 bundle is stored only after its body is complete and reused on the next visit", async () => {
    const path = "/tools/s5-nature/ui-Ab12_cd9.js";
    let body;
    const networkResponse = new Response(new ReadableStream({ start(controller) { body = controller; } }));
    const fetchImpl = vi.fn(async () => networkResponse);
    const harness = createHarness({ fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, path);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    expect(harness.cacheApi.put).not.toHaveBeenCalled();
    body.enqueue(new TextEncoder().encode("complete bundle"));
    body.close();
    await expect((await event.responsePromise).text()).resolves.toBe("complete bundle");
    await expect((await dispatchFetch(harness.listeners.fetch, path).responsePromise).text()).resolves.toBe("complete bundle");
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(harness.cacheApi.put).toHaveBeenCalledOnce();
  });

  test.each([
    ["/tools/s5-nature/data/catalog.json?v=new", "/tools/s5-nature/data/catalog.json?v=old"],
    ["/tools/s5-nature/ui-NewBuild.js", "/tools/s5-nature/ui-OldBuild.js"],
  ])("S5 %s never borrows a different revision at %s", async (path, previous) => {
    const harness = createHarness({ cached: { [`https://calculator.test${previous}`]: new Response("previous revision") },
      fetchImpl: vi.fn(async () => { throw new Error("offline"); }) });
    expect((await dispatchFetch(harness.listeners.fetch, path).responsePromise).type).toBe("error");
    expect(harness.cacheApi.match.mock.calls).toEqual([[expect.objectContaining({ url: `https://calculator.test${path}` })]]);
    expect(harness.caches.match).not.toHaveBeenCalled();
  });

  test("a S5 HTTP 404 remains visible and neither reads back nor overwrites successful cached data", async () => {
    const path = "/tools/s5-nature/data/catalog.json?v=current";
    const cachedResponse = new Response("cached data");
    const harness = createHarness({ cached: { [`https://calculator.test${path}`]: cachedResponse },
      fetchImpl: vi.fn(async () => new Response("missing resource", { status: 404 })) });
    const response = await dispatchFetch(harness.listeners.fetch, path).responsePromise;
    expect(response.status).toBe(404);
    await expect(response.text()).resolves.toBe("missing resource");
    expect(harness.cacheApi.put).not.toHaveBeenCalled();
    await expect(cachedResponse.text()).resolves.toBe("cached data");
  });

  test.each(["/tools/other-tool/ui.mjs", "/tools/s5-nature-other/ui.mjs"])(
    "S5 network-first rule leaves the existing stale-while-revalidate policy for %s", async (path) => {
      const network = deferred();
      const fetchImpl = vi.fn(() => network.promise);
      const harness = createHarness({ cached: { [`https://calculator.test${path}`]: new Response("cached tool") }, fetchImpl });
      const event = dispatchFetch(harness.listeners.fetch, path);
      await expect((await event.responsePromise).text()).resolves.toBe("cached tool");
      expect(fetchImpl).toHaveBeenCalledWith(expect.objectContaining({ url: `https://calculator.test${path}` }));
      network.resolve(new Response("updated tool"));
      await Promise.all(event.background);
      expect(harness.cacheApi.put).toHaveBeenCalledOnce();
    });

  test("an uncached offline S5 module cannot receive the calculator HTML fallback", async () => {
    const harness = createHarness({ cached: { "/": new Response("calculator shell") },
      fetchImpl: vi.fn(async () => { throw new Error("offline"); }) });
    const event = dispatchFetch(harness.listeners.fetch, "/tools/s5-nature/ui.mjs");
    expect((await event.responsePromise).type).toBe("error");
  });

  test("keeps the most recent runtime available when the network fails", async () => {
    const cachedResponse = new Response("cached-runtime");
    const harness = createHarness({
      cached: {
        "https://calculator.test/data/runtime.json": cachedResponse,
      },
      fetchImpl: vi.fn(async () => {
        throw new Error("offline");
      }),
    });
    const event = dispatchFetch(
      harness.listeners.fetch,
      "/data/runtime.json",
    );

    await expect(event.responsePromise).resolves.toBe(cachedResponse);
    await expect(Promise.all(event.background)).resolves.toBeDefined();
  });
});


describe("repeat requests and cache failures", () => {
  test.each(["/assets/main-Ab12_cd9.js", "/data/runtime.json"])(
    "EdgeOne's public GET and preflight Vary set permits only same-origin GET variants for %s", async path => {
      const key = `https://calculator.test${path}`;
      const entry = new Response("public bytes", { headers: {
        vary: "Origin, Access-Control-Request-Headers, Access-Control-Request-Method", etag: '"v1"',
      } });
      const headers = { origin: "https://calculator.test" };
      for (const saved of [{}, { origin: "https://other.test" }, { "access-control-request-method": "POST" }]) {
        const harness = createHarness({ cached: { [key]: entry }, cachedRequestHeaders: { [key]: saved },
          fetchImpl: vi.fn(async () => { throw new Error("offline"); }) });
        const event = dispatchFetch(harness.listeners.fetch, path, { headers });
        const result = await event.responsePromise;
        if (Object.keys(saved).length) expect(result).toBeFalsy();
        else expect(result).toBe(entry);
        await Promise.all(event.background);
      }
    });

  test.each(["/data/runtime.json", "/data/global-runtime.json", "/data/user-release-notes.json",
    "/global-assets/data/global-runtime.json", "/global-assets/data/user-release-notes.json"])(
    "fixed static JSON %s reuses either Origin variant offline and still refreshes online", async (path) => {
      const key = `https://calculator.test${path}`;
      for (const [savedOrigin, requestOrigin] of [[null, "https://calculator.test"], ["https://calculator.test", null]]) {
        const cachedResponse = new Response("cached static data", { headers: { Vary: "Origin" } });
        const fetchImpl = vi.fn(async () => new Response("latest static data"));
        const harness = createHarness({ cached: { [key]: cachedResponse }, fetchImpl,
          cachedRequestHeaders: { [key]: savedOrigin ? { Origin: savedOrigin } : {} } });
        const event = dispatchFetch(harness.listeners.fetch, path, { headers: requestOrigin ? { Origin: requestOrigin } : {} });
        await expect(event.responsePromise).resolves.toBe(cachedResponse);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        await Promise.all(event.background);
        expect(harness.cacheApi.put).toHaveBeenCalledTimes(1);

        fetchImpl.mockRejectedValue(new Error("offline"));
        const offline = createHarness({ cached: { [key]: cachedResponse }, fetchImpl,
          cachedRequestHeaders: { [key]: savedOrigin ? { Origin: savedOrigin } : {} } });
        const retry = dispatchFetch(offline.listeners.fetch, path, { headers: requestOrigin ? { Origin: requestOrigin } : {} });
        await expect(retry.responsePromise).resolves.toBe(cachedResponse);
        await expect(Promise.all(retry.background)).resolves.toBeDefined();
      }
    });

  test.each([
    ["/data/runtime.json", "Origin, Accept-Language", "https://calculator.test"],
    ["/data/user-release-notes.json", "*", "https://calculator.test"],
    ["/global-assets/data/global-runtime.json", "Origin", "https://external.test"],
    ["/data/runtime.json?user=private", "Origin", "https://calculator.test"],
    ["/data/user-preferences.json", "Origin", "https://calculator.test"],
    ["/data/runtime.json", "Origin", "https://calculator.test", "Bearer private"],
  ])("static data compatibility does not bypass %s with %s from %s", async (path, vary, origin, authorization) => {
    const fetchImpl = vi.fn(async () => { throw new Error("offline"); });
    const harness = createHarness({
      cached: { [`https://calculator.test${path}`]: new Response("isolated data", { headers: { Vary: vary } }) },
      fetchImpl,
    });
    const event = dispatchFetch(harness.listeners.fetch, path, { headers: { Origin: origin,
      ...(authorization ? { Authorization: authorization } : {}) } });
    expect(await event.responsePromise).toBeFalsy();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["/data/runtime.json", "/global-assets/data/global-runtime.json"],
    ["/global-assets/data/global-runtime.json", "/data/runtime.json"],
    ["/data/user-release-notes.json", "/global-assets/data/user-release-notes.json"],
  ])("missing %s cannot borrow the static data cached at %s", async (path, otherPath) => {
    const harness = createHarness({
      cached: { [`https://calculator.test${otherPath}`]: new Response("other region", { headers: { Vary: "Origin" } }) },
      fetchImpl: vi.fn(async () => { throw new Error("offline"); }),
    });
    const event = dispatchFetch(harness.listeners.fetch, path, { headers: { Origin: "https://calculator.test" } });
    expect(await event.responsePromise).toBeFalsy();
  });

  test.each(["/assets/main-Ab12_cd9.js", "/assets/main-12345678.css", "/global-assets/assets/main-Ab12_cd9.js", "/global-assets/assets/main-12345678.css"])("offline module request reuses the Origin-only precache variant for %s", async (path) => {
    const cachedResponse = new Response("precached build", { headers: { Vary: "Origin" } });
    const fetchImpl = vi.fn(async () => { throw new Error("offline"); });
    const harness = createHarness({ cached: { [`https://calculator.test${path}`]: cachedResponse }, fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, path, { headers: { Origin: "https://calculator.test" } });
    await expect(event.responsePromise).resolves.toBe(cachedResponse);
    expect(harness.cacheApi.match.mock.calls).toHaveLength(2);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test.each([
    ["/assets/main-Ab12_cd9.js", "Origin, Accept-Language", "https://calculator.test"],
    ["/assets/main-Ab12_cd9.js", "*", "https://calculator.test"],
    ["/assets/main-Ab12_cd9.js", "Origin", "https://external.test"],
    ["/assets/main.js", "Origin", "https://calculator.test"],
    ["/data/user-preferences.json", "Origin", "https://calculator.test"],
  ])("does not bypass Vary for %s with %s from %s", async (path, vary, origin) => {
    const cachedResponse = new Response("different variant", { headers: { Vary: vary } });
    const fetchImpl = vi.fn(async () => { throw new Error("offline"); });
    const harness = createHarness({ cached: { [`https://calculator.test${path}`]: cachedResponse }, fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, path, { headers: { Origin: origin } });
    expect(await event.responsePromise).toBeFalsy();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test.each(["/assets/index-Ab12_cd9.js", "/assets/index-12345678.css", "/global-assets/assets/index-Ab12_cd9.js", "/global-assets/assets/index-12345678.css", "/app-icon-192.png", "/app-icon-512.png"])("serves %s without a redundant network request", async (path) => {
    const cachedResponse = new Response("cached");
    const fetchImpl = vi.fn();
    const harness = createHarness({ cached: { [`https://calculator.test${path}`]: cachedResponse }, fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, path);
    await expect(event.responsePromise).resolves.toBe(cachedResponse);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("fetches and stores a previously unseen build asset", async () => {
    const response = new Response("new build");
    const fetchImpl = vi.fn(async () => response);
    const harness = createHarness({ fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, "/assets/index-NewBuild.js");
    await expect(event.responsePromise).resolves.toBe(response);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(harness.cacheApi.put).toHaveBeenCalledTimes(1);
  });

  test.each([
    "/assets/spirits/spirit_0123456789abcdef.png",
    "/assets/stats/physical-attack.png",
    "/assets/elements/fire.png",
    "/global-assets/assets/stats/hp.png",
    "/global-assets/assets/elements/dark.png",
  ])("serves cached %s without touching the network", async (url) => {
    const response = new Response("portrait", { headers: { "Content-Type": "image/png" } });
    const fetchImpl = vi.fn();
    const harness = createHarness({ cached: { [`https://calculator.test${url}`]: response }, fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, url);
    await expect((await event.responsePromise).text()).resolves.toBe("portrait");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(harness.caches.open).toHaveBeenCalledWith(url.includes("/spirits/")
      ? "rock-calculator-images-__IMAGE_DIGEST__" : "rock-calculator-images-icons-__ICON_DIGEST__");
  });

  test.each([
    "/assets/skills/skill_0123456789abcdef.png",
    "/global-assets/assets/spirits/spirit_0123456789abcdef.png",
    "/assets/skills/skill_preview_s5_dream-building.png",
    "/global-assets/assets/skills/skill_preview_s5_dream-building.png",
    "/assets/skills/wish-power/7700003.png",
    "/global-assets/assets/skills/wish-power/7700018.png",
  ])("stores %s in the long-lived image cache", async (url) => {
    const fetchImpl = vi.fn(async () => new Response("image", { headers: { "Content-Type": "image/png" } }));
    const harness = createHarness({ fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, url);
    await event.responsePromise;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(harness.caches.open).toHaveBeenCalledWith("rock-calculator-images-__IMAGE_DIGEST__");
    expect(harness.cacheApi.put).toHaveBeenCalledTimes(1);
  });

  test("a new image-cache generation bypasses the old immutable HTTP URL", async () => {
    const path = "/assets/spirits/spirit_0123456789abcdef.png";
    const fetchImpl = vi.fn(async () => new Response("new image", { headers: { "Content-Type": "image/png" } }));
    const harness = createHarness({ fetchImpl });
    await dispatchFetch(harness.listeners.fetch, path).responsePromise;
    expect(fetchImpl).toHaveBeenCalledWith(expect.objectContaining({
      url: `https://calculator.test${path}?image-cache=__IMAGE_DIGEST__`,
    }), { cache: "reload" });
    expect(harness.cacheApi.put.mock.calls[0][0].url).toBe(`https://calculator.test${path}`);
  });

  test("does not keep a successful HTML error response as an image", async () => {
    const path = "/assets/spirits/spirit_0123456789abcdef.png";
    const broken = new Response("error page", { headers: { "Content-Type": "text/html" } });
    const healthy = new Response("image", { headers: { "Content-Type": "image/png" } });
    const fetchImpl = vi.fn().mockResolvedValueOnce(broken).mockResolvedValue(healthy);
    const harness = createHarness({ fetchImpl });
    await dispatchFetch(harness.listeners.fetch, path).responsePromise;
    expect(harness.cacheApi.put).not.toHaveBeenCalled();
    await expect((await dispatchFetch(harness.listeners.fetch, path).responsePromise).text()).resolves.toBe("image");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test.each([
    "/global-assets/assets/spirits/spirit_0123456789abcdef.png",
    "/assets/skills/skill_preview_s5_dream-building.png",
    "/global-assets/assets/skills/skill_preview_s5_dream-building.png",
    "/assets/skills/wish-power/7700003.png",
    "/global-assets/assets/skills/wish-power/7700018.png",
  ].flatMap(path => ["text/html", "image/png"].map(contentType => [path, contentType])))("explicit retry of %s replaces cached broken %s using one canonical key", async (path, contentType) => {
    const key = `https://calculator.test${path}`;
    const cached = { [key]: new Response("broken", { headers: { "Content-Type": contentType } }) };
    const healthy = new Response("valid image", { headers: { "Content-Type": "image/png" } });
    const fetchImpl = vi.fn(async () => healthy);
    const harness = createHarness({ cached, fetchImpl });
    await expect((await dispatchFetch(harness.listeners.fetch, `${path}?image-retry=1`).responsePromise).text()).resolves.toBe("valid image");
    expect(fetchImpl.mock.calls[0][1]).toEqual({ cache: "reload" });
    expect(harness.cacheApi.delete).toHaveBeenCalledWith(expect.objectContaining({ url: key }));
    expect(Object.keys(cached)).toEqual([key]);
    await expect((await dispatchFetch(harness.listeners.fetch, path).responsePromise).text()).resolves.toBe("valid image");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("visited images use the same validated versioned path without replaying recovery requests", async () => {
    const path = "/assets/spirits/spirit_0123456789abcdef.png";
    const fetchImpl = vi.fn(async () => new Response("image", { headers: { "Content-Type": "image/png" } }));
    const harness = createHarness({ fetchImpl });
    let completed;
    const visit = () => harness.listeners.message({
      data: { type: "CACHE_VISITED_ASSETS", urls: [path, `${path}?image-retry=1`] },
      waitUntil(value) { completed = value; },
    });
    visit();
    await completed;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(harness.cacheApi.add).not.toHaveBeenCalled();
    fetchImpl.mockClear();
    visit();
    await completed;
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("returns a network error for an uncached stable image while offline", async () => {
    const harness = createHarness({ fetchImpl: vi.fn(async () => { throw new Error("offline"); }) });
    const event = dispatchFetch(harness.listeners.fetch, "/assets/spirits/spirit_0123456789abcdef.png");
    await expect(event.responsePromise).resolves.toBeInstanceOf(Response);
  });

  test("activation keeps the current image cache across releases and removes older ones", async () => {
    const harness = createHarness();
    for (const key of ["rock-calculator-images-__IMAGE_DIGEST__", "rock-calculator-images-icons-__ICON_DIGEST__", "rock-calculator-images-oldversion", "rock-calculator-images-icons-old"]) harness.stores.set(key, harness.cacheApi);
    let activation;
    harness.listeners.activate({ waitUntil(value) { activation = value; } });
    await activation;
    expect(harness.caches.delete.mock.calls).toEqual([["rock-calculator-images-oldversion"], ["rock-calculator-images-icons-old"]]);
  });

  test("lets build checks reach the server directly", () => {
    const fetchImpl = vi.fn();
    const harness = createHarness({ fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, "/?build-check=123");
    expect(event.responsePromise).toBeUndefined();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test.each([
    "/assets/spirits/example.png",
    "/assets/skills/example.png",
    "/assets/skills/skill_preview_s4_example.png",
    "/assets/skills/wish-power/7700006.png",
  ])("still refreshes %s rather than adding arbitrary images to the stable cache", async (path) => {
    const response = new Response("portrait");
    const fetchImpl = vi.fn(async () => new Response("updated portrait"));
    const harness = createHarness({ cached: { [`https://calculator.test${path}`]: response }, fetchImpl });
    const event = dispatchFetch(harness.listeners.fetch, path);
    await expect(event.responsePromise).resolves.toBe(response);
    await Promise.all(event.background);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(harness.caches.open).not.toHaveBeenCalledWith("rock-calculator-images-__IMAGE_DIGEST__");
  });

  test("cache quota exhaustion does not discard successful network content", async () => {
    const response = new Response("online page");
    const harness = createHarness({ fetchImpl: vi.fn(async () => response) });
    harness.cacheApi.put.mockRejectedValue(new Error("quota exceeded"));
    const event = dispatchFetch(harness.listeners.fetch, "/", { mode: "navigate" });
    await expect(event.responsePromise).resolves.toBe(response);
  });
});


const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const imageResponse = (body = "image") => new Response(body, { headers: { "Content-Type": "image/png" } });
const imagePath = index => `/assets/spirits/spirit_${String(index).padStart(16, "0")}.png`;

function dispatchVisited(listener, paths) {
  let completed;
  const reply = vi.fn();
  listener({ data: { type: "CACHE_VISITED_ASSETS", urls: paths }, ports: [{ postMessage: reply }],
    waitUntil(value) { completed = value; } });
  return { completed, reply };
}

describe("concurrent image loading", () => {
  test("shares one in-flight transfer and clones the body for every consumer", async () => {
    const gate = deferred();
    const fetchImpl = vi.fn(async () => { await gate.promise; return imageResponse("shared"); });
    const harness = createHarness({ fetchImpl });
    const first = dispatchFetch(harness.listeners.fetch, imagePath(1));
    const second = dispatchFetch(harness.listeners.fetch, imagePath(1));
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    gate.resolve();
    const [a, b] = await Promise.all([first.responsePromise, second.responsePromise]);
    expect(a).not.toBe(b);
    await expect(a.text()).resolves.toBe("shared");
    await expect(b.text()).resolves.toBe("shared");
    expect(harness.cacheApi.put).toHaveBeenCalledOnce();
  });

  test("failed shared loads are removed so the next request can really retry", async () => {
    const gate = deferred();
    const fetchImpl = vi.fn().mockImplementationOnce(() => gate.promise).mockResolvedValue(imageResponse("recovered"));
    const harness = createHarness({ fetchImpl });
    const first = dispatchFetch(harness.listeners.fetch, imagePath(2));
    const second = dispatchFetch(harness.listeners.fetch, imagePath(2));
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    gate.reject(new Error("offline"));
    const responses = await Promise.all([first.responsePromise, second.responsePromise]);
    expect(responses.every(response => response.type === "error")).toBe(true);
    await expect((await dispatchFetch(harness.listeners.fetch, imagePath(2)).responsePromise).text()).resolves.toBe("recovered");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("request modes and explicit retries retain separate in-flight transfers", async () => {
    const gate = deferred();
    const fetchImpl = vi.fn(async () => { await gate.promise; return imageResponse(); });
    const harness = createHarness({ fetchImpl });
    const cors = dispatchFetch(harness.listeners.fetch, imagePath(3));
    const noCors = dispatchFetch(harness.listeners.fetch, imagePath(3), { mode: "no-cors" });
    const retry = dispatchFetch(harness.listeners.fetch, `${imagePath(3)}?image-retry=1`);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(3));
    expect(fetchImpl.mock.calls.filter(([request]) => new URL(request.url).searchParams.has("image-retry"))).toHaveLength(1);
    gate.resolve();
    await Promise.all([cors.responsePromise, noCors.responsePromise, retry.responsePromise]);
  });

  test("real img requests share with equivalent img requests while background modes and header variants stay separate", async () => {
    const gate = deferred();
    const fetchImpl = vi.fn(async () => {
      await gate.promise;
      return new Response("image", { headers: { "Content-Type": "image/png",
        Vary: "Origin,Access-Control-Request-Headers,Access-Control-Request-Method" } });
    });
    const harness = createHarness({ fetchImpl });
    const path = imagePath(6);
    const request = new Request(`https://calculator.test${path}`, { mode: "no-cors", credentials: "include",
      headers: { Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8" } });
    const first = dispatchFetch(harness.listeners.fetch, path, { request });
    const second = dispatchFetch(harness.listeners.fetch, path, { request: request.clone() });
    const background = dispatchVisited(harness.listeners.message, [path]);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(fetchImpl.mock.calls.map(([value]) => [value.mode, value.credentials, value.headers.get("accept")]))
      .toEqual(expect.arrayContaining([
        ["no-cors", "include", request.headers.get("accept")],
        ["cors", "same-origin", null],
      ]));
    gate.resolve();
    const [a, b] = await Promise.all([first.responsePromise, second.responsePromise]);
    await expect(a.text()).resolves.toBe("image");
    await expect(b.text()).resolves.toBe("image");
    await background.completed;
    expect(background.reply).toHaveBeenCalledWith({ type: "VISITED_ASSETS_CACHED", failed: 0 });
  });

  test("aborting one consumer does not abort the shared image transfer", async () => {
    const gate = deferred();
    const controller = new AbortController();
    const fetchImpl = vi.fn(async request => {
      await gate.promise;
      if (request.signal.aborted) throw new Error("aborted");
      return imageResponse("still available");
    });
    const harness = createHarness({ fetchImpl });
    const first = dispatchFetch(harness.listeners.fetch, imagePath(4), { signal: controller.signal });
    const second = dispatchFetch(harness.listeners.fetch, imagePath(4));
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    controller.abort();
    expect(fetchImpl.mock.calls[0][0].signal.aborted).toBe(false);
    gate.resolve();
    await first.responsePromise;
    await expect((await second.responsePromise).text()).resolves.toBe("still available");
  });

  test("a cache write failure still shares the online response and leaves no stuck pending entry", async () => {
    const gate = deferred();
    const fetchImpl = vi.fn(async () => { await gate.promise; return imageResponse("online"); });
    const harness = createHarness({ fetchImpl });
    harness.cacheApi.put.mockRejectedValue(new Error("quota"));
    const first = dispatchFetch(harness.listeners.fetch, imagePath(5));
    const second = dispatchFetch(harness.listeners.fetch, imagePath(5));
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    gate.resolve();
    for (const response of await Promise.all([first.responsePromise, second.responsePromise])) {
      await expect(response.text()).resolves.toBe("online");
    }
    await dispatchFetch(harness.listeners.fetch, imagePath(5)).responsePromise;
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("visited-asset backfill scheduling", () => {
  test("overlapping messages share two background slots while foreground images load immediately", async () => {
    const waits = [];
    let active = 0;
    let maximum = 0;
    const foreground = imagePath(99);
    const fetchImpl = vi.fn(async (request, options) => {
      if (new URL(request.url).pathname === foreground) return imageResponse("foreground");
      expect(options.priority).toBe("low");
      active += 1;
      maximum = Math.max(maximum, active);
      const gate = deferred();
      waits.push(gate);
      await gate.promise;
      active -= 1;
      return imageResponse();
    });
    const harness = createHarness({ fetchImpl });
    const first = dispatchVisited(harness.listeners.message, [1, 2, 3].map(imagePath));
    const second = dispatchVisited(harness.listeners.message, [4, 5, 6].map(imagePath));
    await vi.waitFor(() => expect(waits).toHaveLength(2));
    expect(active).toBe(2);
    await expect((await dispatchFetch(harness.listeners.fetch, foreground).responsePromise).text()).resolves.toBe("foreground");
    expect(waits).toHaveLength(2);
    for (let index = 0; index < 6; index += 1) {
      await vi.waitFor(() => expect(waits.length).toBeGreaterThan(index));
      waits[index].resolve();
    }
    await Promise.all([first.completed, second.completed]);
    expect(maximum).toBe(2);
    expect(first.reply).toHaveBeenCalledWith({ type: "VISITED_ASSETS_CACHED", failed: 0 });
    expect(second.reply).toHaveBeenCalledWith({ type: "VISITED_ASSETS_CACHED", failed: 0 });
  });

  test("a failed backfill releases its slot and does not block either message", async () => {
    const harness = createHarness();
    harness.cacheApi.add.mockImplementation(async url => {
      if (url.endsWith("missing.js")) throw new Error("offline");
    });
    const first = dispatchVisited(harness.listeners.message, ["/assets/missing.js", "/assets/good.js", "/assets/also-good.js"]);
    const second = dispatchVisited(harness.listeners.message, ["/assets/later.js"]);
    await Promise.all([first.completed, second.completed]);
    expect(harness.cacheApi.add).toHaveBeenCalledTimes(4);
    expect(first.reply).toHaveBeenCalledWith({ type: "VISITED_ASSETS_CACHED", failed: 1 });
    expect(second.reply).toHaveBeenCalledWith({ type: "VISITED_ASSETS_CACHED", failed: 0 });
  });
});
