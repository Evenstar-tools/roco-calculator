import SeasonAssetImage from "./SeasonAssetImage.jsx";
import { useState } from "react";
import { Button, Text, View } from "@tarojs/components";
import { createCombatantView } from "../view-models/combatant.js";
import CurrentHpInput from "./CurrentHpInput.jsx";
import CombatantDetails from "./CombatantDetails.jsx";
import FavoriteButton from "./FavoriteButton.jsx";
import QuickCombatantControls from "./QuickCombatantControls.jsx";
import SpiritPicker from "./SpiritPicker.jsx";
import ElementIcon from "./ElementIcon.jsx";
import EntityChangeHint from "./EntityChangeHint.jsx";
import BattleLevelControl from "./BattleLevelControl.jsx";

const SIDE_LABELS = {
  attacker: "攻击方",
  defender: "防守方",
};

export function showsMoeTrait(configuration, spirit) {
  return Boolean(configuration?.s6Turn?.moe && spirit?.battleFormTraitRetained);
}

export default function CombatantCard({
  configuration,
  favorite,
  favoriteIds,
  imageUrl,
  imageUrls,
  levelControl,
  onLevelChange,
  identityOnly = false,
  active = false,
  onActivate,
  editing,
  onEdit,
  onParameters,
  panel: preparedPanel,
  health,
  onHealthChange,
  onIvChange,
  onChange,
  onFormChange,
  onFavoriteToggle,
  onNatureChange,
  onPickerOpenChange,
  pickerOpen: controlledPickerOpen,
  side,
  sideLabel = SIDE_LABELS[side] ?? "当前",
  snapshot,
  spirit,
  spirits,
}) {
  const [failedUrl, setFailedUrl] = useState(null);
  const panel = preparedPanel ?? (onParameters && spirit ? createCombatantView(snapshot, configuration) : null);
  const speed = panel?.stats.find(({ key }) => key === "speed")?.panel;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [internalPickerOpen, setInternalPickerOpen] = useState(false);
  const pickerOpen = typeof controlledPickerOpen === "boolean"
    ? controlledPickerOpen
    : internalPickerOpen;
  const spiritName = spirit?.fullName ?? spirit?.name ?? "尚未选择";
  const types = spirit?.types ?? [];
  const formAt = onParameters ? spiritName.indexOf("（") : -1;
  const name = formAt > 0 ? spiritName.slice(0, formAt) : spiritName;
  const form = formAt > 0 ? spiritName.slice(formAt + 1, -1).replace(/(?:的样子|分支|口味)$/u, "") : "";
  const editedHp = Number.isFinite(health?.defenderHp) && health.defenderHp < health.defenderMaxHp;
  const editProps = onEdit && onParameters ? {
    "aria-label": `调整${sideLabel}性格和个体`,
    "aria-pressed": editing,
    role: "button",
    tabIndex: 0,
    onClick(event) {
      event.stopPropagation();
      onEdit(side);
    },
  } : {};
  const hint = <EntityChangeHint changeInfo={spirit?.changeInfo} />;
  const avatar = imageUrl && imageUrl !== failedUrl ? (
    <SeasonAssetImage
      alt={`${spiritName}头像`}
      aria-label={`${spiritName}头像`}
      className="combatant-card__image"
      mode="aspectFit"
      src={imageUrl}
      onError={() => setFailedUrl(imageUrl)}
    />
  ) : (
    <Text aria-hidden="true" className="combatant-card__fallback">{spirit ? spiritName.slice(0, 1) : "＋"}</Text>
  );

  function setPickerOpen(nextValue) {
    const nextOpen = typeof nextValue === "function"
      ? nextValue(pickerOpen)
      : nextValue;
    if (typeof controlledPickerOpen !== "boolean") {
      setInternalPickerOpen(nextOpen);
    }
    onPickerOpenChange?.(nextOpen);
  }

  return (
    <View
      aria-label={`${sideLabel}配置`}
      className={[
        `combatant-card combatant-card--${side}`,
        active ? "combatant-card--active" : "",
        editing ? "is-editing" : "",
        identityOnly ? "combatant-card--identity-only" : "",
      ].filter(Boolean).join(" ")}
    >
      <View
        aria-label={`${sideLabel}宠物摘要`}
        aria-pressed={identityOnly ? active : undefined}
        className={"combatant-card__summary" + (form ? " duel-form" : "") + (name.length >= 5 || form.length >= 5 ? " duel-long" : "") + (name.length > 5 ? " duel-extra" : "")}
        hoverClass={pickerOpen ? "none" : "pick-press"}
        hoverStartTime={0}
        hoverStayTime={60}
        onClick={(event) => {
          event.stopPropagation();
          onActivate?.();
          if (identityOnly) setPickerOpen(true);
        }}
        role={identityOnly ? "button" : undefined}
        tabIndex={identityOnly ? 0 : undefined}
      >
        {onParameters ? <View className="duel-avatar">{avatar}{hint}</View> : avatar}
        <View className="combatant-card__identity">
          {!onParameters && <Text className="combatant-card__label">{sideLabel}</Text>}
          {onParameters && <View className="duel-kicker" {...editProps}>
            <Text className="combatant-card__label">{active ? "出招" : "目标"}</Text>
            {form ? <Text className="duel-form__name">{form}</Text> : null}
            {types.length > 0 && (
              <View className={form ? "combatant-card__types duel-form-types" : "combatant-card__types"}>
                {types.length === 1 && <ElementIcon type={types[0]} />}
                <Text>{types.join(" · ")}</Text>
              </View>
            )}
          </View>}
          <View className="combatant-card__name-row">
            <Text className="combatant-card__name">{name}</Text>
            {onParameters ? <Text aria-hidden="true" className="fold-mark" /> : hint}
          </View>
          {!onParameters && types.length > 0 && (
            <View className="combatant-card__types">
              {types.length === 1 && <ElementIcon type={types[0]} />}
              <Text>{types.join(" · ")}</Text>
            </View>
          )}
          {spirit?.calculationStatus === "pending-race-stats" ? (
            <Text className="combatant-card__pending">
              种族值待确认
            </Text>
          ) : null}
        </View>
        {spirit && !identityOnly ? (
          <FavoriteButton
            favorite={favorite}
            onToggle={() => onFavoriteToggle?.(spirit.id)}
            spiritName={spiritName}
          />
        ) : null}
      </View>
      {panel ? (
        <View className="duel-stats">
          {Number.isFinite(health?.defenderMaxHp) ? (
            <View className={editedHp ? "duel-hp edited-hp" : "duel-hp"}>
              <Text className="duel-unit">HP</Text>
              <CurrentHpInput className="duel-hp__input" label={active ? "出招方当前生命" : "目标当前生命"}
                maxHp={health.defenderMaxHp} onChange={onHealthChange}
                resetKey={`${side}:${spirit.id}:${active}`} value={health.defenderHp} />
              <Text className="duel-limit" {...editProps}>/ {health.defenderMaxHp}</Text>
            </View>
          ) : null}
          <Button className="duel-params" aria-label={`打开${sideLabel}详细参数`} onClick={onParameters}
            hoverClass="button-hover">
            {panel.stats.length ? (
              <View className="duel-params__readout">
                <View className="duel-params__row">
                  速度 <Text className="duel-params__value">{speed}</Text>
                </View>
                <View className="duel-params__row duel-iv">
                  {panel.nature.name} · 满 {panel.stats.filter(({ displayIv }) => displayIv === 60).length}
                </View>
              </View>
            ) : null}
            <Text className="duel-params__link">参数 ›</Text>
          </Button>
        </View>
      ) : null}
      {levelControl ? (
        <BattleLevelControl control={levelControl.control} value={levelControl.value}
          onChange={onLevelChange} side={side} />
      ) : null}
      {showsMoeTrait(configuration, spirit) ? (
        <Text className="combatant-card__form-note">
          特性沿用：{spirit.traitName}
        </Text>
      ) : null}
      <SpiritPicker
        sideLabel={sideLabel}
        favoriteIds={favoriteIds}
        hideTrigger={identityOnly}
        imageUrls={imageUrls}
        onChange={onChange}
        onFormChange={onFormChange}
        formSide={configuration}
        onOpenChange={identityOnly ? setPickerOpen : undefined}
        open={identityOnly ? pickerOpen : undefined}
        side={side}
        spirits={spirits}
        value={spirit?.id ?? null}
      />
      {!identityOnly && spirit ? (
        <QuickCombatantControls
          configuration={configuration}
          onIvChange={onIvChange}
          onNatureChange={onNatureChange}
          side={side}
        />
      ) : null}
      {!identityOnly && spirit ? (
        <Button
          aria-expanded={detailsOpen}
          aria-label={`${detailsOpen ? "收起" : "展开"}${sideLabel}属性配置`}
          className={detailsOpen
            ? "combatant-card__details-toggle combatant-card__details-toggle--expanded"
            : "combatant-card__details-toggle"}
          onClick={() => setDetailsOpen((open) => !open)}
        >
          {detailsOpen ? "收起详细数值" : "详细数值"}
        </Button>
      ) : null}
      {!identityOnly && detailsOpen ? (
        <CombatantDetails
          configuration={configuration}
          onIvChange={onIvChange}
          onNatureChange={onNatureChange}
          side={side}
          snapshot={snapshot}
        />
      ) : null}
    </View>
  );
}
