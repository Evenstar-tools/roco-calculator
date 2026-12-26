import { QUICK_STATS } from "../domain/natures.js";
import { chooseDefaultSkillIds } from "../domain/skill-loadout.js";
import { getSnapshotIndexes } from "../domain/snapshot-indexes.js";

// A neutral starting point for uncovered forms, never a reviewed build. Use the
// equipped moves, not the race stats. A role decision belongs to the player.
function provisionalIvs(four, skills) {
  const moves = new Set(four.map(id => skills[id]?.category));
  const physical = moves.has("physical") || moves.has("dual");
  const magical = moves.has("magical") || moves.has("dual");
  const picks = physical && magical ? ["physicalAttack", "magicalAttack", "speed"]
    : physical || magical ? ["hp", physical ? "physicalAttack" : "magicalAttack", "speed"]
    : ["hp", "physicalDefense", "magicalDefense"];
  return Object.fromEntries(QUICK_STATS.map(key => [key, picks.includes(key) ? 60 : 0]));
}

export function pvpSource(snapshot, spirit) {
  if ((snapshot.meta?.serverId ?? snapshot.serverId ?? "cn") !== "cn" ||
      snapshot.meta?.seasonId !== "S6" || !spirit || !snapshot.pvpPresets) return null;
  if (snapshot.pvpPresets[spirit.id]) return "preset";
  if (spirit.previewDefaults?.authority === "boss-trial") return "bossTrial";
  if (spirit.previewDefaults?.displayIvs) return "card";
  if (snapshot.pvpVariants?.[spirit.id]) return "variant";
  return "trial";
}

// Fresh selections only. Personal configurations, pasted teams and edited
// members never pass through the fallback.
export function pvpDefault(snapshot, spiritId) {
  if (!snapshot.pvpPresets) return null;
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  const spirit = spirits[spiritId];
  const source = pvpSource(snapshot, spirit);
  if (!source) return null;
  const reference = source === "variant" ? snapshot.pvpVariants[spiritId] : spiritId;
  const preset = snapshot.pvpPresets[reference];
  const config = preset ?? spirit.previewDefaults;
  const four = preset ? [...preset.skills] : chooseDefaultSkillIds(snapshot, spiritId);
  return {
    spiritId,
    displayIvs: config?.displayIvs ? { ...config.displayIvs } : provisionalIvs(four, skills),
    natureId: config?.natureId ?? "neutral",
    skills: { four, single: four.find(Boolean) ?? null },
  };
}
