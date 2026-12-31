import { readFileSync } from "node:fs";
import { chooseDefaultSkillIds } from "../src/domain/skill-loadout.js";
import { bindS6Catalog, supplement, mappedSkill } from "./s6-catalog.mjs";
import { s6RankedPreset, compatibleVariantPresets } from "./s6-ranked-presets.mjs";
import { buildS5PopularConfigLibrary } from "./s5-preview-presets.mjs";
import { mergeEntityChangeInfo } from "../src/data/entity-change-history.js";
import { buildS5BwikiRuntime, buildS5BwikiSnapshot } from "./s5-bwiki-runtime.mjs";

const announcement = JSON.parse(readFileSync(new URL("../data/candidates/s6-announcement-20261222.json", import.meta.url), "utf8"));
const cards = JSON.parse(readFileSync(new URL("../data/candidates/s6-spirit-cards-20261222.json", import.meta.url), "utf8"));
const study = JSON.parse(readFileSync(new URL("../data/candidates/s6-learnsets-20261223.json", import.meta.url), "utf8"));
const bosses = JSON.parse(readFileSync(new URL("../data/candidates/s6-bosses-20261225.json", import.meta.url), "utf8"));
const verified = JSON.parse(readFileSync(new URL("../data/candidates/s6-verified-20261231.json", import.meta.url), "utf8"));
const { patch } = announcement;
const labels = { hp: "生命", physicalAttack: "物攻", magicalAttack: "魔攻", physicalDefense: "物防",
  magicalDefense: "魔防", speed: "速度", cost: "能耗", basePower: "威力", description: "技能效果" };
const gameId = row => row.provenance?.nrc?.gameId ?? row.provenance?.candymo?.id;
const unique = (rows, match, key) => {
  const selected = rows.filter(match);
  if (selected.length !== 1) throw new Error("S6 公告对象缺失或不唯一：" + key);
  return selected[0];
};
const expectValue = (actual, expected, name) => {
  if (actual !== expected) throw new Error("S6 公告与基线不一致：" + name + "，实际为 " + actual);
};

