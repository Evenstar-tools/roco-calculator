const CACHE_NAME = "rock-calculator-webapp-v2.3.24-20261230-cn";
const CACHE_PREFIX = "rock-calculator-webapp-";
const PREVIEW_ACTIVE = false;
const COMPRESSED_CATALOG = false;
const RETIRED_ENCOUNTER_HTML = "";
// 图片长期缓存不随发布清空；摘要由 scripts/stamp-image-cache.mjs 按图片内容写入。
const IMAGE_CACHE_PREFIX = "rock-calculator-images-";
const IMAGE_VERSION = "__IMAGE_DIGEST__";
const IMAGE_CACHE = `${IMAGE_CACHE_PREFIX}${IMAGE_VERSION}`;
// 图标单独换代，避免更换一张小图就让全部精灵头像失效。
const ICON_VERSION = "__ICON_DIGEST__";
const ICON_CACHE = `${IMAGE_CACHE_PREFIX}icons-${ICON_VERSION}`;
const pendingImages = new Map();
const VISITED_ASSET_CONCURRENCY = 2;
const visitedAssetQueue = [];
let activeVisitedAssets = 0;
const STABLE_IMAGE_RE = /^\/(?:global-assets\/)?assets\/(?:(?:elements|stats)\/[a-z]+(?:-[a-z]+)*\.png|season\/(?:s5-(?:abu-mascot|dragon-treasure(?:-1200)?|minggulong)\.webp|s6-(?:wishes(?:-1200)?\.webp|huanjinglongyan\.svg))|spirits\/spirit_[a-f0-9]{16}\.(?:png|webp)|skills\/(?:skill_(?:[a-f0-9]{16}|preview_s5_[a-z0-9][a-z0-9_-]*)\.(?:png|webp)|wish-power\/77000(?:0[1-57-9]|1[0-9])\.png))$/;
const APP_SHELL = [
  "/manifest.webmanifest",
  "/manifest-global-en.webmanifest",
  "/manifest-global-zh-CN.webmanifest",
  "/manifest-global-ja.webmanifest",
  "/assets/elements/manifest.json",
];
const BUILD_ASSET_RE = /(?:src|href)="([^"]*\/assets\/[^"]+\.(?:js|css))"/g;

function navigationShell(pathname) {
  const path = pathname.replace(/\/$/, "") || "/";
  if (path === "/") return path;
  return ["/en", "/jp", "/global/zh-CN", "/global/ja", "/cn", "/dianlu"].includes(path) ? `${path}/` : null;
}

function isGlobalShell(path) {
  return path === "/en/" || path === "/jp/" || path.startsWith("/global/");
}

function navigationFallbacks(pathname) {
  const shell = navigationShell(pathname);
  if (!shell) return [];
  return isGlobalShell(shell)
    ? [...new Set([shell, "/en/", "/jp/", "/global/zh-CN/", "/global/ja/"])]
    : [shell];
}

async function openedShells() {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const paths = clients.map((client) => new URL(client.url))
    .filter((url) => url.origin === self.location.origin)
    .map((url) => navigationShell(url.pathname)).filter(Boolean);
  return [...new Set(clients.length ? paths : ["/"])];
}

// An installing release has an empty cache. Only reuse this app's active
// release, and only immutable chunks or public files revalidated by the server.
async function previousRelease() {
  const previous = (await caches.keys()).reverse().find(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME);
  return previous ? caches.open(previous) : null;
}

// An old tab can request a retired chunk after the new worker takes over.
// SPA fallback HTML may be HTTP 200. Never carry it into a later rollback.
function usableChunk(response) {
  return response?.ok && !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get("content-type"));
}

async function buildChunk(cache, request, { previous, background = false } = {}) {
  const allowVariant = !new URL(request.url).search;
  const lookup = async store => await store.match(request) ?? (allowVariant && await publicCorsVariant(store, request));
  const current = await lookup(cache);
  if (usableChunk(current)) return current;
  const prior = previous && await lookup(previous);
  const revalidate = current || previous;
  let response = usableChunk(prior) ? prior : await fetch(request, revalidate ? { cache: "no-cache" } : undefined);
  // A lazy chunk may have only a stale HTTP entry and no Cache Storage entry.
  if (!background && !revalidate && response.ok && !usableChunk(response)) {
    response = await fetch(request, { cache: "no-cache" });
  }
  if (!usableChunk(response)) throw new Error("Build chunk unavailable");
  try {
    await cache.put(request, background ? response : response.clone());
  } catch (error) {
    if (background) throw error;
  }
  return response;
}

