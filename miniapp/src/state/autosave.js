export const AUTOSAVE_DELAY_MS = 250;

export function createAutosaveController({
  persistence,
  store,
  wait = AUTOSAVE_DELAY_MS,
}) {
  let disposed = false;
  let timer = null;

  function cancel() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function flush() {
    if (timer === null || disposed) return;
    cancel();
    try {
      persistence.save(store.getState());
    } catch {
      // 本机存储失败不阻断当前计算。
    }
  }

  const unsubscribe = store.subscribe(() => {
    if (disposed) return;
    cancel();
    timer = setTimeout(flush, wait);
  });

  return {
    cancel,
    flush,
    dispose() {
      flush();
      disposed = true;
      unsubscribe();
    },
  };
}