// Apply only to a fresh copy of the frozen S5 snapshot. Never patch a running S5 or Global catalog.
export function applyS6Announcement(snapshot) {
  expectValue(snapshot.meta.seasonId, "S5", "赛季");
  const { spirits, skills, traits, learnsets, currentPatchChanges: previous } = snapshot;
  const spirit = ([name, id]) => unique(spirits, row => row.fullName === name && gameId(row) === id, name);
  const skill = name => unique(skills, row => row.name === name, name);
  const pools = new Map(learnsets.map(pool => [pool.spiritId, pool]));
  // Small inverse delta for the S5 tab. Avoid shipping or fetching a second full runtime.
  const baseline = { spirits: {}, skills: {}, traits: {}, relations: [] };
  const keep = (collection, row, keys) => {
    const saved = baseline[collection][row.id] ??= {};
    for (const key of keys) if (!Object.hasOwn(saved, key)) saved[key] = structuredClone(row[key] ?? null);
  };
  for (const kind of ["spirits", "skills"]) {
    const old = new Map(previous[kind].map(entry => [entry.entityId, entry]));
    for (const row of snapshot[kind]) {
      if (old.has(row.id)) row.changeInfo = mergeEntityChangeInfo(row.changeInfo, { patch: previous.patch, ...old.get(row.id) });
    }
  }
  const record = (row, items, isNew = false) => {
    row.changeInfo = mergeEntityChangeInfo(row.changeInfo, {
      patch, entityId: row.id, entityName: row.fullName ?? row.name, items, ...(isNew ? { isNew: true } : {}),
    });
  };
  const update = (row, definition, kind) => {
    const data = kind === "spirits" ? row.raceStats : row;
    const fields = Object.keys(definition.after);
    keep(kind, row, kind === "spirits" ? ["raceStats"] : fields);
    record(row, fields.map(field => {
      const before = definition.before[field], after = definition.after[field];
      expectValue(data[field], before, definition.name + " " + field);
      data[field] = after;
      if (kind === "spirits") data.total += after - before;
      return { kind: field === "description" ? "mechanic" : "stat", field, label: labels[field], before, after };
    }));
  };
  for (const change of [...announcement.stats, ...supplement.stats]) update(spirit([change.name, change.id]), change, "spirits");
  for (const change of announcement.skills) {
    const row = skill(change.name);
    expectValue(gameId(row), change.id, change.name);
    update(row, change, "skills");
    row.s6Adjusted = true;
  }
  for (const change of announcement.traits) {
    const owner = spirit([change.name, change.id]);
    const old = unique(traits, row => row.name === change.trait && owner.traitIds.includes(row.id), change.trait);
    expectValue(old.description, change.before, change.trait);
    keep("spirits", owner, ["traitIds", "traitDescription"]);
    // Keep the S5 definition for history. Reuse its S6 variant only for independently verified forms.
    if (spirits.some(row => row !== owner && row.traitIds.includes(old.id))) {
      const id = old.id + "_s6_" + change.id;
      traits.push({ ...old, id, description: change.after, s6Adjusted: true, introducedSeason: "S6" });
      owner.traitIds = owner.traitIds.map(value => value === old.id ? id : value);
    } else {
      keep("traits", old, ["description"]);
      Object.assign(old, { description: change.after, s6Adjusted: true });
    }
    owner.traitDescription = change.after;
    record(owner, [{ kind: "trait", field: "traitDescription", label: "特性·" + change.trait,
      before: change.before, after: change.after }]);
  }
  for (const { target, reference, trait } of verified.traits) {
    const owner = spirit(target), evolved = spirit(reference);
    const old = unique(traits, row => row.name === trait && owner.traitIds.includes(row.id), trait);
    const adjusted = unique(traits, row => row.name === trait && row.s6Adjusted && evolved.traitIds.includes(row.id), trait);
    expectValue(adjusted.id, old.id + "_s6_" + reference[1], trait);
    expectValue(owner.traitDescription, old.description, trait);
    keep("spirits", owner, ["traitIds", "traitDescription"]);
    owner.traitIds = owner.traitIds.map(id => id === old.id ? adjusted.id : id);
    owner.traitDescription = adjusted.description;
  }
  for (const [name, from, to] of [
    ["圣龙的心愿", "己方精灵每使用", "己方其他精灵每使用"],
    ["得寸进尺", "其他水系环境", "野外水系环境"], ["秋收", "处于草系环境", "处于野外草系环境"],
  ]) {
    const trait = unique(traits, row => row.name === name, name);
    const before = trait.description, after = before.replace(from, to);
    keep("traits", trait, ["description"]);
    trait.description = after;
    for (const owner of spirits.filter(row => row.traitIds.includes(trait.id))) {
      keep("spirits", owner, ["traitDescription"]);
      owner.traitDescription = after;
      record(owner, [{ kind: "wording", field: "traitDescription", label: "特性·" + name, before, after, note: "说明调整" }]);
    }
  }
  for (const row of skills.filter(entry => entry.description?.includes("敌方本回合更换精灵"))) {
    const before = row.description;
    keep("skills", row, ["description"]);
    row.description = before.replaceAll("敌方本回合更换精灵", "敌方本回合先手更换精灵");
    if (row.name === "回旋踢") row.description = row.description.replace("威力翻倍", "威力+80");
    row.s6Switch = true;
    record(row, [{ kind: "wording", field: "description", label: "技能效果", before, after: row.description, note: "说明调整" }]);
  }

  // 倾轧与鲸涛复用相同的能耗变化规则，仅在 S6 快照启用。
  const crush = unique(traits, trait => trait.name === "倾轧", "倾轧");
  keep("traits", crush, ["s6Adjusted"]);
  crush.s6Adjusted = true;
  addCandidates(snapshot, baseline, record);
  for (const row of announcement.newSkills) {
    if (skills.some(item => item.name === row.name || item.id === row.id)) throw new Error("S6 新技能重复：" + row.name);
    const candidate = previewSkill(row);
    skills.push(candidate);
    record(candidate, [{ kind: "new", label: "新增技能", after: row.name }], true);
    if (row.owner) {
      const owner = unique(spirits, item => item.fullName === row.owner, row.owner);
      const pool = learnsets.find(item => item.spiritId === owner.id);
      pool.skillIds.push(row.id);
      (pool.acquisitions ??= {})[row.id] = ["专属技能"];
    }
  }
  applyCardPresets(snapshot, baseline, skill);
  for (const name of ["退化", "反弹", "甜心续航", "捧杀", "转圈圈", "示弱", "撒娇",
    "冰晶坠", "感电", "双联脉冲", "雷暴", "电磁偏转", "过载回路"]) {
    skill(name).s6CardRule = true;
  }
  function add(owner, ability, method = "公告新增，学习途径待确认") {
    const pool = pools.get(owner.id);
    if (!pool || pool.skillIds.includes(ability.id)) throw new Error("S6 学习面异常：" + owner.fullName + ability.name);
    pool.skillIds.push(ability.id);
    (pool.acquisitions ??= {})[ability.id] = [method];
    baseline.relations.push([owner.id, ability.id]);
    record(owner, [{ kind: "learnset", field: "skillIds", skillId: ability.id, label: "新增可学习技能", after: ability.name, note: method }]);
  }
  for (const { target, skillId, method } of supplement.learn) {
    add(spirit(target), mappedSkill(skills, skillId), method);
  }
  const stoneMethods = new Set(supplement.confirmedStones.map(([ownerId, id]) => ownerId + "/" + mappedSkill(skills, id).id));
  for (const entry of announcement.learn) {
    const ability = skill(entry.skill);
    expectValue(ability.id, entry.skillId, entry.skill);
    for (const target of entry.targets) {
      const stone = stoneMethods.has(target[1] + "/" + ability.id);
      add(spirit(target), ability, stone ? ["技能石", entry.method ?? entry.note].filter(Boolean).join(" · ") : entry.method ?? entry.note);
    }
  }
  for (const entry of [...announcement.blood, ...supplement.blood]) {
    const owner = spirit(entry.target);
    const pool = pools.get(owner.id);
    const from = skill(entry.from), to = skill(entry.to);
    const methods = pool.acquisitions[from.id];
    if (!methods?.length || methods.some(value => !value.includes("血脉")) || !pool.skillIds.includes(from.id) ||
        pool.skillIds.includes(to.id) || from.type !== to.type) throw new Error("S6 血脉途径异常：" + owner.fullName);
    for (const field of ["skillIds", "bloodlineSkillIds", "defaultSkillIds"]) {
      if (pool[field]) pool[field] = pool[field].map(id => id === from.id ? to.id : id);
    }
    delete pool.acquisitions[from.id];
    pool.acquisitions[to.id] = methods;
    baseline.relations.push([owner.id, to.id, from.id, methods]);
    record(owner, [{ kind: "learnset", field: "skillIds", label: from.type + "系血脉技能", skillId: to.id,
      before: from.name, after: to.name, note: methods.join("、") }]);
  }
  for (const group of announcement.bans) {
    const restricted = skill(group.skill);
    for (const target of group.targets) {
      const owner = spirit(target);
      expectValue(pools.get(owner.id).skillIds.includes(restricted.id), true, owner.fullName + group.skill);
      keep("spirits", owner, ["rankedBannedSkillIds"]);
      owner.rankedBannedSkillIds = [...new Set([...(owner.rankedBannedSkillIds ?? []), restricted.id])];
      record(owner, [{ kind: "other", field: "rankedSkillAvailability", label: "排位技能 · " + group.skill,
        before: "可携带", after: "排位禁用" }]);
      if (group.additional) add(owner, skill(group.additional));
    }
  }

  snapshot.currentPatchChanges = { patch, spirits: [], skills: [] };
  snapshot.seasonAnnouncement = patch;
  Object.assign(snapshot.meta, { seasonId: "S6", catalogVersion: patch.id, seasonAnnouncementCandidate: patch,
    balancePatch: patch, counts: { ...snapshot.meta.counts, spirits: spirits.length, skills: skills.length, traits: traits.length, learnsets: learnsets.length } });
  // Fresh selections have their own defaults, independent of importing the popular library.
  for (const owner of spirits) {
    if (!owner.rankedBannedSkillIds?.length) continue;
    const original = { spiritId: owner.id, skills: chooseDefaultSkillIds(snapshot, owner.id) };
    const revised = s6RankedPreset(snapshot, original);
    if (revised === original) continue;
    keep("spirits", owner, ["previewDefaults"]);
    owner.previewDefaults = { ...owner.previewDefaults, skillIds: revised.skills };
    if (revised.natureId) owner.previewDefaults.natureId = revised.natureId;
  }
  const bindStones = ({ name, gameId: id, stones }) => {
    const owner = spirit([name, id]), pool = pools.get(owner.id);
    for (const title of stones) {
      const ability = skill(title);
      if (!pool.skillIds.includes(ability.id)) {
        pool.skillIds.push(ability.id);
        baseline.relations.push([owner.id, ability.id]);
      }
      const methods = (pool.acquisitions?.[ability.id] ?? []).filter(value => value !== "公告新增，学习途径待确认");
      (pool.acquisitions ??= {})[ability.id] = [...new Set([...methods, "技能石"])];
    }
  };
  study.existing.forEach(bindStones);
  bindS6Catalog(snapshot, baseline, record, verified.bloodlines);
  // 图鉴补录独立于 12 月公告，避免给已有历史追加无依据的公告记录。
  for (const { skill: name, skillId, targets } of verified.stones) {
    const ability = mappedSkill(skills, skillId);
    expectValue(ability.name, name, name);
    for (const [owner, id] of targets) bindStones({ name: owner, gameId: id, stones: [name] });
  }
  // 试算配招与已核实的首领学习面分开。虫群仅由首领特性替换。
  for (const form of bosses.forms) {
    const boss = unique(spirits, row => row.fullName === form.name, form.name);
    const parent = unique(spirits, row => row.fullName === form.from, form.from);
    const ids = chooseDefaultSkillIds(snapshot, parent.id);
    const forcedSkillId = boss.traitName === "网布窥天" ? skill("虫群").id : null;
    if (forcedSkillId) ids[0] = forcedSkillId;
    if (boss.traitName === "鲸涛") ids[0] = skill("天洪").id;
    boss.previewDefaults = { ...parent.previewDefaults, authority: "boss-trial", skillIds: ids, forcedSkillId };
  }
  snapshot.s6Baseline = baseline;
  return snapshot;
}

