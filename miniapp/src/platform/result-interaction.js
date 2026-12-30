export const RESULT_TRIGGER_ID = "result-bar-trigger";

const RESTORE_MESSAGE = "已关闭伤害结果，已返回结果栏";

// 只处理初始视口里被底栏切到的说明。还原滚动和上次留白，不追着用户的手势移动。
export function skillNoteGap(note, footer, scrollTop, previous = 0) {
  const available = footer.top - (note.top + scrollTop - previous);
  return available > 0 && available < note.height ? Math.ceil(available) : 0;
}

// 只在用户展开时补足底栏挡住的距离，保持其他操作的滚动位置。
export function revealAboveResultBar(platform, stageScroll) {
  let active = true;
  platform?.nextTick?.(() => {
    if (!active || !platform.pageScrollTo) return;
    const query = platform.createSelectorQuery?.();
    if (!query?.selectViewport) return;
    if (stageScroll) {
      if (!query.selectAll) return;
      query.selectAll(".workspace--four.stages-open .skill-panel--active .skill-result-row").boundingClientRect();
      query.selectAll(".workspace--four.stages-open .skill-panel--active .exchange-target").boundingClientRect();
    } else {
      query.select(".workspace--one .condition-editor__manual").boundingClientRect();
    }
    query.select(".result-bar").boundingClientRect();
    query.selectViewport().scrollOffset();
    query.exec((rows = []) => {
      const [footer, viewport] = rows.slice(-2);
      const bottom = stageScroll ? (rows[0]?.[3] || rows[1]?.[3])?.bottom : rows[0]?.bottom;
      if (!active || !(bottom > footer?.top) || !Number.isFinite(viewport?.scrollTop)) return;
      const scrollTop = Math.ceil(viewport.scrollTop + bottom - footer.top + (stageScroll ? 6 : 8));
      if (stageScroll) stageScroll.current = { from: viewport.scrollTop, to: scrollTop };
      platform.pageScrollTo({ scrollTop, duration: 0 });
    });
  });
  return () => {
    active = false;
    if (stageScroll) stageScroll.current = null;
  };
}

// 先读再收起。折叠后的文档会将手动上滑位置截到新底部，无法再判定是否由用户移动。
export function collapseStages(platform, stageScroll, close) {
  const moved = stageScroll.current;
  if (!moved) return close();
  const query = platform.createSelectorQuery();
  query.selectViewport().scrollOffset();
  query.exec(([view] = []) => {
    if (stageScroll.current !== moved) return;
    if (Math.abs(view?.scrollTop - moved.to) < 1) {
      platform.pageScrollTo({ scrollTop: moved.from, duration: 0 });
    }
    close();
  });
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
