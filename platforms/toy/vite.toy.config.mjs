import cn from "./vite.cn.s6.config.mjs";
import preview from "./vite.preview.config.mjs";

// Retain the small Toy entry pages and storage bootstrap in both channels.
// Formal output uses the CN S6 loaders, season flag and production pruning.
export default ({ mode }) => {
  const config = mode === "cn" ? cn : preview;
  return {
    ...config,
    root: preview.root,
    base: "./",
    // Keep Vite's linked rollupOptions and rolldownOptions together for both entries.
    build: preview.build,
  };
};