function previewSkill(row) {
  const { name, type, category, cost = null, basePower = null } = row;
  for (const value of [cost, basePower]) {
    if (value !== null && (!Number.isSafeInteger(value) || value < 0)) throw new Error("S6 技能参数异常：" + name);
  }
  const needsPower = ["physical", "magical", "dual"].includes(category);
  const pending = !type || !category || cost === null || (needsPower && basePower === null);
  return { ...row, cost, basePower, introducedSeason: "S6",
    ...(pending ? { calculationStatus: "pending-skill-data" } : {}) };
}

export function buildCardSkill({ key, name, type, category, description, cost, basePower }) {
  const id = "skill_preview_s6_" + key;
  return previewSkill({ id, name, type, category, description, cost, basePower, iconUrl: "/assets/skills/" + id + ".png" });
}

function addCandidates(snapshot, baseline, record) {
  const { spirits, traits, learnsets, skills } = snapshot;
  const forms = new Map();
  for (const family of cards.families) {
    if (!cards.sources[family.source]) throw new Error("S6 图鉴缺少来源：" + family.source);
    for (const form of family.forms) {
      if (forms.has(form.name)) throw new Error("S6 图鉴形态重复：" + form.name);
      forms.set(form.name, { family, form });
    }
  }
  const presets = new Map();
  for (const preset of cards.presets) {
    if (!forms.has(preset.name) || presets.has(preset.name)) throw new Error("S6 图鉴预设未匹配或重复：" + preset.name);
    presets.set(preset.name, preset);
  }
  const candidates = new Map(announcement.spiritCandidates.map(entry => [entry.name, entry]));
  for (const [name, { family, form }] of forms) {
    const previous = candidates.get(name);
    if (previous) expectValue(form.key, previous.key, name);
    candidates.set(name, { ...previous, ...form, types: form.types ?? family.types, group: family.group });
  }
  const bossForms = new Map();
  const traitIcons = new Map();
  for (const form of bosses.forms) {
    const shared = form.sameBossAs ? unique(bosses.forms, row => row.name === form.sameBossAs, form.sameBossAs) : form;
    const candidate = candidates.get(shared.name);
    expectValue(candidate?.key, shared.key, shared.name);
    // 先建普通形态，再按完整名称关联对应的首领。
    candidates.delete(form.name);
    candidates.set(form.name, { ...candidate, name: form.name, key: form.key, stage: "首领" });
    bossForms.set(form.name, { ...shared, ...form, assetKey: shared.key });
    traitIcons.set(form.from, shared.icon);
    traitIcons.set(form.name, shared.icon);
  }
  const keys = new Set();
  for (const { key, name } of candidates.values()) {
    if (!key || keys.has(key)) throw new Error("S6 图鉴形态标识缺失或重复：" + name);
    keys.add(key);
  }
  for (const { name, group, types, key, stage } of candidates.values()) {
    let row = spirits.find(entry => entry.fullName === name);
    const family = forms.get(name)?.family;
    const leader = bossForms.get(name);
    // 共用初阶但有多个二阶时，保留完整家族，退阶只经过图鉴上同一条支线。
    const parent = forms.get(name)?.form.evolvesFrom;
    if (parent && !family.forms.some(form => form.name === parent && form.stage === "二阶")) {
      throw new Error("未匹配图鉴二阶形态：" + parent);
    }
    const chain = family?.forms.filter(form => !parent ||
      form.stage === "一阶" || form.name === parent || form.name === name).map(form => form.name);
    const boss = stage === "首领" || (stage == null && group.includes("首领"));
    if (!row) {
      const id = "spirit_preview_s6_" + key;
      row = { id, fullName: name, baseName: name.split("（")[0], variantName: name.match(/（(.+)）/u)?.[1] ?? null,
        dexNo: null, types: types ?? [], stage: stage ?? (boss ? "首领" : chain ? ["一阶", "二阶", "三阶"][chain.indexOf(name)] : null),
        raceStats: null, calculationStatus: "pending-race-stats", traitIds: [], traitName: "特性待确认",
        traitDescription: "特性待确认", asset: { localUrl: "/assets/spirits/s5-preview-silhouette.svg" },
        previewIdentity: { catalogId: "s6-announcement", formalIdPending: true, key, kind: boss ? "boss" : "family" },
        introducedSeason: "S6" };
      spirits.push(row);
      learnsets.push({ spiritId: id, skillIds: [], acquisitions: {} });
    } else {
      expectValue(row.calculationStatus, "pending-race-stats", name);
      baseline.spirits[row.id] = { sourceCategory: row.sourceCategory, evolutionChainNames: row.evolutionChainNames ?? null, traitIds: row.traitIds,
        traitDescription: row.traitDescription, traitName: row.traitName, previewIdentity: row.previewIdentity,
        ...(family || leader ? { types: row.types, asset: row.asset, raceStats: null, calculationStatus: row.calculationStatus, previewDefaults: null } : {}) };
      row.previewIdentity = family || leader ? { catalogId: "s6-announcement", formalIdPending: true, key, kind: boss ? "boss" : "family" }
        : { ...row.previewIdentity, catalogId: "s6-announcement" };
    }
    if (family) {
      row.asset = { localUrl: "/assets/spirits/s6-" + key + ".png" };
      row.previewIdentity.cardEvidence = {
        kind: "official-image", url: cards.sources[family.source], familyKey: family.forms[0].key,
      };
    }
    row.sourceCategory = "S6" + group;
    if (chain) row.evolutionChainNames = chain;
    if (leader) {
      const base = unique(spirits, spirit => spirit.fullName === leader.from, leader.from);
      if (leader.stats.length !== 6 || leader.stats.some(value => !Number.isSafeInteger(value) || value < 1)) {
        throw new Error("首领种族值不完整：" + name);
      }
      row.raceStats = Object.fromEntries(bosses.statOrder.map((stat, index) => [stat, leader.stats[index]]));
      if (leader.neutralPanel60) {
        row.previewIdentity.neutralPanel60 = Object.fromEntries(Object.entries(leader.neutralPanel60)
          .map(([stat, value]) => [stat, { race: row.raceStats[stat], value }]));
      }
      row.raceStats.total = leader.stats.reduce((sum, value) => sum + value, 0);
      row.calculationStatus = null;
      row.types = [...base.types];
      row.evolutionChainNames = [...new Set([...(base.evolutionChainNames ?? []), base.fullName, name])];
      row.asset = { localUrl: "/assets/spirits/s6-" + leader.assetKey + ".png" };
      row.previewIdentity.cardEvidence = { kind: "boss-video", parentId: base.id,
        familyKey: base.previewIdentity?.cardEvidence?.familyKey ?? base.id,
        url: bosses.comparison + "?t=" + leader.statsAt, traitUrl: bosses.official + "?t=" + leader.officialAt };
      row.previewIdentity.unknowns = ["正式编号", "技能学习面"];
    }
    const preset = presets.get(name) ?? leader;
    if (preset) {
      const { trait: title, description } = preset;
      const id = "trait_preview_s6_" + key;
      const icon = traitIcons.get(name);
      traits.push({ id, name: title, description, introducedSeason: "S6",
        ...(icon ? { iconUrl: "/assets/traits/" + icon } : {}) });
      Object.assign(row, { traitName: title, traitDescription: description, traitIds: [id] });
    }
    record(row, [{ kind: "new", label: leader ? "S6 首领化" : family ? "S6 官方图鉴" : "S6 公告", after: group }], true);
  }
  for (const card of cards.skills) {
    const row = buildCardSkill(card);
    const { id, name } = row;
    if (skills.some(item => item.name === name || item.id === id)) throw new Error("S6 图鉴技能重复：" + name);
    skills.push(row);
    record(row, [{ kind: "new", label: "图鉴新增技能", after: name }], true);
  }
}

