const PREFIX = "roco-qdmp:";

// The synchronous app repositories share this session cache across pages.
// Do not persist a default or a partial snapshot over an unread profile.
export function createQdStorage(host, { timeout = 2400, onError = () => {} } = {}) {
  const values = new Map();
  const dirty = new Set();
  const running = new Map();
  const failed = new Set();
  let generation = 0;
  let writable = false;

  function call(method, options = {}) {
    return new Promise((resolve, reject) => {
      const success = (result) => {
        if (result === false || result?.success === false || result?.errCode ||
            /fail|cancel/i.test(result?.errMsg ?? "")) reject(new Error(method));
        else resolve(result);
      };
      const pending = host[method]({ ...options, success, fail: reject });
      if (typeof pending?.then === "function") pending.then(success, reject);
      else if (pending === false) reject(new Error(method));
    });
  }
  async function load(token) {
    const { keys } = await call("getStorageInfo");
    if (token !== generation) return;
    const own = keys.filter((k) => typeof k === "string" && k.startsWith(PREFIX));
    const results = await Promise.allSettled(own.map(async (key) => {
      const local = key.slice(PREFIX.length);
      const result = await call("getStorage", {key});
      if (result?.data === undefined) throw new Error("missing storage value");
      if (token === generation && !dirty.has(local)) values.set(local, result.data);
    }));
    if (results.some((item) => item.status === "rejected")) throw new Error("partial storage");
  }

  // One outstanding operation per key. A host timeout is not a cancellation:
  // wait for its final callback before sending the most recent value.
  function pump(key) {
    if (!writable || running.has(key) || !dirty.delete(key)) return;
    const exists = values.has(key);
    const task = call(exists ? "setStorage" : "removeStorage", {
      key: PREFIX + key, ...(exists ? {data: values.get(key)} : {}),
    }).then(() => failed.delete(key)).catch(() => {
      if (dirty.has(key)) return;
      failed.add(key);
      onError("本次更改未能保存");
    }).finally(() => {
      running.delete(key);
      pump(key);
    });
    running.set(key, task);
  }
  function edit(key) {
    dirty.add(key);
    if (writable) pump(key);
    else onError("本次更改未能保存");
  }
  async function hydrate() {
    if (writable) return true;
    for (const key of values.keys()) if (!dirty.has(key)) values.delete(key);
    const token = ++generation;
    let timer;
    try {
      await Promise.race([
        load(token),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("storage timeout")), timeout);
        }),
      ]);
      if (token !== generation) return false;
      writable = true;
      dirty.forEach(pump);
      return true;
    } catch {
      onError("存档未能完整读取");
      return false;
    } finally {
      if (token === generation) generation++;
      clearTimeout(timer);
    }
  }

  // Synchronous reads see the session cache. Only the host callback settles a save.
  async function confirmStorageSave(keys, retry = false) {
    if (!writable) return false;
    const names = Array.isArray(keys) ? keys : [keys];
    if (retry) for (const key of names) {
      if (failed.has(key) && !running.has(key)) edit(key);
    }
    const current = names.map(key => values.get(key));
    let timer;
    try {
      const pending = async () => {
        while (names.some(key => running.has(key))) {
          await Promise.all(names.map(key => running.get(key)));
        }
        return names.every((key, i) => !failed.has(key) && !dirty.has(key) && values.get(key) === current[i]);
      };
      return await Promise.race([
        pending(),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), timeout); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    hydrate,
    async flush() {
      while (running.size) await Promise.all(running.values());
    },
    sync: {
      confirmStorageSave,
      getStorageSync(key) { return values.get(key); },
      setStorageSync(key, data) { values.set(key, data); edit(key); },
      removeStorageSync(key) { values.delete(key); edit(key); },
    },
  };
}