async function cacheBuildAssets(cache, path, preparedAssets, previous) {
  if (typeof fetch !== "function") return;
  try {
    const response = await fetch(path, { cache: "reload" });
    if (!response.ok) return;
    const html = await response.clone().text();
    await cache.put(path, response);
    const assets = [...html.matchAll(BUILD_ASSET_RE)]
      .map((match) => new URL(match[1], self.location.origin).pathname);
    await Promise.allSettled(assets.map(asset => {
      if (!preparedAssets.has(asset)) preparedAssets.set(asset, IMMUTABLE_ASSET_RE.test(asset)
        ? buildChunk(cache, new Request(new URL(asset, self.location.origin)), { previous, background: true })
        : cache.add(asset));
      return preparedAssets.get(asset);
    }));
    return html.includes('name="roco-runtime-br"');
  } catch {
    // 构建资源发现失败不阻塞基础离线缓存。
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        const previous = await previousRelease().catch(() => null);
        const prepare = path => precachePublicFile(cache, path, previous);
        await Promise.all([cache.addAll(APP_SHELL), ...Array.from(RELEASE_ASSETS, prepare)]);
        const paths = await openedShells();
        const preparedAssets = new Map();
        const compressedShells = await Promise.all(paths.map((path) => cacheBuildAssets(cache, path, preparedAssets, previous)));
        // 初次加载发生在 SW 接管前；仅国服窗口补缓存已有国服数据。
        if (paths.some(isGlobalShell)) {
          await Promise.allSettled([prepare("/global-assets/data/global-runtime.json")]);
        }
        if (paths.some((path) => !isGlobalShell(path))) {
          await Promise.allSettled([
            compressedShells.some(Boolean)
              ? prepare("/data/runtime.br").catch(() => prepare("/data/runtime.json"))
              : prepare("/data/runtime.json"),
            prepare("/data/user-release-notes.json"),
          ]);
        }
      })
      .then(() => self.skipWaiting()),
  );
});

async function precachePublicFile(cache, path, previous) {
  const request = new Request(new URL(path, self.location.origin));
  const present = await cache.match(request);
  const cached = present ?? (previous && (await previous.match(request) ?? await publicCorsVariant(previous, request)));
  const packed = path === "/data/runtime.br";
  const options = !packed || cached?.headers.get("content-encoding")?.toLowerCase() === "br"
    ? dataValidationOptions(request, cached) : undefined;
  const revalidate = previous && CN_RUNTIMES.has(path);
  if (!options && !packed && !revalidate) return cache.add(path);
  const response = await fetch(path, options ?? (revalidate ? { cache: "no-cache" } : undefined));
  if (options && response.status === 304) {
    if (!present) await cache.put(request, cached);
    return;
  }
  if (!response.ok || (packed && response.headers.get("content-encoding")?.toLowerCase() !== "br")) {
    throw new Error(`Offline resource unavailable: ${path}`);
  }
  await cache.put(path, response);
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            || (key.startsWith(IMAGE_CACHE_PREFIX) && key !== IMAGE_CACHE && key !== ICON_CACHE)).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// One queue covers all windows/messages. Foreground requests never enter it.
function queueVisitedAsset(load) {
  return new Promise((resolve, reject) => {
    visitedAssetQueue.push({ load, resolve, reject });
    drainVisitedAssets();
  });
}

