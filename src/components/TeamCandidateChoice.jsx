import { Star } from "@phosphor-icons/react";
import { useToolLocale } from "../i18n/useToolLocale.js";
import { isCandidate } from "../hooks/useTeamCandidates.js";

export function TeamCandidateChoice({ candidates, spirit, compact = false }) {
  const { t } = useToolLocale();
  if (!candidates) return null;
  const marked = isCandidate(candidates.preferences[spirit.id]);
  const name = t(spirit.fullName);
  const title = t(marked ? "移出候选" : "加入候选");
  return <button type="button" className={compact ? "team-dex__star" : "team-dex__bookmark"}
    aria-pressed={marked} title={title}
    aria-label={compact ? t(marked ? "移出候选 · {name}" : "加入候选 · {name}", {name}) : title}
    onClick={() => candidates.change(spirit.id, marked ? "" : "include")}>
    <Star size={compact ? 16 : 18} weight={marked ? "fill" : "regular"} aria-hidden="true" />
    {!compact && t(marked ? "已星标" : "加入候选")}
  </button>;
}
