export const SKILL_CATEGORY_LABELS = Object.freeze({
  defense: "防御",
  magical: "魔法",
  physical: "物理",
  status: "状态",
});

const CATEGORY_ORDER = Object.freeze([
  "physical",
  "magical",
  "status",
  "defense",
]);
const KNOWN_CATEGORIES = new Set(CATEGORY_ORDER);

export function normalizeSkillQuery(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("zh-CN")
    .replace(/[\s·（）()_\-/|]+/gu, "");
}

// 待确认的可能只是耗能。怨灵有固定威力，占星术可按当次实战值结算。
export const requiresSkillPower = skill =>
  skill?.calculationStatus === "pending-skill-data" && !Number.isFinite(skill.basePower);
export const isRandomPower = skill => skill?.s6CardRule && skill.name === "占星术" && skill.basePower == null;

export function unresolvedPowerLabel(skill) {
  if (!requiresSkillPower(skill) || Number.isFinite(skill.manualPanelPower)) return "";
  return isRandomPower(skill) ? "威力随机" : "参数待确认";
}

function skillSearchText(skill) {
  const power = Number(skill?.basePower);
  const cost = skill?.cost;
  const type = skill?.type ?? "";
  return [
    skill?.searchText,
    skill?.name,
    type,
    type ? `${type}系` : "",
    SKILL_CATEGORY_LABELS[skill?.category] ?? skill?.category,
    unresolvedPowerLabel(skill) || (Number.isFinite(power) && power > 0 ? `威力${power}` : "辅助"),
    Number.isFinite(cost) ? `能量${cost}` : "",
  ]
    .filter(Boolean)
    .map(normalizeSkillQuery)
    .join("|");
}

export function buildSkillCategoryOptions(choices = [], matches) {
  const browsable = choices.filter(skill => skill?.pickerVisibility !== "search-only");
  const rows = matches ?? browsable;
  const options = [{ count: rows.length, key: "all", label: "全部" }];
  for (const key of [...CATEGORY_ORDER, "other"]) {
    const includes = skill => inSkillCategory(skill, key);
    const count = rows.filter(includes).length;
    // Keep a normal tab at zero, but only add search-only tabs for a hit.
    if (count || (matches && browsable.some(includes))) {
      options.push({ count, key, label: SKILL_CATEGORY_LABELS[key] ?? "其他" });
    }
  }
  return options;
}

export function inSkillCategory(skill, category) {
  return category === "all" || skill?.category === category ||
    (category === "other" && !KNOWN_CATEGORIES.has(skill?.category));
}

export function filterSkillChoices(
  choices = [],
  { category = "all", query = "" } = {},
) {
  const needle = normalizeSkillQuery(query);
  return choices.filter((skill) => {
    if (skill?.pickerVisibility === "search-only" && !needle) {
      return false;
    }
    return inSkillCategory(skill, category) &&
      (!needle || skillSearchText(skill).includes(needle));
  });
}
