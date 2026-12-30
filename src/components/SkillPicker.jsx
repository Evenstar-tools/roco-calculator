import { CaretDown, MagnifyingGlass, X } from "@phosphor-icons/react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EntityChangeHint } from "./EntityChangeHint.jsx";
import { SkillIcon } from "./SkillIcon.jsx";
import { fitPickerMenu, getPickerBounds } from "./picker-menu-layout.js";
import { useLocale } from "../i18n/LocaleContext.jsx";
import { useRuntime } from "../runtime/RuntimeContext.jsx";
import { localizeGlobalSkill } from "../runtime/global-entity-localization.js";

const CATEGORY_LABELS = {
  defense: "防御",
  dual: "双攻",
  magical: "魔法",
  physical: "物理",
  status: "状态",
};

const searchTextCache = new Map();
const OPTION_HEIGHT = 42;
const OPTION_OVERSCAN = 5;
const OPTION_VIEWPORT_HEIGHT = 360;
const MENU_GAP = 4;
const VIEWPORT_MARGIN = 8;

function pendingS6Parameters(skill, t) {
  if (skill.name === "占星术") return t("威力/能耗随机");
  const cost = t("耗 {value}", { value: skill.cost ?? t(skill.name === "怨灵" ? "动态" : "待确认") });
  if (skill.category === "status" || skill.category === "defense") return cost;
  if (skill.basePower == null && skill.cost == null) return t("威力/能耗待确认");
  const power = t("威 {value}", { value: skill.basePower ?? t("待确认") });
  return `${power} · ${cost}`;
}

export function resolveSkillMenuLayout({
  inputBottom,
  inputTop,
  viewportHeight,
  viewportTop = 0,
}) {
  const availableAbove = Math.max(
    0,
    inputTop - viewportTop - VIEWPORT_MARGIN - MENU_GAP,
  );
  const availableBelow = Math.max(
    0,
    viewportTop + viewportHeight - inputBottom - VIEWPORT_MARGIN - MENU_GAP,
  );
  const placement =
    availableBelow >= OPTION_VIEWPORT_HEIGHT ||
    availableBelow >= availableAbove
      ? "down"
      : "up";
  const available = placement === "up" ? availableAbove : availableBelow;
  return {
    maxHeight: Math.floor(Math.min(OPTION_VIEWPORT_HEIGHT, available)),
    placement,
  };
}

function compact(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("zh-CN")
    .replace(/[\s·（）()_\-/]+/g, "");
}

function choiceRank(skill) {
  return skill.learnable === false ? 2 : skill.bloodlineSkill ? 1 : 0;
}

function searchText(skill) {
  const cacheKey = `${skill.id}:${skill.name}`;
  if (searchTextCache.has(cacheKey)) return searchTextCache.get(cacheKey);

  const value = compact(skill.searchText ??
    [skill.name, skill.type, skill.category].join("|"));
  searchTextCache.set(cacheKey, value);
  return value;
}

