import { useFormPreferences } from "../state/form-preferences.jsx";
import SeasonAssetImage from "./SeasonAssetImage.jsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePickerInset } from "./usePickerInset.js";
import { usePickerFocus } from "./usePickerFocus.js";
import { Button, Input, Text, View } from "@tarojs/components";
import {
  createSpiritSearchIndex,
  searchSpiritsWithFavorites,
} from "../view-models/spirit-search.js";
import ElementIcon from "./ElementIcon.jsx";
import EntityChangeHint from "./EntityChangeHint.jsx";
import { getBattleFormChoices, moeRoute } from "../shared/domain/battle-form.js";
import { isSpiritDiscoveryHidden } from "../shared/domain/spirit-discovery.js";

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
  sideLabel = SIDE_LABELS[side] ?? "当前",
}) {
  const formMemory = useFormPreferences();
  const [temporaryPreset, setTemporaryPreset] = useState(null);
  const loadPreset = temporaryPreset ?? formMemory?.preferences?.[side] ?? false;
  function choosePreset(next) {
    if (next === loadPreset) return;
    setTemporaryPreset(next);
    formMemory?.remember(side, next);
  }
  const [query, setQuery] = useState("");
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = typeof controlledOpen === "boolean"
    ? controlledOpen
    : internalOpen;
  const pickerInset = usePickerInset(open, keyboardHeight);
  const [inputProps, setSearchFocused] = usePickerFocus(open, setKeyboardHeight);
  // Keep matching rows and their images mounted while typing. After a list
  // gesture, the next query needs a fresh container to reset native scrolling.
  const touched = useRef(false);
  const [listKey, setListKey] = useState(0);
  function changeQuery(next) {
    if (touched.current && next !== query) {
      touched.current = false;
      setListKey(key => key + 1);
    }
    setQuery(next);
  }
  const index = useMemo(
    () => createSpiritSearchIndex({ spirits }),
    [spirits],
  );
  const selected = spirits.find((spirit) => spirit.id === value);
  const family = onFormChange ? getBattleFormChoices(spirits, formSide)
    .filter(spirit => !isSpiritDiscoveryHidden(spirit)) : [];
  const choosingForm = !query.trim() && family.length > 1;
  // 只允许本人和本分支真实退阶沿用本场配置。升阶、同阶替换走常规选宠，
  // 读取所选精灵自己的特性、属性和个人/内置预设，不改写已有存档的身份。
  const route = open && choosingForm ? moeRoute({ spirits }, formSide) : [];
  const preserve = id => !loadPreset && route.some(spirit => spirit.id === id);
  const favorites = useMemo(() => {
    if (!open || !favoriteIds.length) return [];
    const ids = new Set(favoriteIds);
    return spirits.filter((spirit) => ids.has(spirit.id) && !isSpiritDiscoveryHidden(spirit));
  }, [favoriteIds, open, spirits]);
  const results = choosingForm ? family : query.trim()
    ? searchSpiritsWithFavorites(index, query, favoriteIds)
    : favorites;

  useEffect(() => {
    if (!open) { setTemporaryPreset(null); setSearchFocused(false); setKeyboardHeight(0); }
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
    if (preserve(spiritId)) onFormChange(spiritId);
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
      style={open ? { "--spirit-keyboard": pickerInset } : undefined}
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
          adjustPosition={false}
          confirmType="search"
          {...inputProps}
          placeholder={`搜索${sideLabel === "攻击方" || sideLabel === "出招方" ? "出招" : sideLabel === "防守方" || sideLabel === "目标方" ? "目标" : ""}精灵`}
          type="text"
          value={query}
          onInput={(event) => {
            if (!open) setOpen(true);
            changeQuery(readInputValue(event));
          }}
        />
        {query ? (
          <Button
            aria-label={`清空${sideLabel}宠物搜索`}
            className="picker-search-clear"
            hoverClass="button-hover"
            onClick={() => {
              changeQuery("");
              setSearchFocused(true);
            }}
          >
            ×
          </Button>
        ) : null}
        {open ? (
          <Button className="spirit-picker__cancel" hoverClass="button-hover" onClick={closePicker}>取消</Button>
        ) : null}
      </View>
      {open && !query.trim() && !choosingForm && !favorites.length ? (
        <View className="spirit-picker__hint">
          <Text className="spirit-picker__hint-title">
            {selected?.fullName ?? selected?.name ?? sideLabel}
          </Text>
          <Text className="spirit-picker__hint-copy">
            输入精灵名称搜索
          </Text>
        </View>
      ) : null}
      {open && (query.trim() || choosingForm || favorites.length > 0) ? (
        <View
          key={listKey}
          onTouchStart={() => { touched.current = true; }}
          onScroll={() => { touched.current = true; }}
          aria-label={`${sideLabel}宠物搜索结果`}
          className="spirit-picker__results"
        >
          {!query.trim() && favorites.length > 0 && !choosingForm ? (
            <Text className="spirit-picker__form-heading">我的收藏</Text>
          ) : null}
          {route.length > 1 ? (
            <View className="form-choices" aria-label="同族形态">
              {["萌化保留配置", "载入目标预设"].map((name, i) => (
                <Button key={name} aria-pressed={loadPreset === Boolean(i)}
                  className={loadPreset === Boolean(i) ? "spirit-picker__preset preset-on" : "spirit-picker__preset"}
                  onClick={() => choosePreset(Boolean(i))}>{name}</Button>
              ))}
            </View>
          ) : null}
          {results.length ? results.map((spirit) => {
            const imageUrl = imageUrls[spirit.id] ?? spirit.imageUrl;
            return (
              <Button
                aria-label={`${preserve(spirit.id) ? "切换形态" : "选择"}${spirit.fullName ?? spirit.name}`}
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
              未找到匹配宠物，试试全名
            </Text>
          )}
          {choosingForm ? (
            <Button className="spirit-picker__form-reload" aria-label="重新载入当前形态预设" onClick={() => {
              onChange(value);
              closePicker();
            }}>重载当前形态预设</Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
