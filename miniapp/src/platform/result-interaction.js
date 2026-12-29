export const RESULT_TRIGGER_ID = "result-bar-trigger";

const RESTORE_MESSAGE = "已关闭伤害结果，已返回结果栏";

// 只处理初始视口里被底栏切到的说明。还原滚动和上次留白，不追着用户的手势移动。
export function skillNoteGap(note, footer, scrollTop, previous = 0) {
  const available = footer.top - (note.top + scrollTop - previous);
  return available > 0 && available < note.height ? Math.ceil(available) : 0;
}

// 只在用户展开时补足底栏挡住的距离，保持其他操作的滚动位置。
export function revealPowerEditor(platform) {
  let active = true;
  platform?.nextTick?.(() => {
    if (!active || !platform.pageScrollTo) return;
    const query = platform.createSelectorQuery?.();
    if (!query?.selectViewport) return;
    query.select(".workspace--one .condition-editor__manual").boundingClientRect();
    query.select(".result-bar").boundingClientRect();
    query.selectViewport().scrollOffset();
    query.exec(([panel, footer, viewport] = []) => {
      if (!active || !panel || !footer || !Number.isFinite(viewport?.scrollTop)) return;
      const hidden = panel.bottom - footer.top;
      if (hidden > 0) {
        platform.pageScrollTo({ scrollTop: Math.ceil(viewport.scrollTop + hidden + 8), duration: 0 });
      }
    });
  });
  return () => { active = false; };
}

export function restoreResultContext({ platform, trigger }) {
  if (typeof trigger?.focus === "function") {
    trigger.focus();
    return "h5-focus";
  }

  platform?.nextTick?.(() => {
    platform?.pageScrollTo?.({
      duration: 0,
      selector: `#${RESULT_TRIGGER_ID}`,
    });
    platform?.showToast?.({
      duration: 1500,
      icon: "none",
      title: RESTORE_MESSAGE,
    });
  });
  return "weapp-context";
}