function drainVisitedAssets() {
  while (activeVisitedAssets < VISITED_ASSET_CONCURRENCY && visitedAssetQueue.length) {
    const { load, resolve, reject } = visitedAssetQueue.shift();
    activeVisitedAssets += 1;
    Promise.resolve().then(load).then(resolve, reject).finally(() => {
      activeVisitedAssets -= 1;
      drainVisitedAssets();
    });
  }
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "ACTIVATE_S5_TOOL_CACHE_POLICY" && event.data?.policy === "network-first-v2") {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (event.data?.type === "GET_S5_TOOL_CACHE_POLICY") {
    event.ports?.[0]?.postMessage({ type: "S5_TOOL_CACHE_POLICY", policy: "network-first-v2", path: "/tools/s5-nature/" });
    return;
  }
  if (event.data?.type !== "CACHE_VISITED_ASSETS" || !Array.isArray(event.data.urls)) return;
  const urls = [...new Set(event.data.urls.flatMap((value) => {
    if (typeof value !== "string") return [];
    try {
      const url = new URL(value, self.location.origin);
      if (!/^https?:$/.test(url.protocol) || url.origin !== self.location.origin
        || !(url.pathname.startsWith("/assets/") || url.pathname.startsWith("/global-assets/assets/")) || url.username || url.password) return [];
      url.hash = "";
      return [stableImageUrl(url.href)?.href ?? url.href];
    } catch {
      return [];
    }
  }))];
  event.waitUntil((async () => {
    let failed = 0;
    if (urls.length) {
      try {
        const cache = await caches.open(CACHE_NAME);
        const results = await Promise.allSettled(urls.map(url => queueVisitedAsset(async () => {
          const imageUrl = stableImageUrl(url);
          if (imageUrl) {
            // 访问记录只补缓存，不重复触发组件已经发起的强制重试。
            const response = await cacheFirstImage(new Request(imageUrl.href), { background: true });
            if (!isImageResponse(response)) throw new Error("Image cache fill failed");
          } else if (IMMUTABLE_ASSET_RE.test(new URL(url).pathname)) {
            await buildChunk(cache, new Request(url), { background: true });
          } else if (!(await cache.match(url))) await cache.add(url);
        })));
        failed = results.filter(result => result.status === "rejected").length;
      } catch {
        failed = urls.length;
      }
    }
    event.ports?.[0]?.postMessage({ type: "VISITED_ASSETS_CACHED", failed });
  })());
});

// 构建指纹随内容变化；图标由当前发布缓存隔离，发布时更新 CACHE_NAME。
const IMMUTABLE_ASSET_RE = /^\/(?:global-assets\/)?assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css)$/;
const S5_IMMUTABLE_ASSET_RE = /^\/tools\/s5-nature\/(?:ui-[A-Za-z0-9_-]{8,}\.js|assets\/ui-[A-Za-z0-9_-]{8,}\.css)$/;
const CACHED_NETWORK_TIMEOUT_MS = 4000;
// Give the tool's own 60s data deadline time to report a specific failure.
const S5_UNCACHED_NETWORK_TIMEOUT_MS = 65000;
const RELEASE_ASSETS = new Set(["/app-icon-192.png", "/app-icon-512.png"]);
const CN_RUNTIMES = new Set(["/data/runtime.br", "/data/runtime.json"]);
const STATIC_DATA_PATHS = new Set([
  ...CN_RUNTIMES,
  "/data/global-runtime.json",
  "/data/user-release-notes.json",
  "/global-assets/data/global-runtime.json",
  "/global-assets/data/user-release-notes.json",
]);

const PREFLIGHT_HEADERS = ["access-control-request-method", "access-control-request-headers"];
const CORS_VARY_HEADERS = new Set(["origin", ...PREFLIGHT_HEADERS]);

function isPublicGetVariant(request) {
  const origin = request.headers.get("origin");
  return (!origin || origin === self.location.origin) && !request.headers.has("authorization")
    && !request.headers.has("range") && !PREFLIGHT_HEADERS.some(name => request.headers.has(name));
}

