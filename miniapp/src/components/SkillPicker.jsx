import { useEffect, useMemo, useRef, useState } from "react";
import { usePickerInset } from "./usePickerInset.js";
import { usePickerFocus } from "./usePickerFocus.js";
import {
  Button,
  Image,
  Input,
  ScrollView,
  Text,
  View,
} from "@tarojs/components";
import selectedIcon from "../assets/icons/status-check.png";
import {
  buildSkillCategoryOptions,
  filterSkillChoices,
  inSkillCategory,
  unresolvedPowerLabel,
  SKILL_CATEGORY_LABELS,
} from "../view-models/skill-filters.js";
import searchIcon from "../assets/icons/search.png";
import ElementIcon from "./ElementIcon.jsx";
import SkillIcon from "./SkillIcon.jsx";
import EntityChangeHint from "./EntityChangeHint.jsx";

const BATCH = 12;

function entryId(entry) {
  if (typeof entry === "string") return entry;
  return entry?.skillId ?? entry?.id ?? null;
}

function readInputValue(event) {
  return event?.detail?.value ?? event?.target?.value ?? "";
}

function mergeDefinedSkillFields(base, override) {
  if (!base) return override;
  if (!override) return base;

  return Object.entries(override).reduce((merged, [key, value]) => {
    if (value !== undefined) merged[key] = value;
    return merged;
  }, { ...base });
}

function SkillMeta({ skill, compact, reflectedPower }) {
  const pending = unresolvedPowerLabel(skill);
  if (pending) {
    return (
      <View className="skill-picker__meta">
        <Text className="skill-picker__meta-item">{pending}</Text>
      </View>
    );
  }
  const reflecting = compact && Number.isFinite(reflectedPower);
  const manual = Number.isFinite(skill?.manualPanelPower);
  const manualStatic = Number.isFinite(skill?.manualStaticPower);
  const power = manual ? skill.manualPanelPower : manualStatic ? skill.manualStaticPower
    : reflecting ? reflectedPower : Number(skill?.basePower);
  const powerText = reflecting || manual || manualStatic || (Number.isFinite(power) && power > 0)
    ? compact ? power : `${manual ? "显示威力" : manualStatic ? "静态威力" : "威力"} ${power}`
    : "辅助";
  const cost = skill?.cost;

  return (
    <View className="skill-picker__meta">
      <Text className="skill-picker__meta-item">
        {reflecting ? "反击" : SKILL_CATEGORY_LABELS[skill?.category] ?? "技能"}
      </Text>
      <Text className={Number.isFinite(powerText) ? "skill-picker__meta-item slot-power" : "skill-picker__meta-item"}>{powerText}</Text>
      {Number.isFinite(cost) ? (
        <Text className="skill-picker__meta-item">能量 {cost}</Text>
      ) : null}
    </View>
  );
}

function skillSummary(skill) {
  const pending = unresolvedPowerLabel(skill);
  if (pending) return pending;
  const category = SKILL_CATEGORY_LABELS[skill.category] ?? "技能";
  const power = Number(skill.basePower) > 0
    ? `威力 ${skill.basePower}`
    : "辅助";
  const cost = Number.isFinite(skill.cost)
    ? `能量 ${skill.cost}`
    : "";
  return [skill.type ?? "未知系", category, power, cost]
    .filter(Boolean)
    .join(" · ");
}

