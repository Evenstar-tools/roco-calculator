import { expect, test, vi } from "vitest";
import { createQdStorage } from "../qdmp/storage.js";

test("千岛首次打开、顺序写入、删除及重开只读取本工具存档", async () => {
  const persisted = new Map([["other", "unchanged"]]);
  const host = {
    getStorageInfo({success}) { success({keys: [...persisted.keys()]}); },
    getStorage: vi.fn(async ({key}) => ({data: persisted.get(key)})),
    async setStorage({key, data}) {
      if (data === "first") await new Promise((r) => setTimeout(r, 5));
      persisted.set(key, data);
    },
    async removeStorage({key}) { persisted.delete(key); },
  };
  const first = createQdStorage(host);
  await first.hydrate();
  expect(host.getStorage).not.toHaveBeenCalled();
  first.sync.setStorageSync("state", "first");
  first.sync.setStorageSync("state", { hp: 70 });
  first.sync.setStorageSync("obsolete", "old");
  first.sync.removeStorageSync("obsolete");
  await first.flush();
  const next = createQdStorage(host);
  await next.hydrate();
  expect(next.sync.getStorageSync("state")).toEqual({hp: 70});
  expect(next.sync.getStorageSync("obsolete")).toBeUndefined();
  expect(persisted.get("other")).toBe("unchanged");
});

test("读取返回较迟时保留当前修改，删除的配置不回填", async () => {
  const reads = [];
  const store = createQdStorage({
    getStorageInfo({success}) { success({keys:["roco-qdmp:state", "roco-qdmp:old"]}); },
    getStorage({success}) { reads.push(success); },
    async setStorage() {}, async removeStorage() {},
  });
  const pending = store.hydrate();
  await Promise.resolve();
  expect(reads).toHaveLength(2);
  store.sync.setStorageSync("state", "edited");
  store.sync.removeStorageSync("old");
  reads.forEach((accept) => accept({data:"stale"}));
  await pending;
  expect(store.sync.getStorageSync("state")).toBe("edited");
  expect(store.sync.getStorageSync("old")).toBeUndefined();
});

test("千岛存储不可用时及时打开计算器，告知持久化失败", async () => {
  const onError = vi.fn();
  const store = createQdStorage({getStorageInfo(){}}, {timeout:5, onError});
  await store.hydrate();
  expect(onError).toHaveBeenCalledWith("存档未能完整读取");
  store.sync.setStorageSync("x", "session");
  await store.flush();
  expect(store.sync.getStorageSync("x")).toBe("session");
  expect(onError).toHaveBeenCalledWith("本次更改未能保存");
});

test("一条失效记录不影响其余页面恢复", async () => {
  const onError = vi.fn();
  const store = createQdStorage({
    async getStorageInfo() { return {keys: ["roco-qdmp:old", "roco-qdmp:squad"]}; },
    async getStorage({key}) {
      if (key.endsWith(":old")) throw new Error("missing");
      await new Promise((resolve) => setTimeout(resolve, 5));
      return {data: "队伍 1"};
    },
  }, {onError});
  await store.hydrate();
  expect(store.sync.getStorageSync("squad")).toBe("队伍 1");
  expect(onError).toHaveBeenCalledWith("存档未能完整读取");
});

test("读档超时不写回，迟到的结果不覆盖本场操作", async () => {
  let release;
  const host = {
    async getStorageInfo() { return {keys:["roco-qdmp:state"]}; },
    getStorage: vi.fn().mockImplementationOnce(({success}) => { release = success; })
      .mockResolvedValue({data:"current"}),
    setStorage: vi.fn(), removeStorage: vi.fn(),
  };
  const store = createQdStorage(host, {timeout:15});
  expect(await store.hydrate()).toBe(false);
  store.sync.setStorageSync("calc", -2);
  store.sync.removeStorageSync("other");
  await store.flush();
  expect(host.setStorage).not.toHaveBeenCalled();
  expect(host.removeStorage).not.toHaveBeenCalled();
  release({data:"stale"});
  await Promise.resolve();
  expect(store.sync.getStorageSync("state")).toBeUndefined();
  expect(store.sync.getStorageSync("calc")).toBe(-2);
});

test("星标和个人配置等待真实回执，只重试失败的键，超时不报成功", async () => {
  const save = vi.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ success: false })
    .mockResolvedValueOnce({}).mockImplementationOnce(() => {});
  const { sync, hydrate } = createQdStorage({ getStorageInfo: async () => ({ keys: [] }), setStorage: save }, { timeout: 20 });
  expect(await sync.confirmStorageSave("star")).toBe(false);
  await hydrate();
  sync.setStorageSync("preset", { iv: 30 });
  sync.setStorageSync("star", ["pet"]);
  expect(await sync.confirmStorageSave(["preset", "star"])).toBe(false);
  expect(sync.getStorageSync("star")).toEqual(["pet"]);
  expect(await sync.confirmStorageSave(["preset", "star"], true)).toBe(true);
  expect(save.mock.calls.map(([o]) => o.key)).toEqual(["roco-qdmp:preset", "roco-qdmp:star", "roco-qdmp:star"]);
  sync.setStorageSync("preset", { iv: 40 });
  expect(await sync.confirmStorageSave("preset")).toBe(false);
  expect(save).toHaveBeenCalledTimes(4);
});

test("写入失败不会额外补存，下一次修改可以正常写入", async () => {
  const onError = vi.fn();
  const host = {
    async getStorageInfo() { return {keys: []}; },
    setStorage: vi.fn().mockRejectedValueOnce(new Error("quota")).mockResolvedValue({}),
  };
  const store = createQdStorage(host, {onError});
  await store.hydrate();
  store.sync.setStorageSync("hp", 3);
  await store.flush();
  expect(host.setStorage).toHaveBeenCalledTimes(1);
  expect(onError).toHaveBeenCalledWith("本次更改未能保存");
  store.sync.setStorageSync("hp", 4);
  await store.flush();
  expect(host.setStorage).toHaveBeenCalledTimes(2);
  expect(host.setStorage).toHaveBeenLastCalledWith(expect.objectContaining({data: 4}));
});
