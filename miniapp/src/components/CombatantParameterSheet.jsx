import { useRef, useState } from "react";
import { Button, Text, View } from "@tarojs/components";
import { damagePresentation } from "../view-models/result-presentation.js";
import SeasonAssetImage from "./SeasonAssetImage.jsx";
import SkillIcon from "./SkillIcon.jsx";
import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import CombatantDetails from "./CombatantDetails.jsx";
import { resolveBattleSpirit } from "../shared/domain/battle-form.js";
import QuickCombatantControls from "./QuickCombatantControls.jsx";

export const SIDE_LABELS = Object.freeze({
  attacker: "攻击方",
  defender: "防守方",
});

export default function CombatantParameterSheet({
  calculation,
  configuration,
  imageUrl,
  showSkillIcons = true,
  onSavePreset,
  onClose,
  onAnalyze,
  onIvChange,
  onNatureChange,
  open,
  side,
  sideLabel = SIDE_LABELS[side] ?? "当前",
  snapshot,
}) {
  const [quick, setQuick] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const request = useRef(0);
  const damage = calculation?.status === "exact" ? damagePresentation(calculation.selectedResult).damage : null;
  const original = useRef(damage).current;
  if (!open) return null;
  function edit(change) {
    return (...args) => { request.current++; setSaveStatus(""); change(...args); };
  }
  const editIv = edit(onIvChange);
  const editNature = edit(onNatureChange);
  async function save() {
    const ticket = ++request.current;
    setSaveStatus("保存中…");
    let ok;
    try { ok = await onSavePreset(); } catch { ok = false; }
    if (ticket === request.current) setSaveStatus(ok ? "已保存个人配点" : "保存失败，重试");
  }
  const spirit = resolveBattleSpirit(snapshot, configuration);
  const spiritName = spirit?.fullName ?? spirit?.name;
  const result = calculation?.selectedResult;
  const skill = showSkillIcons && result?.skillId ? getSnapshotIndexes(snapshot).skills[result.skillId] : null;

  return (
    <View className="parameter-sheet__overlay" onClick={onClose}>
      <View
        aria-label={`${sideLabel}参数设置`}
        aria-modal="true"
        className={`parameter-sheet parameter-sheet--${side}`}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <View className="parameter-sheet__header">
          <View className="parameter-sheet__identity">
            {imageUrl && <SeasonAssetImage className="stat-icon" mode="aspectFit" src={imageUrl} />}
            <Text className="parameter-sheet__title">{spiritName || "能力参数"}</Text>
            <Text className="parameter-sheet__eyebrow">{sideLabel === "攻击方" || sideLabel === "出招方" ? "出招" : "目标"}</Text>
          </View>
          <Button
            aria-label={`完成${sideLabel}参数设置`}
            className="parameter-sheet__done"
            hoverClass="button-hover"
            onClick={onClose}
          >
            应用到本场
          </Button>
        </View>
        <View className="parameter-sheet__content">
          <CombatantDetails
            onAnalyze={onAnalyze}
            configuration={configuration}
            onIvChange={editIv}
            onNatureChange={editNature}
            side={side}
            sideLabel={sideLabel}
            snapshot={snapshot}
            beforeStats={<>
              <View className="iv-tools">
                <Text className="iv-title">个体值<Text className="iv-range"> 0 – 60</Text></Text>
                <Button aria-expanded={quick} className="iv-quick" onClick={() => setQuick(!quick)}>
                  快捷调整<Text aria-hidden="true" className={quick ? "iv-caret iv-caret--up" : "iv-caret"} />
                </Button>
              </View>
              {quick && <QuickCombatantControls numeric configuration={configuration} side={side}
                sideLabel={sideLabel} onIvChange={editIv} onNatureChange={editNature} />}
            </>}
            afterStats={Number.isFinite(damage) && (
              <View className="iv-result">
                {skill && <SkillIcon className="iv-result__icon" skill={skill} />}
                <Text className="iv-title">{result.skillName || "本次"}</Text>
                <Text className="iv-result__value">伤害 {Number.isFinite(original) && damage !== original && `${original} → `}
                  <Text className="iv-result__damage">{damage}</Text>
                </Text>
              </View>
            )}
          />
          {onSavePreset && <Button className="panel-analysis" disabled={saveStatus === "保存中…"}
            onClick={save}>{saveStatus || "保存个人配点"}</Button>}
        </View>
      </View>
    </View>
  );
}