function applyCardPresets(snapshot, baseline, skill) {
  const keys = ["hp", "physicalAttack", "magicalAttack", "physicalDefense", "magicalDefense", "speed"];
  for (const { name, raceStats, natureId, maxIvs, skills } of cards.presets) {
    const owner = unique(snapshot.spirits, row => row.fullName === name, name);
    const values = keys.map(key => raceStats[key]);
    const ids = skills.map(item => {
      const row = skill(item);
      row.s6CardRule = true;
      return row.id;
    });
    if (ids.length !== 4 || new Set(ids).size !== 4 || values.some(n => !Number.isInteger(n) || n <= 0) ||
        maxIvs.length !== 3 || new Set(maxIvs).size !== 3 || !maxIvs.every(key => keys.includes(key))) throw new Error("S6 图鉴预设异常：" + name);
    owner.raceStats = { ...raceStats, total: values.reduce((sum, n) => sum + n, 0) };
    // An explicit null also clears an S5 placeholder when the query catalog merges seasons.
    owner.calculationStatus = null;
    owner.previewDefaults = { natureId, displayIvs: Object.fromEntries(keys.map(key => [key, maxIvs.includes(key) ? 60 : 0])) };
    const pool = unique(snapshot.learnsets, entry => entry.spiritId === owner.id, name);
    pool.defaultSkillIds = ids;
    pool.skillIds = [...new Set([...pool.skillIds, ...ids])];
    for (const id of ids) {
      (pool.acquisitions ??= {})[id] ??= ["官方图鉴配招"];
      if (!owner.introducedSeason) baseline.relations.push([owner.id, id]);
    }
  }
}

// The pinned revision owns the data. Choosing the formal route must never promote
// a candidate's evidence or change a provisional ID into a verified identity.
export async function buildS6Snapshot({ root } = {}) {
  return applyS6Announcement(await buildS5BwikiSnapshot({ root }));
}

export async function buildS6Runtime({ root } = {}) {
  const snapshot = await buildS6Snapshot({ root });
  const runtime = await buildS5BwikiRuntime({ root, snapshot });
  // Use the reviewed library after ranked skill replacements, without writing it
  // into the player's saved setups or changing the learnset / comparison data.
  const pvpPresets = Object.fromEntries(buildS5PopularConfigLibrary(snapshot).entries
    .map(({ spiritId, displayIvs, natureId, skills }) => [spiritId, { displayIvs, natureId, skills }]));
  const pvpVariants = compatibleVariantPresets(runtime, pvpPresets);
  return { ...runtime, s6Baseline: snapshot.s6Baseline, pvpPresets, pvpVariants };
}

export { buildS6Snapshot as buildS6PreviewSnapshot, buildS6Runtime as buildS6PreviewRuntime };