// EdgeOne may add preflight Vary fields to ordinary public GETs. The only
// interchangeable variants are the originless and same-origin keys for this URL.
async function publicCorsVariant(cache, request) {
  if (!isPublicGetVariant(request)) return;
  const keys = await cache.keys(request, { ignoreVary: true });
  for (const key of keys) {
    if (!isPublicGetVariant(key)) continue;
    const entry = await cache.match(key);
    const vary = entry?.headers.get("vary")?.toLowerCase().split(",").map(name => name.trim());
    if (entry?.ok && vary?.includes("origin") && vary.every(name => CORS_VARY_HEADERS.has(name))) return entry;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  if (IMMUTABLE_ASSET_RE.test(new URL(request.url).pathname)) {
    return buildChunk(cache, request).catch(() => null);
  }
  const cached = await cache.match(request);
  if (cached) return cached;
  return refreshCache(cache, request);
}

function stableImageUrl(value) {
  const url = new URL(value, self.location.origin);
  if (url.origin !== self.location.origin || !STABLE_IMAGE_RE.test(url.pathname)
    || (url.search && url.search !== "?image-retry=1")) return null;
  url.search = "";
  return url;
}

function isImageResponse(response) {
  return response?.ok && /^image\//i.test(response.headers.get("content-type") ?? "");
}

async function cacheFirstImage(request, { background = false } = {}) {
  const url = stableImageUrl(request.url);
  // A CORS response, a no-CORS response and an explicit recovery request keep
  // separate in-flight entries. Header variants retain their existing meaning.
  const key = JSON.stringify([url.href, new URL(request.url).searchParams.has("image-retry"),
    request.mode ?? "cors", request.credentials ?? "same-origin", request.redirect ?? "follow",
    request.referrer ?? "about:client", request.referrerPolicy ?? "", request.integrity ?? "",
    [...(request.headers ?? [])].sort(([a], [b]) => a.localeCompare(b))]);
  let pending = pendingImages.get(key);
  if (!pending) {
    pending = loadImage(request, background);
    pendingImages.set(key, pending);
  }
  try {
    // Each client owns a body; consuming one response cannot disturb another.
    return (await pending).clone();
  } finally {
    if (pendingImages.get(key) === pending) pendingImages.delete(key);
  }
}

async function loadImage(request, background) {
  const url = stableImageUrl(request.url);
  const key = new Request(url.href, request);
  const retry = new URL(request.url).searchParams.get("image-retry") === "1";
  const icon = /\/assets\/(?:elements|stats)\//.test(url.pathname);
  let cache;
  try {
    cache = await caches.open(icon ? ICON_CACHE : IMAGE_CACHE);
    const cached = await cache.match(key);
    if (!retry && isImageResponse(cached)) return cached;
    if (cached) await cache.delete(key);
  } catch { /* 缓存不可用时仍直接取图。 */ }
  // 图片 ID 固定：换代必须同时换网络 URL，避免把旧 HTTP/CDN 缓存写回新缓存。
  url.searchParams.set("image-cache", icon ? ICON_VERSION : IMAGE_VERSION);
  if (retry) url.searchParams.set("image-retry", "1");
  try {
    // An image can serve several windows. Aborting the first requester must not
    // cancel the shared transfer or prevent the other clients filling the cache.
    const networkRequest = new Request(new Request(url.href, request), { signal: null });
    const response = await fetch(networkRequest, { cache: "reload", ...(background ? { priority: "low" } : {}) });
    if (isImageResponse(response) && cache) {
      try { await cache.put(key, response.clone()); }
      catch { /* 存储失败不影响在线图片。 */ }
    }
    return response;
  } catch {
    return Response.error();
  }
}

async function refreshCache(cache, request, fetchOptions) {
  try {
    const response = await (fetchOptions ? fetch(request, fetchOptions) : fetch(request));
    if (response.ok) {
      try {
        await cache.put(request, response.clone());
      } catch {
        // 存储额度不足时仍返回已取得的在线内容。
      }
    }
    return response;
  } catch {
    return null;
  }
}

// Cache Storage doesn't implement HTTP freshness. Only reuse public data with
// an explicit lifetime, without resetting that lifetime on every local hit.
function freshPublicData(request, cached) {
  if (cached?.status !== 200 || !isPublicGetVariant(request) || new URL(request.url).search) return false;
  if (["reload", "no-cache", "no-store"].includes(request.cache) ||
      ["cache-control", "pragma", "if-none-match", "if-modified-since"].some(name => request.headers.has(name))) return false;
  const policy = cached.headers.get("cache-control") || "";
  if (!/\bpublic\b/i.test(policy) || /\b(?:no-cache|no-store|private)\b/i.test(policy)) return false;
  const lifetime = Number(policy.match(/(?:^|,)\s*max-age=(\d+)\s*(?:,|$)/i)?.[1]);
  const elapsed = Date.now() - Date.parse(cached.headers.get("date"));
  const age = Number(cached.headers.get("age") || 0) * 1000;
  // EdgeOne returns a fresh Date even on a hit. Its Age already spent part
  // of the five minutes before the response entered this browser's cache.
  return elapsed >= 0 && age >= 0 && elapsed + age < Math.min(lifetime, 300) * 1000;
}

// Cache Storage can outlive the browser's HTTP cache. Validate our own copy
// with the edge so an unchanged public dataset needs no response body.
function dataValidationOptions(request, cached, options) {
  const etag = cached?.ok && cached.headers.get("etag");
  if (!etag || ["authorization", "range", "if-none-match", "if-modified-since"].some(name => request.headers.has(name))) return options;
  const headers = new Headers(request.headers);
  headers.set("If-None-Match", etag);
  return { ...options, headers, cache: "no-store" };
}

// Only a successful conditional transfer can renew a copy. Cache Storage
// doesn't merge 304 metadata like the HTTP cache does.
function validatedData(cached, response) {
  const date = response.headers.get("date");
  if (!date || !/\bpublic\b/i.test(cached.headers.get("cache-control") || "")) return cached;
  const headers = new Headers(cached.headers);
  headers.set("date", date);
  headers.set("age", response.headers.get("age") || "0");
  for (const name of ["cache-control", "etag", "last-modified", "vary"]) {
    if (response.headers.has(name)) headers.set(name, response.headers.get(name));
  }
  return new Response(cached.body, { headers });
}

async function fetchCatalog(request, cached, options) {
  // The CN release includes a smaller representation. Only reuse its own
  // validator. No query, private request or other release shares this key.
  if (COMPRESSED_CATALOG && !new URL(request.url).search && isPublicGetVariant(request)) {
    const url = new URL("/tools/s5-nature/data/catalog.br", request.url);
    try {
      const packed = cached?.headers.get("content-encoding") === "br" ? cached : null;
      const validation = dataValidationOptions(request, packed, options);
      const response = await fetch(url, validation);
      if (response.status === 304 && validation !== options) return validatedData(packed, response);
      if (response.status === 200 && response.headers.get("content-encoding") === "br"
          && response.headers.get("content-type")?.includes("application/json")) {
        await response.clone().json();
        return response;
      }
    } catch {
      if (options.signal.aborted) throw new Error("Catalog transfer aborted");
    }
  }
  const validation = dataValidationOptions(request, cached, options);
  const response = await fetch(request, validation);
  if (validation !== options && response.status === 304) return validatedData(cached, response);
  if (response.ok) await response.clone().arrayBuffer();
  return response;
}

async function s5ToolResponse(request) {
  // 下线说明随正式发布内置，断网和旧书签也不能回退到上一赛季的脚本或目录。
  if (RETIRED_ENCOUNTER_HTML) {
    const page = /^\/tools\/s5-nature(?:\/(?:index\.html|manual\.html)?)?$/.test(new URL(request.url).pathname);
    return new Response(page ? RETIRED_ENCOUNTER_HTML : null, {
      status: page ? 200 : 404,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  let cache;
  let cached;
  try {
    cache = await caches.open(CACHE_NAME);
    const response = await cache.match(request);
    if (response?.ok) cached = response;
  } catch { /* 缓存不可用时仍尝试网络。 */ }
  if (cached && S5_IMMUTABLE_ASSET_RE.test(new URL(request.url).pathname)) return cached;
  if (new URL(request.url).pathname === "/tools/s5-nature/data/catalog.json" && freshPublicData(request, cached)) return cached;

  const controller = new AbortController();
  const abortClient = () => controller.abort();
  request.signal?.addEventListener("abort", abortClient, { once: true });
  if (request.signal?.aborted) controller.abort();
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, cached ? CACHED_NETWORK_TIMEOUT_MS : S5_UNCACHED_NETWORK_TIMEOUT_MS);
  });
  try {
    const transfer = (async () => {
      try {
        const options = { cache: "no-cache", signal: controller.signal };
        if (new URL(request.url).pathname === "/tools/s5-nature/data/catalog.json") {
          return await fetchCatalog(request, cached, options);
        }
        const response = await fetch(request, options);
        // S5 JSON/模块须完整下载；仅收到响应头但正文挂起也必须按时回退。
        // 克隆保留原 Response 的 URL/响应头，不改变模块相对路径解析。
        if (response.ok) await response.clone().arrayBuffer();
        return response;
      } catch {
        return null;
      }
    })();
    const response = await Promise.race([transfer, deadline]);
    clearTimeout(timer);
    if (!response) return cached ?? Response.error();
    // 只有截止前完整取得的成功内容才能写缓存，迟到的网络回调没有写权限。
    // 404 等 HTTP 错误直接透传，不以旧内容掩盖缺失资源。
    if (response !== cached && response.ok && cache) {
      try { await cache.put(request, response.clone()); }
      catch { /* 存储失败不影响已完整取得的在线内容。 */ }
    }
    return response;
  } finally {
    clearTimeout(timer);
    request.signal?.removeEventListener("abort", abortClient);
  }
}

async function staleWhileRevalidate(event, request, fallbackRequest = request) {
  const cache = await caches.open(CACHE_NAME);
  let cached = await cache.match(fallbackRequest);
  const url = new URL(request.url);
  if (!cached && fallbackRequest === request && url.origin === self.location.origin &&
      !url.search && STATIC_DATA_PATHS.has(url.pathname)) {
    cached = await publicCorsVariant(cache, request);
  }
  if (STATIC_DATA_PATHS.has(url.pathname) && freshPublicData(request, cached)) return cached;
  // A season has its own Cache Storage, but the HTTP cache shares both URLs.
  const coldRuntime = !cached && CN_RUNTIMES.has(url.pathname) && request.cache !== "no-store" && isPublicGetVariant(request);
  const options = !url.search && STATIC_DATA_PATHS.has(url.pathname)
    ? dataValidationOptions(request, cached, coldRuntime ? { cache: "no-cache" } : undefined) : undefined;
  // A new release must be visible on the first online read after expiry.
  // Keep an offline fallback, and leave legacy unversioned entries on SWR.
  if (cached && !url.search && STATIC_DATA_PATHS.has(url.pathname) && isPublicGetVariant(request)
      && /\bmust-revalidate\b/i.test(cached.headers.get("cache-control") || "")) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CACHED_NETWORK_TIMEOUT_MS);
    try {
      const result = await refreshCache(cache, request, { ...options, signal: controller.signal });
      if (options && result?.status === 304) {
        const renewed = validatedData(cached, result);
        if (renewed !== cached) {
          try { await cache.put(request, renewed.clone()); } catch { /* Still usable online. */ }
        }
        return renewed;
      }
      return result ?? cached;
    } finally {
      clearTimeout(timer);
    }
  }
  const refresh = refreshCache(cache, request, options);
  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }
  const response = (await refresh) ?? (await cache.match(fallbackRequest));
  if (!response && fallbackRequest === request && url.pathname === "/data/runtime.json"
      && !url.search && isPublicGetVariant(request)) {
    // Old consumers can still open the identical decoded data when offline.
    return cache.match("/data/runtime.br");
  }
  return response;
}