export function SkillPicker({
  ariaLabel,
  className = "",
  menuBoundaryRef,
  readable = false,
  onFocus,
  onSelect,
  placeholder = false,
  selected: sourceSelected,
  skills: sourceSkills = [],
}) {
  const { t, locale } = useLocale();
  const { serverId } = useRuntime();
  const selected = useMemo(() => sourceSelected && serverId === "global" ? localizeGlobalSkill(sourceSelected, locale) : sourceSelected, [sourceSelected, serverId, locale]);
  const skills = useMemo(() => serverId === "global" ? sourceSkills.map(skill => localizeGlobalSkill(skill, locale)) : sourceSkills, [sourceSkills, serverId, locale]);
  const optionHeight = readable ? 72 : OPTION_HEIGHT;
  const listboxId = useId();
  const inputRef = useRef(null);
  const listboxRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(selected?.name ?? "");
  const selectedRankedBanned = !placeholder && selected && query === selected.name &&
    (selected.rankedBanned || skills.some((skill) => skill.id === selected.id && skill.rankedBanned));
  const [cursor, setActiveIndex] = useState(null);
  const [menuLayout, setMenuLayout] = useState({
    maxHeight: OPTION_VIEWPORT_HEIGHT,
    placement: "down",
  });
  const [scrollTop, setScrollTop] = useState(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 选中技能变化时重置搜索框，避免残留上一次过滤词
    setQuery(selected?.name ?? "");
  }, [selected?.id, selected?.name]);

  const editingQuery = open && query !== (selected?.name ?? "");
  const clearLabel = t(editingQuery ? "清空{label}搜索" : "清空{label}", { label: ariaLabel });
  const matches = useMemo(() => {
    if (!open) return [];
    const needle = compact(query === selected?.name ? "" : query);
    const list = needle
      ? skills.filter((skill) => skill.catalogAvailable !== false && searchText(skill).includes(needle))
      : skills.filter(skill => skill.catalogAvailable !== false);
    return [...list].sort(
      (first, second) =>
        choiceRank(first) - choiceRank(second),
    );
  }, [open, query, selected?.name, skills]);
  const activeIndex = cursor ?? Math.max(0, matches.findIndex(skill => skill.id === selected?.id));

  const visibleWindow = useMemo(() => {
    const viewportItems = Math.ceil(
      Math.max(optionHeight, menuLayout.maxHeight) / optionHeight,
    );
    const start = Math.max(
      0,
      Math.floor(scrollTop / optionHeight) - OPTION_OVERSCAN,
    );
    const end = Math.min(
      matches.length,
      start + viewportItems + OPTION_OVERSCAN * 2,
    );
    return {
      end,
      items: matches.slice(start, end),
      start,
    };
  }, [matches, menuLayout.maxHeight, optionHeight, scrollTop]);

  useLayoutEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- 过滤结果变化后收回虚拟列表滚动位置 */
    setActiveIndex((index) => index === null ? null : Math.min(index, Math.max(0, matches.length - 1)));
    setScrollTop(0);
    /* eslint-enable react-hooks/set-state-in-effect */
    if (listboxRef.current) listboxRef.current.scrollTop = 0;
  }, [matches]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    let frame = null;
    const updateLayout = () => {
      const input = inputRef.current;
      if (!input) return;
      const anchor = input.parentElement.getBoundingClientRect();
      const box = anchor.height ? anchor : input.getBoundingClientRect();
      const viewport = window.visualViewport;
      const bounds = getPickerBounds(input.parentElement, menuBoundaryRef?.current);
      const { top, bottom } = bounds;
      const next = resolveSkillMenuLayout({
        inputBottom: box.bottom,
        inputTop: box.top,
        viewportTop: top,
        viewportHeight: Math.max(0, bottom - top),
      });
      const viewportWidth = viewport?.width ?? window.innerWidth;
      // Stacked mobile defenders cannot use the desktop right-aligned wide menu.
      if (bounds.clipped || viewportWidth <= 760) {
        const horizontal = fitPickerMenu(box, bounds, next.maxHeight, 320);
        next.width = horizontal.width;
        next.left = horizontal.left - anchor.left - input.parentElement.clientLeft;
      }
      // Fit complete compact rows on opening; keep short viewports scrollable.
      if (!readable && viewportWidth <= 760 && next.maxHeight >= OPTION_HEIGHT + 12) {
        next.maxHeight = Math.floor((next.maxHeight - 12) / OPTION_HEIGHT) * OPTION_HEIGHT + 12;
      }
      setMenuLayout((current) =>
        current.maxHeight === next.maxHeight &&
        current.placement === next.placement &&
        current.width === next.width && current.left === next.left
          ? current
          : next,
      );
    };
    const scheduleUpdate = (event) => {
      if (event?.type === "scroll" && event.target === listboxRef.current) {
        return;
      }
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updateLayout);
    };
    updateLayout();
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("scroll", scheduleUpdate, true);
    window.visualViewport?.addEventListener("resize", scheduleUpdate);
    window.visualViewport?.addEventListener("scroll", scheduleUpdate);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("scroll", scheduleUpdate, true);
      window.visualViewport?.removeEventListener("resize", scheduleUpdate);
      window.visualViewport?.removeEventListener("scroll", scheduleUpdate);
    };
  }, [menuBoundaryRef, open, readable]);

  useLayoutEffect(() => {
    if (!open || !listboxRef.current || !matches[activeIndex]) return;
    const top = activeIndex * optionHeight;
    const bottom = top + optionHeight;
    const viewportTop = listboxRef.current.scrollTop;
    const viewportHeight =
      listboxRef.current.clientHeight || menuLayout.maxHeight;
    const viewportBottom = viewportTop + viewportHeight;
    let nextScrollTop = viewportTop;
    if (top < viewportTop) nextScrollTop = top;
    else if (bottom > viewportBottom) {
      nextScrollTop = bottom - viewportHeight;
    }
    if (nextScrollTop !== viewportTop) {
      listboxRef.current.scrollTop = nextScrollTop;
      setScrollTop(nextScrollTop);
    }
  }, [activeIndex, matches, menuLayout.maxHeight, open, optionHeight]);

  function commit(skill) {
    // Native scrollbar interaction focuses the list. Return focus before closing it.
    if (listboxRef.current?.contains(document.activeElement)) {
      inputRef.current?.focus({ preventScroll: true });
    }
    setQuery(skill?.name ?? "");
    setOpen(false);
    onSelect(skill?.id ?? null);
  }

  function handleKeyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex(Math.max(0, Math.min(activeIndex + 1, matches.length - 1)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(Math.max(0, activeIndex - 1));
    } else if (event.key === "Enter" && open && matches[activeIndex]) {
      event.preventDefault();
      commit(matches[activeIndex]);
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        inputRef.current?.focus({ preventScroll: true });
      }
      setQuery(selected?.name ?? "");
      setOpen(false);
    }
  }

  function handleScroll(event) {
    const nextScrollTop = event.currentTarget.scrollTop;
    const viewportHeight =
      event.currentTarget.clientHeight || menuLayout.maxHeight;
    const viewportStart = Math.min(
      Math.ceil(nextScrollTop / optionHeight),
      Math.max(0, matches.length - 1),
    );
    const viewportEnd = Math.min(
      matches.length - 1,
      Math.ceil(
        (nextScrollTop + viewportHeight) / optionHeight,
      ) - 1,
    );
    setScrollTop(nextScrollTop);
    if (activeIndex < viewportStart || activeIndex > viewportEnd) setActiveIndex(viewportStart);
  }

  if (selected?.fixedSlotSource) return (
    <div className={`skill-picker ${className}`} title={selected.fixedSlotSource + " · 1号位固定"}>
      <SkillIcon className="skill-picker__selected-icon" skill={selected} size={24} />
      <input readOnly aria-label={ariaLabel} value={selected.name} />
      <small className="skill-picker__option-meta">{t("特性")}</small>
    </div>
  );
  return (
    <div
      className={`skill-picker ${readable ? "skill-picker--readable" : ""} ${className}`.trim()}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setQuery(selected?.name ?? "");
          setOpen(false);
        }
      }}
    >
      {selected && query === selected.name ? (
        <SkillIcon
          className="skill-picker__selected-icon"
          skill={selected}
          size={24}
        />
      ) : (
        <MagnifyingGlass
          aria-hidden="true"
          className="skill-picker__search-icon"
          size={14}
        />
      )}
      <input
        aria-autocomplete="list"
        aria-controls={listboxId}
        aria-activedescendant={
          open && matches[activeIndex]
            ? `${listboxId}-option-${activeIndex}`
            : undefined
        }
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-describedby={selectedRankedBanned ? `${listboxId}-ranked-ban` : undefined}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
          setOpen(true);
        }}
        onClick={(event) => {
          if (open) return;
          setActiveIndex(null);
          setOpen(true);
          event.currentTarget.select();
        }}
        onFocus={(event) => {
          if (!open) setActiveIndex(null);
          setOpen(true);
          event.currentTarget.select();
          onFocus?.();
        }}
        onKeyDown={handleKeyDown}
        placeholder={t(serverId === "global" ? "输入技能名" : "输入技能名或拼音")}
        ref={inputRef}
        role="combobox"
        value={query}
      />
      {selectedRankedBanned ? (
        <span className="skill-picker__option-meta" onClick={(event) => event.stopPropagation()}>
          <small className="is-unlearnable" id={`${listboxId}-ranked-ban`}>{t("排位禁用")}</small>
        </span>
      ) : null}
      {!placeholder && selected?.changeInfo ? (
        <EntityChangeHint
          changeInfo={selected.changeInfo}
          className="skill-picker__change-hint"
        />
      ) : null}
      {(editingQuery ? Boolean(query) : selected) ? (
        <button
          aria-label={clearLabel}
          className="skill-picker__clear"
          onMouseDown={(event) => { if (editingQuery) event.preventDefault(); }}
          onClick={() => {
            if (editingQuery) {
              setQuery("");
              setActiveIndex(0);
            } else commit(null);
            inputRef.current?.focus();
          }}
          title={clearLabel}
          type="button"
        >
          <X aria-hidden="true" size={12} weight="bold" />
        </button>
      ) : (
        <CaretDown
          aria-hidden="true"
          className="skill-picker__caret"
          size={12}
          weight="bold"
        />
      )}
      {open ? (
        <ul
          className="skill-picker__options"
          data-placement={menuLayout.placement}
          id={listboxId}
          // Let the native scrollbar focus this list; cancelling mousedown prevents dragging.
          onClick={(event) => event.stopPropagation()}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          tabIndex={-1}
          ref={listboxRef}
          role="listbox"
          style={{
            maxHeight: `${menuLayout.maxHeight}px`,
            width: menuLayout.width,
            left: menuLayout.left,
            right: menuLayout.width === undefined ? undefined : "auto",
            minWidth: menuLayout.width === undefined ? undefined : 0,
          }}
        >
          {matches.length ? (
            <>
              {visibleWindow.start > 0 ? (
                <li
                  aria-hidden="true"
                  className="skill-picker__spacer"
                  role="presentation"
                  style={{ height: visibleWindow.start * optionHeight }}
                />
              ) : null}
              {visibleWindow.items.map((skill, offset) => {
                const index = visibleWindow.start + offset;
                const isPendingPreview =
                  skill.calculationStatus === "pending-skill-data";
                const pendingS6 = isPendingPreview && skill.introducedSeason === "S6";
                return (
                  <li
                    aria-posinset={index + 1}
                    aria-selected={skill.id === selected?.id}
                    aria-setsize={matches.length}
                    data-s6-pending={pendingS6 || undefined}
                    className={index === activeIndex ? "is-active" : ""}
                    id={`${listboxId}-option-${index}`}
                    key={skill.id}
                    onClick={() => commit(skill)}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    role="option"
                  >
                    <span className="skill-picker__option-name">
                      <SkillIcon
                        className="skill-picker__option-icon"
                        label={!placeholder}
                        skill={skill}
                        size={30}
                      />
                      <strong>{skill.name}</strong>
                      {skill.introducedSeason === "S6" && <small>S6 新增</small>}
                      {!placeholder && <EntityChangeHint changeInfo={skill.changeInfo} />}
                      {!placeholder && (!pendingS6 || skill.category) && <small>
                        {isPendingPreview && !pendingS6 ? t("参数待确认") : t(CATEGORY_LABELS[skill.category] ?? skill.category)}
                      </small>}
                    </span>
                    {!placeholder && <span className="skill-picker__option-meta">
                      {pendingS6 ? (
                        <small>{pendingS6Parameters(skill, t)}</small>
                      ) : isPendingPreview && skill.basePower == null ? (
                        <small>{t("威力/能耗待确认")}</small>
                      ) : (
                        <>
                          <small>{t("威 {value}", { value: skill.basePower ?? t("动态") })}</small>
                          <small>{t("耗 {value}", { value: skill.cost ?? "—" })}</small>
                        </>
                      )}
                      <small
                        className={
                          skill.rankedBanned || skill.pendingLearnset || skill.learnable === false
                            ? "is-unlearnable"
                            : skill.bloodlineSkill ? "is-bloodline" : serverId === "cn" ? "sr-only" : "is-learnable"
                        }
                      >
                        {t(skill.rankedBanned ? "排位禁用" : skill.pendingLearnset ? "待确认" : skill.learnable === false ? "不可学习" : skill.bloodlineSkill ? "血脉技能" : "可学习")}
                      </small>
                    </span>}
                  </li>
                );
              })}
              {visibleWindow.end < matches.length ? (
                <li
                  aria-hidden="true"
                  className="skill-picker__spacer"
                  role="presentation"
                  style={{
                    height: (matches.length - visibleWindow.end) * optionHeight,
                  }}
                />
              ) : null}
            </>
          ) : (
            <li className="skill-picker__empty">{t("没有匹配技能")}</li>
          )}
        </ul>
      ) : null}
    </div>
  );
}
