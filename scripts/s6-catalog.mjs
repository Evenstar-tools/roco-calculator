import { readFileSync } from "node:fs";

const read = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const data = read("data/candidates/s6-catalog-20261226.json");
const mapping = read("public/data/lineup-code-map.json");
const source = id => ({ id, version: data.source.version, kind: data.source.kind });
const check = (ok, reason) => {
  if (!ok) throw new Error("S6 预览绑定异常：" + reason);
};

export const supplement = data.supplement;
export function mappedSkill(skills, id) {
  const skill = skills.find(row => row.id === mapping.skills[id]);
  check(skill, "缺少技能 " + id);
  return skill;
}

// 同名异号共用技能规则和检索条目，能耗按学习编号绑定，阵容码保留原编号。
const previewCosts = { 7001050: 4 }; // 小红帽 12/27，小红侍、绯纱魅影的自学降灵。7170140 仍为 2 费。
function bindSkills(snapshot) {
  for (const { id, ...detail } of supplement.skills) {
    const local = mapping.skills[id];
    check(local && !snapshot.skills.some(row => row.name === data.skills[id]), id);
    snapshot.skills.push({ id: local, name: data.skills[id], ...detail, iconUrl: "/assets/skills/" + local + ".webp",
      introducedSeason: "S6", s6CardRule: true });
  }
  for (const [id, item] of Object.entries(data.traits)) {
    if (!item.description) continue;
    snapshot.traits.push({ id: item.localId, name: item.name, description: item.description,
      iconUrl: "/assets/traits/candymo-s6-" + id + ".webp", introducedSeason: "S6" });
  }
  const skills = new Map(snapshot.skills.map(row => [row.id, row]));
  for (const [id, name] of Object.entries(data.skills)) {
    const skill = skills.get(mapping.skills[id]);
    check(skill?.name === name, id + " " + name);
    if (skill.introducedSeason === "S6") skill.provenance = { ...skill.provenance, candymo: source(Number(id)) };
  }
  return skills;
}

// 同一形态后缀可能属于多个家族，进化和首领分支只按逐项核对的前身编号连接。
function addVariant(snapshot, form, list, record) {
  const isNew = list === data.forms;
  const [baseName, variantName = ""] = form.name.replace(/）$/u, "").split("（");
  const chain = [form];
  while (chain[0].parent) {
    const parent = list.find(row => row.id === chain[0].parent);
    check(parent && !chain.includes(parent), form.name + " 前身");
    chain.unshift(parent);
  }
  const stage = form.boss ? "首领" : ["一阶", "二阶", "三阶"][chain.length - 1];
  check(stage && !snapshot.spirits.some(s => s.fullName === form.name), form.name);
  if (!form.boss) {
    let child;
    while ((child = list.find(item => item.parent === chain.at(-1).id && !item.boss))) {
      check(!chain.includes(child), form.name + " 后继");
      chain.push(child);
    }
  }
  const row = {
    id: mapping.spirits[form.id], fullName: form.name, baseName, variantName, stage,
    introducedSeason: "S6", sourceCategory: isNew ? "S6差异形态" : "图鉴补录",
    evolutionChainNames: chain.map(item => item.name),
    asset: { localUrl: "/assets/spirits/s6-" + form.id + (isNew ? ".png" : ".webp") },
    previewIdentity: { catalogId: isNew ? "s6-announcement" : "s6-supplement", key: String(form.id),
      kind: form.boss ? "boss" : "family", formalIdPending: true,
      cardEvidence: { kind: "candymo-preview", familyKey: String(chain[0].id), final: form === chain.at(-1),
        ...(form.boss ? { parentId: mapping.spirits[form.parent] } : {}), url: "https://app.candymo.com/pets/" + form.id } },
  };
  snapshot.spirits.push(row);
  snapshot.learnsets.push({ spiritId: row.id, skillIds: [], acquisitions: {} });
  if (isNew) record(row, [{ kind: "new", label: "S6 新形态", after: variantName }], true);
}

