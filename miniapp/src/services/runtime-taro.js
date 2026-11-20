import Taro from "@tarojs/taro";

// Explicit API calls let Taro include the corresponding H5 adapters.
export function createRuntimeTaro() {
  return {
    cloud: Taro.cloud,
    getStorageSync(...args) { return Taro.getStorageSync(...args); },
    setStorageSync(...args) { return Taro.setStorageSync(...args); },
    removeStorageSync(...args) { return Taro.removeStorageSync(...args); },
    getFileSystemManager(...args) { return Taro.getFileSystemManager(...args); }
  };
}
