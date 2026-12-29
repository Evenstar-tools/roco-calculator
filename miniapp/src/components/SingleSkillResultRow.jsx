import { Button, Text, View } from "@tarojs/components";
import SkillPicker from "./SkillPicker.jsx";
import { damagePresentation } from "../view-models/result-presentation.js";

export default function SingleSkillResultRow({
  choices,
  compact = false,
  fallbackSkill,
  fixed,
  label,
  onChange,
  onOpen,
  onOpenResult,
  resultsHidden = false,
  row,
  selected = false,
  showSkillIcons = true,
  value,
}) {
  const exact = row?.status === "exact" && Number.isFinite(row?.hpPercent);
  const presentation = damagePresentation(row);
  // 辅助类技能本来就不计伤害，不显示像缺数据一样的“--% HP”。
  const nonDamage = row?.message === "非伤害技能不计算伤害";
  const damageLabel = exact ? presentation.damage ?? "—" : nonDamage ? "—" : "--";
  const percentValue = exact ? `${presentation.percent.toFixed(1)}%` : null;
  const percentLabel = exact ? percentValue : nonDamage ? "不计伤害" : "待确认";
  const skillName = row?.skillName ?? fallbackSkill?.name ?? "当前技能";
  const displaySkill = row
    ? {
        ...fallbackSkill,
        ...row,
        basePower:
          row.displayedPower ??
          row.skillPower ??
          row.basePower ??
          fallbackSkill?.basePower,
        category:
          row.skillCategory ?? row.category ?? fallbackSkill?.category,
        cost: row.skillCost ?? row.cost ?? fallbackSkill?.cost,
        name: row.skillName ?? row.name ?? fallbackSkill?.name,
        type: row.skillType ?? row.type ?? fallbackSkill?.type,
      }
    : fallbackSkill;
  const vacant = compact && !value && !fixed && !exact && choices.length > 0 &&
    !displaySkill?.name && !displaySkill?.skillName && !displaySkill?.skillId;
  const damageLength = String(damageLabel).length;
  const percentLength = percentLabel.length;
  const longMetrics = damageLength >= 5 || percentLength >= 6;

  return (
    <View
      className={selected
        ? "skill-result-row skill-result-row--selected"
        : "skill-result-row"}
    >
      <SkillPicker
        choices={choices}
        fixed={fixed}
        compact={compact}
        fallbackSkill={displaySkill}
        label={label}
        onChange={onChange}
        onOpen={onOpen}
        showSkillIcons={showSkillIcons}
        vacant={vacant}
        value={value}
      />
      {!vacant && <Button
        aria-hidden={resultsHidden}
        aria-label={`查看${skillName}伤害 ${damageLabel} ${presentation.detail ?? (exact ? percentLabel + " HP" : percentLabel)}`}
        aria-pressed={selected}
        className={[
          "skill-result-row__result",
          selected ? "skill-result-row__result--selected" : "",
          longMetrics ? "skill-result-row__result--long" : "",
        ].filter(Boolean).join(" ")}
        hoverClass="button-hover"
        onClick={(event) => {
          event.stopPropagation();
          onOpenResult?.();
        }}
        tabIndex={resultsHidden ? -1 : 0}
      >
        <Text className={[
          "skill-result-row__damage",
          damageLength >= 5 ? "skill-result-row__damage--compact" : "",
          damageLength >= 7 ? "skill-result-row__damage--tight" : "",
        ].filter(Boolean).join(" ")}>{damageLabel}</Text>
        <Text className={[
          "skill-result-row__percent",
          nonDamage ? "skill-result-row__percent--muted" : "",
          percentLength >= 6 ? "skill-result-row__percent--compact" : "",
        ].filter(Boolean).join(" ")}>{percentLabel}</Text>
        {exact && presentation.hasStatusImpact ? (
          <Text className="skill-result-row__status">{presentation.freezePercent > 0 ? "含冻结" : "含异常"}</Text>
        ) : null}
      </Button>}
    </View>
  );
}
