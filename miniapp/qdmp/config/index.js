const { defineConfig } = require("@tarojs/cli");

// QDMP's EMP loader consumes a Taro weapp intermediate, including in
// taro-plugin-qd's official template. The EMP compiler runs as the next step.
module.exports = defineConfig({
  projectName: "roco-calculator-qdmp",
  designWidth: 390,
  deviceRatio: { 390: 2 },
  framework: "react",
  compiler: "vite",
  sourceRoot: "src",
  outputRoot: "dist",
  cache: { enable: false },
  plugins: ["taro-plugin-qd"],
  defineConstants: {
    // Cloud data and wx's optional decoder are unavailable in EMP. The app
    // ships the CN snapshot and already includes a portable base64 decoder.
    "wx.cloud": "undefined",
    "wx.base64ToArrayBuffer": "undefined",
    TARO_APP_TARGET: JSON.stringify("qdmp"),
    TARO_APP_PREVIEW_FIXTURE: JSON.stringify("0"),
    TARO_APP_CLOUD_ENV: '""',
    TARO_APP_MANIFEST_FILE_ID: '""',
    TARO_APP_RUNTIME_SHA256: '""',
  },
  mini: { postcss: { pxtransform: { enable: true, config: {} } } },
});
