import { useMemo, useState } from "react";
import { CaretDown, Lightning } from "@phosphor-icons/react";
import { getSnapshotIndexes } from "../domain/snapshot-indexes.js";
import { teamPanel } from "../features/team-ability/domain/team-roles.js";
import { useToolLocale } from "../i18n/useToolLocale.js";
import "./TeamSpeedOrder.css";

export function TeamSpeedOrder({ snapshot, members, currentIndex, opponentSpeed, onSelect }) {
  const { t } = useToolLocale();
  const [custom, setCustom] = useState(null);
  const speeds = useMemo(() => {
    const { spirits } = getSnapshotIndexes(snapshot);
    return members.flatMap((member, index) => {
      if (!member || member.needsRepair) return [];
      const spirit = spirits[member.spiritId];
      const speed = teamPanel(spirit, member)?.speed;
      return speed == null ? [] : [{ index, spirit, speed }];
    }).sort((a,b) => b.speed - a.speed || a.index - b.index);
  }, [members, snapshot]);
  if (speeds.length < 2) return null;
  const manual = custom?.base === opponentSpeed && custom != null;
  const value = manual ? custom.value : String(opponentSpeed ?? "");
  const target = /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 0;
  const ceiling = Math.max(target, speeds[0].speed, 1);
  return <details className="team-speed">
    <summary>
      <Lightning size={18} weight="fill" aria-hidden="true" />
      <strong>{t("队内速度")}</strong>
      {!!target && <span>{t("对手速度")} <b>{target}</b></span>}
      {!!target && <span>{t("{fast} 快 · {tie} 同速 · {slow} 慢", {
        fast:speeds.filter(row => row.speed > target).length,
        tie:speeds.filter(row => row.speed === target).length,
        slow:speeds.filter(row => row.speed < target).length,
      })}</span>}
      <CaretDown size={16} aria-hidden="true" />
    </summary>
    <div className="team-speed__controls">
      <small>{t("已保存配置")} · {t("60 级速度线")}</small>
      <label>{t("对手速度")}
        <input type="number" min="1" max="9999" value={value} onChange={e => setCustom({base:opponentSpeed, value:e.target.value})} />
      </label>
      {manual && <button type="button" onClick={() => setCustom(null)}>{t("跟随目标")}</button>}
      {!!value && !target && <span>1 – 9999</span>}
    </div>
    <div className="team-speed__list">
      {speeds.map(({ index, spirit, speed }) => {
        const diff = speed - target;
        return <button type="button" key={index} aria-pressed={index === currentIndex} onClick={() => onSelect(index)}>
          <span>{t(spirit.fullName)}</span>
          <b>{speed}</b>{!!target && <em data-fast={Math.sign(diff)}>{diff ? (diff > 0 ? "+" : "") + diff : t("同速")}</em>}
          <span className="team-speed__track" aria-hidden="true" data-fast={target ? Math.sign(diff) : undefined}
            style={{ "--speed-level": speed * 100 / ceiling + "%", "--speed-target": target ? target * 100 / ceiling + "%" : undefined }} />
        </button>;
      })}
    </div>
  </details>;
}
