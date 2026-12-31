// Preserve independent choices even when the same form occurs in two slots.
// A change from the legacy defense sheet replaces only the edited slots.
export const drafts = new WeakMap();
export const keyFor = ({ snapshot }) =>
  "rock-calculator.miniapp.squad.v1." + (snapshot.meta?.serverId ?? "cn") + "." + (snapshot.meta?.seasonId ?? "default");

// 防守面只显示实际接收本次试排的队伍，与配队页共用当前会话和同一赛季存档。
export function activeSquadName(ctx, storage) {
  if (!ctx.store || !ctx.snapshot) return "";
  try {
    const memory = drafts.get(ctx.store);
    const raw = memory?.state ?? storage.getStorageSync(keyFor(ctx));
    if (raw == null || raw === "") return "队伍 1";
    const state = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (memory?.unsynced ?? state.unsynced) return "";
    return state.teams?.[state.active]?.name || "";
  } catch {
    return "";
  }
}