export default function SkillPicker({
  choices,
  compact = false,
  fallbackSkill,
  fixed,
  label,
  onChange,
  onOpen,
  otherSlots,
  renderTrigger,
  slot,
  showSkillIcons = true,
  vacant,
  value,
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("all");
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(BATCH);
  const [listKey, setListKey] = useState(0);
  const touched = useRef(false);
  const pickerInset = usePickerInset(open, keyboardHeight);
  const [inputProps, setSearchFocused] = usePickerFocus(open, setKeyboardHeight);
  const selectedId = entryId(value);
  const selected = choices.find((skill) => skill.id === selectedId);
  const fallbackName = fallbackSkill?.skillName ?? fallbackSkill?.name;
  const fallbackDisplay = fallbackName
    ? {
        basePower:
          fallbackSkill.displayedPower ??
          fallbackSkill.skillPower ??
          fallbackSkill.basePower,
        category:
          fallbackSkill.skillCategory ?? fallbackSkill.category,
        cost: fallbackSkill.skillCost ?? fallbackSkill.cost,
        name: fallbackName,
        manualStaticPower: fallbackSkill.powerSource === "manual-static" ? fallbackSkill.staticPower : null,
        manualPanelPower: fallbackSkill.powerSource === "manual-panel" || fallbackSkill.powerSource === "legacy-displayed"
          ? fallbackSkill.panelPower : null,
        type: fallbackSkill.skillType ?? fallbackSkill.type,
      }
    : null;
  const fallbackMatchesSelection = !selected ||
    entryId(fallbackSkill) === selectedId;
  const displayed = mergeDefinedSkillFields(
    selected,
    fallbackMatchesSelection ? fallbackDisplay : null,
  );
  const matches = useMemo(() => filterSkillChoices(choices, { query }), [choices, query]);
  const categoryOptions = useMemo(
    () => buildSkillCategoryOptions(choices, matches), [choices, matches],
  );
  const activeCategory = categoryOptions.find(option => option.key === category) ?? categoryOptions[0];
  const filteredChoices = useMemo(() => {
    if (activeCategory.key !== "all") return matches.filter(skill => inSkillCategory(skill, activeCategory.key));
    // Keep the current skill reachable without rendering every preceding row.
    if (!query.trim() && selected && matches.includes(selected)) {
      return [selected, ...matches.filter(skill => skill !== selected)];
    }
    return matches;
  }, [activeCategory, matches, query, selected]);
  const more = filteredChoices.length > limit;
  const loadMore = () => { if (more) setLimit(limit + BATCH); };

  useEffect(() => {
    if (category !== activeCategory.key) setCategory(activeCategory.key);
  }, [category, activeCategory]);

  function updateFilters(nextCategory, nextQuery) {
    if (touched.current || limit > BATCH) {
      touched.current = false;
      setListKey(key => key + 1);
    }
    setLimit(BATCH);
    setCategory(nextCategory);
    setQuery(nextQuery);
  }
  const resetFilters = () => updateFilters("all", "");

  function toggle() {
    if (fixed) { onOpen?.(); return; }
    const nextOpen = !open;
    if (nextOpen) resetFilters();
    setSearchFocused(false);
    setKeyboardHeight(0);
    setOpen(nextOpen);
    if (nextOpen && !compact) onOpen?.();
  }

  function close() {
    resetFilters();
    setSearchFocused(false);
    setKeyboardHeight(0);
    setOpen(false);
  }

  function select(skillId) {
    onChange(skillId);
    close();
  }

  const crowded = compact && slot?.damageLength >= 4 && (displayed?.name?.length ?? 0) + slot.damageLength >= 9;
  const icon = displayed?.type ? (
    showSkillIcons
      ? <SkillIcon className="skill-picker__trigger-icon" skill={displayed} />
      : <ElementIcon type={displayed.type} />
  ) : null;
  const title = (
    <View className="skill-picker__trigger-copy">
      <Text className="skill-picker__label">{label}</Text>
      <View className="skill-picker__name-row">
        <Text className="skill-picker__name">
          {displayed?.name ?? "请选择技能"}
        </Text>
        {fixed && !slot ? <Text className="skill-picker__ranked-ban">固定</Text> : null}
        {!compact && displayed?.rankedBanned ? (
          <Text className="skill-picker__ranked-ban">排位禁用</Text>
        ) : null}
        {!compact && <EntityChangeHint changeInfo={displayed?.changeInfo} />}
      </View>
      {displayed ? (
        <SkillMeta
          skill={displayed}
          compact={compact}
          reflectedPower={fallbackMatchesSelection ? fallbackSkill?.reflectedPower : undefined}
        />
      ) : (
        <Text className="skill-picker__meta">仅显示可学习技能</Text>
      )}
    </View>
  );
  const layout = vacant ? " slot-add" : !slot ? "" : compact ? " slot-pair" : " single-pair";
  return (
    <View className={"skill-picker" + layout + (crowded ? " slot-crowded" : "")}>
      {renderTrigger ? renderTrigger(toggle, displayed, icon) : slot && fixed ? <Text className="slot-lock">固定</Text> : (
        <Button
          aria-expanded={open}
          aria-label={fixed ? `查看${label}固定技能` : `选择${label}`}
          aria-description={slot ? `更换${displayed?.name ?? "技能"}` : undefined}
          className={[
            "skill-picker__trigger",
            !displayed ? "skill-picker__trigger--empty" : "",
            displayed && !displayed.type ? "skill-picker__trigger--without-icon" : "",
            open ? "skill-picker__trigger--expanded" : "",
          ].filter(Boolean).join(" ")}
          hoverClass="button-hover"
          onClick={toggle}
        >
          {vacant ? "＋ 选技能" : slot ? (
            <>
              {icon ?? "＋"}
              {/* 千岛原生按钮会过滤 aria-label，给读屏保留文字名称。 */}
              <Text className="skill-picker__a11y">更换{label}</Text>
            </>
          ) : (
            <>
              {icon}
              {title}
              {!compact && displayed && !fixed && <Text className="single-replace">换招</Text>}
            </>
          )}
        </Button>
      )}
      {slot && (
        <Button
          aria-label={fixed ? `查看${label}固定技能` : slot.label}
          aria-pressed={slot.selected}
          aria-hidden={slot.resultsHidden}
          className={[
            slot.className,
            compact ? "slot-main" : "single-main",
            compact && (displayed?.name?.length > 4 || slot.wide) ? "slot-wide" : "",
            compact && slot.percentLength >= 7 ? "slot-extreme" : "",
            compact && displayed?.name?.length <= 4 && slot.damageLength < 4 ? "slot-regular" : "",
            compact && slot.nonDamage ? "slot-support" : "",
          ].filter(Boolean).join(" ")}
          hoverClass="button-hover"
          tabIndex={slot.resultsHidden ? -1 : 0}
          onClick={slot.onClick}
        >
          {title}
          <View className={compact ? "slot-numbers" : "single-numbers"}>{slot.numbers}</View>
        </Button>
      )}
      {open ? (
        <View
          className="skill-picker__overlay"
          catchMove
          style={{
            "--skill-picker-keyboard-height": pickerInset,
          }}
        >
          <View
            aria-label={`关闭${label}选项`}
            className="skill-picker__backdrop"
            onClick={close}
            role="button"
          />
          <View
            aria-label={`${label}选项`}
            aria-modal="true"
            className="skill-picker__sheet"
            role="dialog"
          >
            <View className="skill-picker__sheet-header">
              <View className="skill-picker__sheet-heading">
                <Text className="skill-picker__sheet-title">{label.replace(/^(攻击方|出招方)/, "出招 · ").replace(/^(防守方|目标方)/, "目标 · ")}</Text>
                <Text className="skill-picker__sheet-count">
                  {query.trim()
                    ? category === "all"
                      ? `${filteredChoices.length} 项匹配`
                      : `${activeCategory.label} ${filteredChoices.length} 项`
                    : displayed?.name ? `已选 ${displayed.name}` : "空位"}
                </Text>
              </View>
              <Button
                aria-label={`关闭${label}选项`}
                className="skill-picker__close"
                hoverClass="button-hover"
                onClick={close}
              >
                ×
              </Button>
            </View>
            <View
              aria-label="技能分类"
              className={"skill-picker__categories" + (categoryOptions.length === 6 ? " skill-picker__categories--six" : "")}
              role="group"
            >
              {categoryOptions.map((option) => {
                const isActive = option.key === activeCategory.key;
                return (
                  <Button
                    aria-label={`筛选${option.label}技能，共 ${option.count} 项`}
                    aria-pressed={isActive}
                    className={[
                      "skill-picker__category",
                      isActive ? "skill-picker__category--active" : "",
                    ].filter(Boolean).join(" ")}
                    hoverClass="button-hover"
                    key={option.key}
                    onClick={() => updateFilters(isActive ? "all" : option.key, query)}
                  >
                    <Text>{option.label}</Text>
                    <Text className="skill-picker__category-count">
                      {option.count}
                    </Text>
                  </Button>
                );
              })}
            </View>
            <View className="skill-picker__search-wrap">
              <View className="skill-picker__search-field">
                <Image
                  alt="搜索"
                  className="skill-picker__search-icon"
                  mode="aspectFit"
                  src={searchIcon}
                />
                <Input
                  adjustPosition={false}
                  aria-label={`搜索${label}`}
                  className="skill-picker__search"
                  confirmType="search"
                  {...inputProps}
                  onInput={(event) => updateFilters(category, readInputValue(event))}
                  placeholder="搜索技能名、系别或拼音"
                  type="text"
                  value={query}
                />
                {query ? (
                  <Button
                    aria-label={`清空${label}搜索`}
                    className="picker-search-clear"
                    hoverClass="button-hover"
                    onClick={() => {
                      updateFilters(category, "");
                      setSearchFocused(true);
                    }}
                  >
                    ×
                  </Button>
                ) : null}
              </View>
            </View>
            <ScrollView
              key={listKey}
              aria-label={`${label}可选技能`}
              className="skill-picker__options"
              lowerThreshold={144}
              onScrollToLower={loadMore}
              onTouchStart={() => { touched.current = true; }}
              scrollY
              showScrollbar={false}
            >
              <View className="skill-picker__options-content">
              {filteredChoices.length ? (
                filteredChoices.slice(0, limit).map((skill) => {
                  const isSelected = skill.id === selectedId;
                  const used = otherSlots?.flatMap((item, i) => entryId(item) === skill.id ? [i + 1] : []);
                  const occupied = used?.length ? `已在第${used.join("、")}格` : "";
                  return (
                    <Button
                      aria-label={`${skill.name} ${skill.rankedBanned ? "排位禁用 " : ""}${skillSummary(skill)}${occupied ? "，" + occupied : ""}`}
                      aria-pressed={isSelected}
                      className={
                        isSelected
                          ? "skill-picker__option skill-picker__option--selected"
                          : "skill-picker__option"
                      }
                      hoverClass="button-hover"
                      id={`skill-picker-option-${skill.id}`}
                      key={skill.id}
                      onClick={() => select(skill.id)}
                    >
                      {showSkillIcons ? (
                        <SkillIcon
                          className="skill-picker__option-icon"
                          skill={skill}
                        />
                      ) : (
                        <ElementIcon type={skill.type} />
                      )}
                      <View className="skill-picker__option-copy">
                        <View className="skill-picker__option-title">
                          <Text className="skill-picker__option-name">
                            {skill.name}
                          </Text>
                          {skill.rankedBanned ? (
                            <Text className="skill-picker__ranked-ban">排位禁用</Text>
                          ) : null}
                          <EntityChangeHint changeInfo={skill.changeInfo} />
                        </View>
                        <SkillMeta skill={skill} />
                        {occupied && <Text className="slot-used">{occupied}</Text>}
                      </View>
                      {isSelected ? (
                        <Image
                          alt="当前已选技能"
                          className="skill-picker__selected-icon"
                          mode="aspectFit"
                          src={selectedIcon}
                        />
                      ) : <View className="skill-picker__selected-spacer" />}
                    </Button>
                  );
                })
              ) : (
                <View className="skill-picker__empty">
                  <Text>
                    {choices.length
                      ? "当前筛选无结果"
                      : "当前宠物没有可用技能数据"}
                  </Text>
                  {choices.length ? (
                    <Button
                      className="skill-picker__clear"
                      hoverClass="button-hover"
                      onClick={resetFilters}
                    >
                      清除筛选
                    </Button>
                  ) : null}
                </View>
              )}
              {more && <Button className="skill-picker__clear skill-picker__more" hoverClass="button-hover"
                onClick={loadMore}>继续显示</Button>}
              </View>
            </ScrollView>
          </View>
        </View>
      ) : null}
    </View>
  );
}
