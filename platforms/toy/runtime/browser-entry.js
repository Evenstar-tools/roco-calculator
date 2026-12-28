import { resolveEntry } from "./routes.js";

// A Toy is an explicit CN entry, including fresh visits with English browser settings.
// Keep the normal share parser so invalid / cross-server shares still show feedback.
export function browserEntry({ browser = globalThis } = {}) {
  return resolveEntry({ pathname: "/cn/", hash: browser.location?.hash ?? "" });
}

export function startWebEntry(mount, { browser = globalThis } = {}) {
  mount(browserEntry({ browser }));
}
