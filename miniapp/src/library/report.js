// 沿用国服 Web 承伤导出的字段、冻结判定和完整筛选顺序。
import { MINIAPP_VERSION as appVersion } from "../version.js";
import { resolveS5PreviewBattleLevel } from "../shared/domain/battle-level.js";
import { buildDamageComparisonInput, DAMAGE_COMPARISON_FILTERS, describeDamageComparisonTemplate, getDamageComparisonSelection, getDamageComparisonTargetStatuses } from "../shared/domain/skill-damage-ranking.js";
import { getTraitView } from "../shared/domain/calculator-view-model.js";
import { getNature, STAT_LABELS } from "../shared/domain/natures.js";
import { linkStarfallTraitControls } from "../shared/domain/trait-runtime.js";
import { projectTriggerContext } from "../shared/domain/trigger-controls.js";
import { getSkillEffectInputs } from "../shared/domain/skill-effects.js";
import { currentWeather } from "../shared/state/weather.js";
import { WEATHER_LABELS } from "../view-models/condition-summary.js";

const headers = ["排名", "精灵／形态", "属性", "满血 HP", "伤害 HP", "承伤比例", "剩余 HP", "结论", "耐久配点", "克制倍率", "冻结斩杀线"];
const cleanText = (value) => String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, "");
const markdown = (value) => cleanText(value).replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/([\\`*_[\]{}|])/gu, "\\$1").replace(/\r?\n/gu, "<br>");

// 只读取本次已完成的榜单，导出完整筛选结果，不受界面分批显示数量限制。
export function buildDamageComparisonReport(snapshot, source, model, date = new Date()) {
  if (!model.ranking || model.loading || model.error || model.ranking?.issue || !model.rows.length) throw new Error("当前没有可导出的结论");
  const direction = source.direction ?? "forward";
  const input = buildDamageComparisonInput({ snapshot, ...source, spirit: model.rows[0].spirit,
    selectedSkillIndex: model.selectedSkillIndex, templateId: model.templateId, inheritTargetStatuses: model.inheritTargetStatuses });
  const selection = model.selection;
  const side = input.sides[selection.sourceSide];
  const entry = getDamageComparisonSelection(snapshot, input, direction, model.selectedSkillIndex).selected.entry;
  const details = typeof entry === "object" ? entry : {};
  const context = { ...input.directions[direction].context, ...details.context,
    ...input.directions[direction].overrides?.context, ...details.overrides?.context };
  const trait = getTraitView(snapshot, selection.spirit, "attacker", selection.options.map((option) => option.skill));
  const controls = [...new Map([...(trait?.inputs ?? []), ...getSkillEffectInputs(selection.selected.skill)].map((control) => [control.id, control])).values()];
  // 这些技能条件由结算时的印记确定，面板默认值不代表本场的实际输入。
  const statuses = getDamageComparisonTargetStatuses(input, direction);
  const linked = linkStarfallTraitControls(context, controls, statuses.starfall);
  const charge = input.marks[selection.sourceSide]?.positive;
  for (const control of controls) {
    if (control.contextKey === "enemyStarfallMarks") linked[control.id] = statuses.starfall;
    if (control.contextKey === "burstSourceChargeMark") linked[control.id] = charge?.id === "charge" && charge.stacks > 0;
  }
  const projected = projectTriggerContext(linked, controls);
  const conditions = [...new Set(controls.filter((control) => control.source !== "defenderTrait").map((control) => {
    const value = projected[control.contextKey ?? control.key];
    if (value === undefined) return null;
    const label = control.options?.find((option) => option.value === value)?.label;
    return `${control.label} ${label ?? (typeof value === "boolean" ? value ? "开启" : "关闭" : value)}`;
  }).filter(Boolean))];
  const allocation = Object.entries(STAT_LABELS).map(([key, label]) => `${label}${side.displayIvs[key] ?? 0}`).join("／");
  const filter = Array.isArray(model.filter) ? model.filter[1] === null ? `≥${model.filter[0]}%` : `${model.filter[0]}%–${model.filter[1]}%` : DAMAGE_COMPARISON_FILTERS.find(([key]) => key === model.filter)?.[1] ?? "全部";
  const title = `${selection.spirit.fullName} · ${selection.selected.skill.name} · 承伤结论`;
  const scopeDescription = model.scopeDescription.replace(/ · 冻结 /u, " · 已有冻结 ");
  const resultRange = (key) => {
    const values = model.rows.map((row) => row.result?.[key]).filter(Number.isFinite);
    if (!values.length) return "未知";
    const min = Math.min(...values), max = Math.max(...values);
    return min === max ? String(min) : `${min}～${max}（因目标而异）`;
  };
  const meta = snapshot.meta ?? {};
  const catalog = meta.catalogVersion
    ? [meta.seasonId, "图鉴", meta.catalogVersion].filter(Boolean).join(" ")
    : "数据 " + (meta.dataVersion ?? meta.id ?? meta.version ?? source.state.versions?.data ?? "未知");
  const rules = meta.rulesVersion ?? meta.ruleVersion ?? source.state.versions?.rules ?? "未知";
  const metadata = [
    ["攻击方", `${selection.spirit.fullName} · ${resolveS5PreviewBattleLevel(snapshot, source.state, selection.sourceSide)}级 · ${getNature(side.nature).name} · ${allocation}`],
    ["技能", `${selection.selected.skill.name} · ${selection.selected.skill.type} · ${{ physical: "物理", magical: "魔法", dual: "双攻", status: "状态", defense: "防御" }[selection.selected.skill.category] ?? "未知"} · 静态威力 ${resultRange("staticPower")} · 连击 ${resultRange("hitCount")}`],
    ["特性／条件", `${trait?.name ?? "无"}${conditions.length ? ` · ${conditions.join(" · ")}` : ""}`],
    ["增益来源", model.gainSummary || "无额外增益"],
    ["耐久模板", describeDamageComparisonTemplate(model.template)],
    ["计算口径", `${scopeDescription}${model.inheritTargetStatuses ? "" : " · 未沿用星陨／已有冻结（按0层）"} · 承伤比例＝伤害／最大生命＋冻结斩杀线 · 冻结斩杀线按已有层数与本次新增逐只计算 · 冻结不额外扣血`],
    ["天气", WEATHER_LABELS[currentWeather(context)]],
    ["筛选", `${filter} · ${model.scope === "all" ? "全部完整种族值形态" : "最终形态＋首领"} · ${model.descending ? "承伤从高到低" : "承伤从低到高"}${model.query ? ` · 搜索：${model.query}` : ""}`],
    ["结果", `${model.rows.length} 个形态（当前筛选完整名单） · 未纳入 ${model.ranking.excluded?.length ?? 0} 个`],
    ["版本／时间", `洛克计算器小程序 ${appVersion} · ${catalog} · 基础规则 ${rules} · ${date.toLocaleString("zh-CN", { hour12: false })}`],
    ["说明", "本表为本次计算结论，不随修改自动重算。实战特性、配点不同，请代入计算器复算。"],
  ];
  const rows = model.rows.map((row) => [row.rank, row.spirit.fullName, row.spirit.types?.join("／") ?? "", row.panelStats.hp,
    row.damage, row.percent / 100, row.remainingHp, row.freezeLethal ? "冻结击倒" : row.lethal ? "可击倒" : "未击倒", describeDamageComparisonTemplate(row.template), row.result?.typeMultiplier ?? "—", (row.freezePercent ?? 0) / 100]);
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  const filename = cleanText(`${selection.spirit.fullName}-${selection.selected.skill.name}-星陨${statuses.starfall}-已有冻结${statuses.freeze}-${model.template.label}-${filter}-${stamp}`).replace(/[<>:"/\\|?*]/gu, "_");
  return { title, metadata, headers, rows, filename };
}

export function damageComparisonMarkdown(report) {
  return `# ${markdown(report.title)}\n\n${report.metadata.map(([key, value]) => `- ${markdown(key)}  ${markdown(value)}`).join("\n")}\n\n| ${report.headers.map(markdown).join(" | ")} |\n| ${report.headers.map(() => "---").join(" | ")} |\n${report.rows.map((row) => `| ${row.map((value, index) => markdown(index === 5 || index === 10 ? `${(value * 100).toFixed(1)}%` : value)).join(" | ")} |`).join("\n")}\n`;
}
