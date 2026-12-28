import SeasonAssetImage from "./SeasonAssetImage.jsx";
import { useEffect, useMemo, useState } from "react";
import { Button, Input, Text, View } from "@tarojs/components";
import {
  createSpiritSearchIndex,
  searchSpiritsWithFavorites,
} from "../view-models/spirit-search.js";
import ElementIcon from "./ElementIcon.jsx";
import EntityChangeHint from "./EntityChangeHint.jsx";
import { getBattleFormChoices } from "../shared/domain/battle-form.js";

const SIDE_LABELS = {
  attacker: "攻击方",
  defender: "防守方",
};

function readInputValue(event) {
  return event?.detail?.value ?? event?.target?.value ?? "";
}

export default function SpiritPicker({
  favoriteIds = [],
  hideTrigger = false,
  imageUrls = {},
  value,
  spirits,
  onChange,
  onFormChange,
  formSide,
  onOpenChange,
  open: controlledOpen,
  side,
}) {
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = typeof controlledOpen === "boolean"
    ? controlledOpen
    : internalOpen;
  const index = useMemo(
    () => createSpiritSearchIndex({ spirits }),
    [spirits],
  );
  const sideLabel = SIDE_LABELS[side] ?? "当前";
  const selected = spirits.find((spirit) => spirit.id === value);
  const family = onFormChange ? getBattleFormChoices(spirits, formSide) : [];
  const choosingForm = !query.trim() && family.length > 1;
  const results = choosingForm ? family : query.trim()
    ? searchSpiritsWithFavorites(index, query, favoriteIds)
    : [];

  useEffect(() => {
    if (!open) setSearchFocused(false);
  }, [open]);

  function setOpen(nextValue) {
    const nextOpen = typeof nextValue === "function"
      ? nextValue(open)
      : nextValue;
    if (typeof controlledOpen !== "boolean") {
      setInternalOpen(nextOpen);
    }
    onOpenChange?.(nextOpen);
  }

  function selectSpirit(spiritId) {
    if (choosingForm) onFormChange(spiritId);
    else onChange(spiritId);
    setQuery("");
    setSearchFocused(false);
    setOpen(false);
  }

  function closePicker() {
    setQuery("");
    setSearchFocused(false);
    setOpen(false);
  }

  return (
    <View
      className={open ? "spirit-picker spirit-picker--open" : "spirit-picker"}
      onClick={(event) => event.stopPropagation()}
    >
      {open ? (
        <View
          aria-label={`关闭${sideLabel}宠物搜索`}
          className="spirit-picker__backdrop"
          onClick={closePicker}
        />
      ) : null}
      {!hideTrigger ? (
        <Button
          aria-expanded={open}
          aria-label={`更换${sideLabel}宠物`}
          className={open
            ? "spirit-picker__mobile-trigger spirit-picker__mobile-trigger--expanded"
            : "spirit-picker__mobile-trigger"}
          hoverClass="button-hover"
          onClick={() => setOpen((current) => !current)}
        >
          {selected ? "更换" : "选择"}
        </Button>
      ) : null}
      <View className="spirit-picker__search-field">
        <Input
          aria-label={`搜索${sideLabel}宠物`}
          className="spirit-picker__input"
          focus={searchFocused}
          onBlur={() => setSearchFocused(false)}
          onFocus={() => setSearchFocused(true)}
          placeholder={`搜索${sideLabel}宠物`}
          type="text"
          value={query}
          onInput={(event) => {
            setOpen(true);
            setQuery(readInputValue(event));
          }}
        />
        {query ? (
          <Button
            aria-label={`清空${sideLabel}宠物搜索`}
            className="picker-search-clear"
            hoverClass="button-hover"
            onClick={() => {
              setQuery("");
              setSearchFocused(true);
            }}
          >
            清空
          </Button>
        ) : null}
      </View>
      {open && !query.trim() && !choosingForm ? (
        <View className="spirit-picker__hint">
          <Text className="spirit-picker__hint-title">
            搜索{sideLabel}宠物
          </Text>
          <Text className="spirit-picker__hint-copy">
            输入名称关键字，选择后自动带出技能与种族值
          </Text>
        </View>
      ) : null}
      {open && (query.trim() || choosingForm) ? (
        <View
          aria-label={`${sideLabel}宠物搜索结果`}
          className="spirit-picker__results"
        >
          {choosingForm ? (
            <View className="spirit-picker__form-heading">
              <Text>同族形态</Text><Text>保留本场配置</Text>
            </View>
          ) : null}
          {results.length ? results.map((spirit) => {
            const imageUrl = imageUrls[spirit.id] ?? spirit.imageUrl;
            return (
              <Button
                aria-label={`${choosingForm ? "切换形态" : "选择"}${spirit.fullName ?? spirit.name}`}
                className={[
                  "spirit-picker__result",
                  spirit.id === value
                    ? "spirit-picker__result--selected"
                    : "",
                ].filter(Boolean).join(" ")}
                hoverClass="button-hover"
                key={spirit.id}
                onClick={() => selectSpirit(spirit.id)}
              >
                {imageUrl ? (
                  <SeasonAssetImage
                    alt={`${spirit.fullName ?? spirit.name}头像`}
                    aria-label={`${spirit.fullName ?? spirit.name}头像`}
                    className="spirit-picker__result-image"
                    mode="aspectFit"
                    src={imageUrl}
                  />
                ) : null}
                <View className="spirit-picker__result-copy">
                  <View className="spirit-picker__result-title">
                    <Text className="spirit-picker__result-name">
                      {spirit.fullName ?? spirit.name}
                    </Text>
                    <EntityChangeHint changeInfo={spirit.changeInfo} />
                  </View>
                  <View className="spirit-picker__result-types">
                    {(spirit.types ?? []).map((type) => (
                      <ElementIcon key={type} type={type} />
                    ))}
                    <Text>{(spirit.types ?? []).join(" · ")}</Text>
                    {choosingForm ? <Text>{spirit.id === value ? "当前形态" : spirit.stage}</Text> : null}
                    {spirit.calculationStatus === "pending-race-stats" ? (
                      <Text className="spirit-picker__result-pending">
                        种族值待确认
                      </Text>
                    ) : null}
                  </View>
                </View>
              </Button>
            );
          }) : (
            <Text className="spirit-picker__empty">
              未找到匹配宠物，试试全名或换个关键字
            </Text>
          )}
          {choosingForm ? (
            <Button className="spirit-picker__form-reload" onClick={() => {
              onChange(value);
              closePicker();
            }}>重新载入当前形态预设</Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
