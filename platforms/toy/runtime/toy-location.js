/** Resources may be served from a CDN; navigation stays in the Toy document. */
export function toyResourceBase(moduleUrl = import.meta.url) {
  return new URL("../", moduleUrl).href;
}

export function toyPageBase(href = globalThis.location?.href ?? "https://toy.invalid/index.html") {
  const url = new URL(href);
  url.pathname = url.pathname.replace(/\/(?:cn|dianlu)\/(?:index\.html)?$/u, "/");
  if (!url.pathname.endsWith("/")) url.pathname = url.pathname.replace(/[^/]*$/u, "");
  url.search = "";
  url.hash = "";
  return url.href;
}

export const TOY_RESOURCE_BASE = toyResourceBase();
export const TOY_PAGE_BASE = toyPageBase();
