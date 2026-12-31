const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const React = require("../../miniapp/node_modules/react");
const jsxRuntime = require("../../miniapp/node_modules/react/jsx-runtime");

process.on("uncaughtException", (error) => {
  // 单行压缩文件的默认异常输出会打印整段包体，仅保留错误和调用位置。
  process.stderr.write(`${error.name}: ${error.message}\n${String(error.stack).split("\n").slice(1, 7).join("\n")}\n`);
  process.exitCode = 1;
});

const dist = path.resolve(__dirname, "../../miniapp/dist");
// The rendered template uses <button>, not the HTML plugin's .h5-button.
const squadStyles = fs.readFileSync(path.join(dist, "squad/index.wxss"), "utf8");
assert.match(squadStyles, /\.sq button\s*\{[^}]*display:\s*flex\b/, "squad button layout missing on WeChat");
assert.match(squadStyles, /\.sq \.sq-footer button\s*\{[^}]*flex:\s*1\b/, "squad footer sizing missing on WeChat");

const profiles = {
  "missing-Intl": "globalThis.Intl=undefined;",
  "missing-Collator": "globalThis.Intl={};",
  "missing-hasOwn": "Object.hasOwn=undefined;",
  "missing-at": "Array.prototype.at=undefined;",
  "missing-all": "globalThis.Intl=undefined;Object.hasOwn=undefined;Array.prototype.at=undefined;globalThis.structuredClone=undefined;",
};

function createLoader(context, { taro, transform }) {
  const cache = new Map();
  function load(file) {
    if (taro && file === path.join(dist, "taro.js")) return taro;
    if (cache.has(file)) return cache.get(file).exports;
    assert.ok(file.startsWith(`${dist}${path.sep}`), "unexpected production dependency");
    const module = { exports: {} };
    cache.set(file, module);
    const code = fs.readFileSync(file, "utf8");
    const execute = vm.runInContext(`(function(require,module,exports){${transform ? transform(file, code) : code}\n})`, context, { filename: file });
    execute((relative) => load(path.resolve(path.dirname(file), relative)), module, module.exports);
    return module.exports;
  }
  return load;
}

// 只替代微信/Taro宿主边界；应用、公共模块和压缩数据均执行真实生产文件。
for (const [profile, setup] of Object.entries(profiles)) {
  const apps = [];
  const pages = [];
  const context = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    App: (config) => apps.push(config),
    Page: (config) => pages.push(config),
    wx: {},
  });
  vm.runInContext(setup, context);
  const taro = {
    React,
    reactExports: React,
    jsxRuntimeExports: jsxRuntime,
    Taro: {},
    taroExports: { initPxTransform() {}, useLaunch() {} },
    taroWindowProvider: {},
    createReactApp: () => ({}),
    createPageConfig: (component, pagePath) => ({ component, pagePath }),
    View: "view", Text: "text", Button: "button", Image: "image", Input: "input", ScrollView: "scroll-view", Picker: "picker",
  };
  const load = createLoader(context, { taro });
  load(path.join(dist, "app.js"));
  load(path.join(dist, "pages/index/index.js"));
  assert.equal(apps.length, 1, "production App was not registered");
  assert.equal(pages.length, 1, "production homepage was not registered");
  assert.ok(vm.runInContext("typeof Object.hasOwn==='function' && typeof Array.prototype.at==='function'", context), "compatibility bootstrap is missing from production output");
  assert.equal(vm.runInContext("[1,2,3].at(-1)", context), 3);
  assert.ok(vm.runInContext("Object.hasOwn({x:undefined},'x') && !Object.hasOwn(Object.create({x:1}),'x')", context));
  process.stdout.write(`${profile}: production bootstrap passed\n`);
}

// 微信会再次转换已压缩的作用域。用锁定的 Babel 降级公共包，执行真实 Taro
// 的启动和首页生命周期，避免只校验 App / Page 注册而漏掉首屏空白。
async function verifyTranspiledHome() {
  const { transformSync } = require("../../miniapp/node_modules/@babel/core");
  const presetEnv = require.resolve("../../miniapp/node_modules/@babel/preset-env");
  const info = { platform: "devtools", windowWidth: 366, windowHeight: 742, pixelRatio: 2 };
  const options = { path: "pages/index/index", query: {} };
  const storage = new Map();
  const wx = {
    getSystemInfoSync: () => info,
    getAppBaseInfo: () => info,
    getDeviceInfo: () => info,
    getWindowInfo: () => info,
    getLaunchOptionsSync: () => options,
    getStorageSync: key => storage.get(key) ?? "",
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    nextTick: callback => setTimeout(callback, 0),
    createSelectorQuery: () => ({
      select() { return this; },
      boundingClientRect(callback) { this.callback = callback; return this; },
      exec() { this.callback?.({ height: 90 }); },
    }),
  };

  let app;
  let page;
  const context = vm.createContext({
    console, wx, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    TextEncoder, TextDecoder, ArrayBuffer,
    App(config) { app = config; },
    Page(config) { page = config; },
    getApp: () => app,
    getCurrentPages: () => page ? [page] : [],
  });
  vm.runInContext("var global = globalThis;", context);
  const load = createLoader(context, { transform(file, code) {
    if (file !== path.join(dist, "common.js")) return code;
    // 触发块作用域、解构和 for-of 转换。只在内存中运行，保留正式产物。
    return transformSync(code, {
      presets: [[presetEnv, { targets: { ie: "11" }, modules: false }]],
      sourceType: "script", compact: true, babelrc: false, configFile: false,
      comments: false, sourceMaps: false,
    }).code;
  } });
  load(path.join(dist, "app.js"));
  app.onLaunch(options);
  app.onShow?.(options);
  load(path.join(dist, options.path + ".js"));
  let timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("微信二次编译后未渲染对战首页")), 15000);
      page.route = options.path;
      page.options = options.query;
      page.setData = (patch, callback) => {
        if (Object.entries(patch).some(([key, value]) =>
          key.startsWith("root") && JSON.stringify(value)?.includes("battle-workspace")
        )) resolve();
        if (callback) setTimeout(callback, 0);
      };
      page.onLoad(options.query);
      page.onShow?.();
      page.onReady?.();
    });
  } finally {
    clearTimeout(timer);
  }
  process.stdout.write("transpiled-common: production Taro homepage rendered\n");
}

verifyTranspiledHome().catch(error => {
  process.stderr.write(String(error.stack).split("\n").slice(0, 8).join("\n") + "\n");
  process.exitCode = 1;
});