// 按游戏编号区分形态。图鉴未核过的分支保留原有血脉途径，不推定学习等级。
export function bindS6Catalog(snapshot, baseline, record, bloodlines) {
  const withLevel = new Set(bloodlines.groups.flatMap(group => group.gameIds));
  check(snapshot.meta.seasonId === "S6" && data.source.kind === "manual_preview" &&
    data.source.version === mapping.sources.s6Preview.version, "赛季或来源不一致");
  const skills = bindSkills(snapshot);
  for (const list of [data.forms, supplement.forms]) {
    for (const form of list) if (form.icon) addVariant(snapshot, form, list, record);
  }
  const byId = new Map(snapshot.spirits.map(row => [row.id, row]));
  const pools = new Map(snapshot.learnsets.map(row => [row.spiritId, row]));
  const traits = new Map(snapshot.traits.map(row => [row.id, row]));
  const seen = new Set();
  for (const form of [...data.forms, ...supplement.forms]) {
    const { id, name, stats, traitId, parent } = form;
    const spirit = byId.get(mapping.spirits[id]);
    check(id > 0 && id < 10000 && spirit?.fullName === name && !seen.has(spirit.id), id + " " + name);
    seen.add(spirit.id);
    const identity = spirit.previewIdentity;
    const base = parent && byId.get(mapping.spirits[parent]);
    if (parent) check(base && spirit.evolutionChainNames.includes(base.fullName), name + " 进化来源");
    if (identity.kind === "boss") check(identity.cardEvidence.parentId === base?.id, name + " 首领分支");
    const binding = data.traits[traitId];
    const trait = traits.get(binding.byForm?.[id] ?? binding.localId);
    check(trait && trait.name === binding.name && (!spirit.traitIds?.length || spirit.traitName === "特性待确认" || spirit.traitIds.includes(trait.id)), name + " 特性");
    check(stats.length === 6 && stats.every((n, i) => Number.isSafeInteger(n) && n > 0 &&
      (!spirit.raceStats || spirit.raceStats[data.statKeys[i]] === n)), name + " 六维");
    if (baseline.spirits[spirit.id]) baseline.spirits[spirit.id].dexNo = spirit.dexNo ?? null;
    const raceStats = Object.fromEntries(data.statKeys.map((key, i) => [key, stats[i]]));
    raceStats.total = stats.reduce((sum, n) => sum + n, 0);
    Object.assign(spirit, { dexNo: String(form.dexNo).padStart(3, "0"), types: form.types, raceStats,
      calculationStatus: null, traitName: trait.name, traitDescription: trait.description, traitIds: [trait.id],
      provenance: { ...spirit.provenance, candymo: source(id) } });
    Object.assign(identity, { gameId: id, traitGameId: traitId });
    if (binding.icon) {
      check(binding.icon === "candymo-s6-" + traitId + ".webp", name + " 特性图标");
      trait.iconUrl = "/assets/traits/" + binding.icon;
    }
    if (trait.introducedSeason === "S6") trait.provenance = { ...trait.provenance, candymo: source(traitId) };
    if (identity.kind === "boss") identity.unknowns = ["正式服复核"];
    const pool = pools.get(spirit.id);
    const previous = new Set(pool.skillIds);
    const acquisitions = {};
    const learn = (gameId, method, element) => {
      const skill = skills.get(mapping.skills[gameId]);
      check(skill && !Object.hasOwn(acquisitions, skill.id) && (!element || skill.type === element), name + " " + gameId);
      acquisitions[skill.id] = [method];
      if (Object.hasOwn(previewCosts, gameId)) {
        check(skill.name === "降灵" && skill.cost === 2, name + " 降灵能耗需复核");
        skill.costBySpiritId = { ...skill.costBySpiritId, [spirit.id]: previewCosts[gameId] };
      }
      if (baseline.spirits[spirit.id] && !previous.has(skill.id)) baseline.relations.push([spirit.id, skill.id]);
    };
    for (const [skill, level] of Object.entries(form.levels).sort((a, b) => a[1] - b[1])) {
      check(Number.isInteger(level) && level > 0, name + " 等级");
      learn(skill, "默认学习 Lv." + level);
    }
    for (const skill of form.exclusive ?? []) learn(skill, "专属技能");
    for (const skill of form.stones) learn(skill, "技能石");
    const levelLabel = withLevel.has(id) ? " Lv." + bloodlines.level : "";
    for (const [element, skill] of Object.entries(form.bloodlines)) {
      learn(skill, element + "系血脉" + levelLabel, element);
    }
    if (form.banned) spirit.rankedBannedSkillIds = form.banned.map(gameId => {
      check(acquisitions[mapping.skills[gameId]], name + " 排位禁用");
      return mapping.skills[gameId];
    });
    pool.acquisitions = acquisitions;
    pool.skillIds = Object.keys(acquisitions);
    if (pool.defaultSkillIds?.length) {
      check(pool.defaultSkillIds.every(skill => acquisitions[skill]), name + " 默认配招");
    } else delete pool.defaultSkillIds;
  }
  Object.assign(snapshot.meta.counts, { spirits: snapshot.spirits.length, skills: snapshot.skills.length, traits: snapshot.traits.length, learnsets: snapshot.learnsets.length });
}
