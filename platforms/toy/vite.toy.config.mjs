import preview from "./vite.preview.config.mjs";

// Keep the S6 snapshot, presets, CN pruning and pre/ entry points together.
export default { ...preview, base: "./" };