async function networkFirst(request, fallbackRequests, fetchOptions) {
  const cache = await caches.open(CACHE_NAME);
  const response = (await refreshCache(cache, request, fetchOptions)) ?? (await cache.match(request));
  if (response) return response;
  for (const fallback of fallbackRequests) {
    const cached = await cache.match(fallback);
    if (cached) return cached;
  }
  return null;
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // 旧入口直接回到主站，避免离线缓存重新打开已退役的抢先版。
  if (!PREVIEW_ACTIVE && event.request.mode === "navigate" &&
      /^\/pre(?:view|\/dianlu)?(?:\/(?:index\.html)?)?$/u.test(url.pathname)) {
    url.pathname = url.pathname.startsWith("/pre/dianlu") ? "/dianlu/" : "/";
    event.respondWith(Response.redirect(url.href, 301));
    return;
  }
  // 保留历史资源独立加载，不进入正式版的离线缓存。
  if (/^\/pre(?:view)?(?:\/|$)/u.test(url.pathname)) return;
  // 版本检查必须读到服务器当前 HTML。
  if (url.searchParams.has("build-check")) return;

  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }

  // S5 带内容指纹的脚本/样式可直接复用；HTML、bootstrap 和数据继续联网更新。
  // 网络挂起时仅回退当前发布缓存中精确 URL（含版本参数）的成功内容。
  if (url.pathname === "/tools/s5-nature" || url.pathname.startsWith("/tools/s5-nature/")) {
    event.respondWith(s5ToolResponse(event.request));
    return;
  }

  if (event.request.mode === "navigate") {
    // A newly activated worker can otherwise cache a still-fresh HTML document
    // from the previous season, whose hashed scripts no longer exist.
    const revalidate = ["reload", "no-store"].includes(event.request.cache)
      ? undefined : { cache: "no-cache" };
    event.respondWith(
      networkFirst(event.request, navigationFallbacks(url.pathname), revalidate).then(
        (response) => response ?? Response.error(),
      ),
    );
    return;
  }

  if (stableImageUrl(url.href)) {
    event.respondWith(cacheFirstImage(event.request));
    return;
  }

  if (IMMUTABLE_ASSET_RE.test(url.pathname) || RELEASE_ASSETS.has(url.pathname)) {
    event.respondWith(cacheFirst(event.request));
    return;
  }

  if (url.pathname === "/data/runtime.json") {
    event.respondWith(staleWhileRevalidate(event, event.request));
    return;
  }

  event.respondWith(staleWhileRevalidate(event, event.request));
});
