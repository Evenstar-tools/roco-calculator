// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { buildS6PreviewRuntime, buildCardSkill } from "../../scripts/s6-announcement.mjs";
import { decodeLineupCode, exportLineupCode, importLineupCode } from "../../src/state/lineup-code.js";
import { buildS5PopularConfigLibrary } from "../../scripts/s5-preview-presets.mjs";
import { packS5RuntimeRelations, restoreS5RuntimeRelations } from "../../src/data/s5-runtime-relations.js";
import { createSpeedSpecialTargets, createSpeedTargets } from "../../src/features/team-ability/domain/speed-targets.js";
import { createDurabilityRanking } from "../../src/features/team-ability/domain/durability-ranking.js";
import { createSpiritSearchIndex } from "../../src/data/search-index.js";
import { withCalculatorExtras } from "../../src/data/snapshot-extras.js";
import { getDefenseSkillReductionPercent, getSkillStatusEffect, resolveSkillStatusActivation } from "../../src/domain/skill-status-effects.js";
import { applyBattleActivation } from "../../src/state/battle-activation.js";
import { carriedSkillTotalCost } from "../../src/domain/skill-result/loadout.js";
import { getSkillEffectInputs, getSkillEffectRule } from "../../src/domain/skill-effects.js";
import { getTraitEffectInputs, getTraitEffectRule } from "../../src/domain/trait-effects.js";
import { tigerAttack } from "../../src/domain/s6-tiger.js";
import { calculateAllPanelStats } from "../../src/domain/stat.js";
import { resolveSkillPower } from "../../src/domain/skill-rules.js";
import { chooseDefaultSkillIds, getRankedSkillIds, getSkillChoices } from "../../src/domain/skill-loadout.js";
import { buildCalculatorViewModel, getTraitView } from "../../src/domain/calculator-view-model.js";
import { selectSpirit } from "../../src/state/calculator-session.js";
import { createTeamMember } from "../../src/state/team-presets.js";
import { createInitialState } from "../../src/state/defaults.js";
import { resolveSpiritFormRole } from "../../src/features/team-ability/domain/spirit-form-role.js";
import { canRecommendSpirit } from "../../src/domain/spirit-discovery.js";
import { previewFinalForms } from "../../src/features/skill-query/query-model.js";
import { unpackCatalog, skillLearners, skillCostLabel } from "../../src/features/skill-query/catalog.js";
import { withS5AnnouncementCatalog } from "../../src/features/skill-query/s5-announcement-catalog.js";

const read = file => JSON.parse(readFileSync(file, "utf8"));
const catalogData = read("data/candidates/s6-catalog-20261226.json");
const mapping = read("public/data/lineup-code-map.json");
const variants = catalogData.forms.filter(row => row.icon && !catalogData.forms.some(other => other.parent === row.id));
const cards = read("data/candidates/s6-spirit-cards-20261222.json");
const changes = read("data/candidates/s6-announcement-20261222.json");
let runtime, previous, current;
const owner = (name, data = runtime) => data.spirits.find(row => row.fullName === name);
const skill = (name, data = runtime) => data.skills.find(row => row.name === name);
const pool = (name, data) => data.learnsets.find(row => row.spiritId === owner(name, data).id);
beforeAll(async () => {
  const wire = JSON.stringify(packS5RuntimeRelations(await buildS6PreviewRuntime()));
  runtime = restoreS5RuntimeRelations(JSON.parse(wire));
  const catalog = withS5AnnouncementCatalog(unpackCatalog(read("public/data/skill-query/catalog.json")), runtime);
  [previous, current] = catalog.seasons.slice(-2);
}, 20000);

it("publishes only confirmed S6 stats and preserves S5 across the wire", () => {
  expect([previous.id, current.id]).toEqual(["S5", "S6"]);
  expect(changes.stats).toHaveLength(26);
  let fields = 0;
  for (const { name, before, after } of changes.stats) {
    fields += Object.keys(after).length;
    expect(owner(name, previous).raceStats).toMatchObject(before);
    const { raceStats, changeInfo } = owner(name, current);
    expect(raceStats).toMatchObject(after);
    expect(changeInfo.patch.seasonId).toBe("S6");
    expect(raceStats.total).toBe(["hp", "physicalAttack", "magicalAttack", "physicalDefense", "magicalDefense", "speed"]
      .reduce((sum, key) => sum + raceStats[key], 0));
  }
  expect(fields).toBe(93);
  for (const { name } of changes.spiritCandidates) {
    const row = owner(name);
    expect(canRecommendSpirit(row), name).toBe(true);
    expect(row.raceStats.total).toBeGreaterThan(0);
  }
  for (const { name, after, before } of changes.skills) {
    expect(skill(name, previous)).toMatchObject(before);
    expect(skill(name, current)).toMatchObject(after);
  }
  for (const { name, after, before } of changes.traits) {
    expect(owner(name, previous).traitDescription).toBe(before);
    expect(owner(name, current).traitDescription).toBe(after);
  }
  expect(owner("立方人").changeInfo.currentSpiritUpdate).toBe(true);
  expect(owner("圣火迪莫").changeInfo.currentSpiritUpdate).toBe(true);
  expect(pool("圣火迪莫", current).acquisitions[skill("毒沼").id]).toEqual(["技能石"]);
  expect(owner("小灵菇").changeInfo.currentSpiritUpdate).toBeUndefined();
  expect(owner("小灵菇").changeInfo.patch.seasonId).toBe("S4");
  for (const [low, high, before, after] of [
    ["呼呼猪", "獠牙猪", "10%", "15%"], ["玳龟", "玳塔", "3层星陨", "2层星陨"],
  ]) {
    expect(owner(low, previous).traitDescription).toContain(before);
    expect(owner(low).traitDescription).toContain(after);
    expect(owner(low).traitIds).toEqual(owner(high).traitIds);
    expect(owner(low).traitIds).not.toEqual(owner(low, previous).traitIds);
  }
});

it("S6 图鉴补入的技能石只在对应形态正反查询可见，S5 保持原样", () => {
  for (const [name, ids] of [
    ["跳水", [3315, 3316, 3317, 3597, 3598, 3599, 3620]],
    ["灯笼果", [3093, 3094, 3095, 3816, 3817]], ["筑梦", [3877, 3878]],
  ]) {
    const key = skill(name).id;
    const found = new Set(skillLearners(current, key).map(item => item.id));
    for (const id of ids) {
      const spiritId = mapping.spirits[id];
      expect(found.has(spiritId), name + id).toBe(true);
      expect(current.learnsets.find(row => row.spiritId === spiritId).acquisitions[key]).toEqual(["技能石"]);
      expect(previous.learnsets.find(row => row.spiritId === spiritId).skillIds).not.toContain(key);
    }
  }
});

it("首领逐形态绑定六维，按各自的学习表正反查，排除特性替换，也不覆盖 S5", () => {
  const forms = read("data/candidates/s6-bosses-20261225.json").forms;
  expect(forms.map(({ name }) => owner(name).raceStats.total)).toEqual([692, 577, 647, 601, 706, 714]);
  for (const { name, from, stats } of forms) {
    const row = owner(name);
    expect(row.evolutionChainIds).toContain(owner(from).id);
    expect(row.previewIdentity.cardEvidence.parentId).toBe(owner(from).id);
    expect(row.types).toEqual(owner(from).types);
    expect(["hp", "physicalAttack", "magicalAttack", "physicalDefense", "magicalDefense", "speed"]
      .map(key => owner(name, current).raceStats[key])).toEqual(stats);
    expect(canRecommendSpirit(row)).toBe(true);
    expect(resolveSpiritFormRole(row).formRole).toBe("boss");
    expect(owner(name, previous)?.raceStats ?? null).toBeNull();
    expect(pool(name, current).bloodlineSkillIds).toHaveLength(18);
    const ids = chooseDefaultSkillIds(runtime, row.id);
    expect(ids.filter(Boolean)).toHaveLength(4);
    expect(skillLearners(current, ids[0]).some(s => s.id === row.id)).toBe(row.traitName !== "网布窥天");
    expect(owner(name, current).familyId).toBe(owner(from, current).familyId);
  }
});

it("首领仅在视频对应的60级零个体中性面板校正五项", () => {
  for (const [name, stat, value] of [
    ["失光迷鹭", "magicalDefense", 197], ["领海至尊", "physicalDefense", 197],
    ["伊莎贝拉", "speed", 197], ["伊莎贝拉（毒花的样子）", "speed", 197],
    ["伊莎贝拉（毒花的样子）", "magicalAttack", 219],
  ]) {
    const spirit = owner(name);
    const config = { raceStats: spirit.raceStats, displayIvs: { [stat]: 0 } };
    const panel = (extra) => calculateAllPanelStats({ ...config, ...extra })[stat];
    expect(panel({ spirit }), name).toBe(value);
    expect(panel({}), name).toBe(value + 1);
    for (const extra of [{ level: 59 }, { displayIvs: { [stat]: 60 } },
      { natureMultipliers: { [stat]: 1.1 } }, { raceStats: { ...spirit.raceStats, [stat]: 100 } }]) {
      expect(panel({ spirit, ...extra }), name).toBe(panel(extra));
    }
  }
});

it("逐形态核对六维、特性和学习途径，两个同名技能按学习者往返阵容码", () => {
  const forms = [...catalogData.forms, ...catalogData.supplement.forms];
  expect(new Set(forms.map(form => form.id)).size).toBe(118);
  const level15 = new Set([3338, 3339, 3340, 3731, 3732, 3825, 3826, 3834, 3835, 3843, 3844, 3852,
    3853, 3861, 3862, 3863, 3864, 3865, 3866, 3867, 5069, 5070, 5077]);
  expect(forms.filter(form => level15.has(form.id)).reduce(
    (count, form) => count + Object.keys(form.bloodlines).length, 0)).toBe(414);
  expect(skill("降灵").cost).toBe(2);
  expect(skillCostLabel(skill("降灵", current))).toBe("2 / 4");
  expect(skillCostLabel(skill("降灵", previous))).toBe(2);
  for (const form of forms) {
    const row = owner(form.name);
    expect(row.id).toBe(mapping.spirits[form.id]);
    expect(row.previewIdentity.gameId).toBe(form.id);
    expect(row.traitName).toBe(catalogData.traits[form.traitId].name);
    const icon = catalogData.traits[form.traitId].icon;
    if (icon) {
      const trait = current.traits.find(item => item.id === row.traitIds[0]);
      expect(trait.iconUrl, row.fullName).toBe("/assets/traits/" + icon);
      expect(readFileSync("public" + trait.iconUrl).toString("ascii", 8, 12)).toBe("WEBP");
    }
    expect(catalogData.statKeys.map(k => row.raceStats[k])).toEqual(form.stats);
    const methods = [
      ...Object.entries(form.levels).map(([id, level]) => [Number(id), "默认学习 Lv." + level]),
      ...(form.exclusive ?? []).map(id => [id, "专属技能"]),
      ...form.stones.map(id => [id, "技能石"]),
      ...Object.entries(form.bloodlines).map(([type, id]) => [id, type + (level15.has(form.id) ? "系血脉 Lv.15" : "系血脉")]),
    ];
    const learned = pool(form.name, current);
    expect(learned.skillIds, form.name).toHaveLength(methods.length);
    expect(learned.acquisitions, form.name).toEqual(Object.fromEntries(methods.map(([id, label]) => [mapping.skills[id], [label]])));
    const aliases = new Set([7001050, 7001060, 7170140, 7030300]);
    const ids = methods.map(([id]) => id).sort((a, b) => Number(aliases.has(b)) - Number(aliases.has(a))).slice(0, 4);
    const member = { spiritId: row.id, natureId: "adamant", bloodlineType: "exotic", skills: { four: ids.map(id => mapping.skills[id]) } };
    const { code } = exportLineupCode({ name: "S6", members: [member] }, runtime, mapping);
    expect(decodeLineupCode(code).members[0], form.name).toMatchObject({ spriteId: form.id, skills: ids, bloodlineId: 24 });
    expect(importLineupCode(code, runtime, mapping).members[0]).toMatchObject(member);
  }
  for (const form of catalogData.supplement.forms) expect(owner(form.name, previous)).toBeUndefined();
  const water = owner("水灵（陪伴阿布的样子）");
  for (const form of [water, owner("圣水守护（陪伴阿布的样子）")]) {
    const id = skill("润泽").id;
    expect(form.rankedBannedSkillIds).toContain(id);
    expect(getRankedSkillIds(runtime, form.id)).not.toContain(id);
    expect(getSkillChoices(runtime, form.id).find(row => row.id === id)).toMatchObject({ learnable: true, rankedBanned: true });
    expect(skillLearners(current, id).some(s => s.id === form.id)).toBe(true);
  }
  expect(owner("魔力猫（陪伴阿布的样子）", current).familyId).not.toBe(owner(water.fullName, current).familyId);
});

it("古齿帝牙的骑士誓言每次按四倍能耗，蓄势默认不影响附伤", () => {
  const boss = owner("古齿帝牙");
  expect(boss.traitName).toBe("骑士誓言");
  expect(boss.previewIdentity.unknowns).not.toContain("特性内容及机制");
  expect(boss.raceStats).toMatchObject({ physicalAttack: 160, speed: 130 });
  expect(pool(boss.fullName, runtime).skillIds).toHaveLength(44);
  const nativeTrait = spirit => runtime.traits.find(trait => trait.id === spirit.traitIds[0]);
  const strikes = spirit => tigerAttack({ traits: [nativeTrait(spirit)] }, { totalSkillCost: 8 }, {}).hits;
  expect(strikes(boss)).toBe(2);
  expect(strikes(owner("冰晶古齿虎"))).toBe(1);
  const controls = getTraitEffectInputs(nativeTrait(boss));
  expect(controls.map(control => control.key))
    .toEqual(["enemyTotalSkillCostAuto", "enemyTotalSkillCost", "s6TigerMomentum"]);
  const momentum = controls.find(control => control.key === "s6TigerMomentum");
  const roar = context => tigerAttack({ traits: [nativeTrait(boss)] }, { totalSkillCost: 8 }, context, null, 30);
  expect(roar({})).toMatchObject({ hits: 2, factor: 4, momentumPercent: 0 });
  expect(roar({ [momentum.id]: true })).toMatchObject({ hits: 2, momentumPercent: 30 });
  expect(owner(boss.fullName, previous)?.traitName).not.toBe("骑士誓言");
});

it("defaults 幻晶龙炎 to a defensive build for fresh picks and keeps personal builds", () => {
  const spiritId = owner("幻晶龙炎").id;
  const displayIvs = { hp: 60, physicalDefense: 60, magicalDefense: 60, physicalAttack: 0, magicalAttack: 0, speed: 0 };
  const initialState = createInitialState(runtime);
  const pick = personalConfiguration => selectSpirit(initialState, {
    initialState, personalConfiguration, side: "attacker", snapshot: runtime, spiritId,
  }).state.sides.attacker;
  const member = createTeamMember(runtime, spiritId);
  expect(member).toMatchObject({ natureId: "silent", displayIvs });
  expect(pick()).toMatchObject({ nature: "silent", displayIvs });
  const personalIvs = { ...displayIvs, magicalDefense: 0, speed: 60 };
  expect(pick({ ...member, natureId: "timid", displayIvs: personalIvs }))
    .toMatchObject({ nature: "timid", displayIvs: personalIvs });
});

it("uses the S6 training picks over cards and older presets without rewriting either source", () => {
  const library = buildS5PopularConfigLibrary(runtime);
  const old = buildS5PopularConfigLibrary().entries;
  const examples = [
    ["彩尖猬", "adamant", ["hp", "physicalAttack", "physicalDefense"], ["力量增效", "先发制人", "重击", "复写"]],
    ["轮滑豆", "timid", ["hp", "magicalAttack", "speed"], ["棘突", "能量轮", "魔法增效", "远行"]],
    ["光怪鹭", "smart", ["hp", "magicalAttack", "physicalDefense"], ["高能脉冲", "扫描", "分光", "折射"]],
    ["霹雳旋风鼠", "cheerful", ["hp", "physicalAttack", "speed"], ["投石", "土壤液化", "泥浆铠甲", "地刺"]],
    ["紫花雀", "timid", ["hp", "magicalAttack", "speed"], ["空气弹", "坏死", "以毒攻毒", "飞羽"]],
    ["雷神之子", "peaceful", ["hp", "physicalDefense", "magicalDefense"]],
    ["音速犬", "adamant", ["hp", "physicalAttack", "speed"]],
  ];
  for (const [name, natureId, stats, moves] of examples) {
    const spiritId = owner(name).id;
    const expected = moves?.map(title => skill(title).id) ?? old.find(row => row.spiritId === spiritId).skills;
    const rows = library.entries.filter(row => row.spiritId === spiritId);
    expect(rows, name).toHaveLength(1);
    expect(rows[0]).toMatchObject({ natureId, skills: expected });
    const selected = Object.keys(rows[0].displayIvs).filter(key => rows[0].displayIvs[key] === 60);
    expect(new Set(selected), name).toEqual(new Set(stats));
  }
  expect(owner("彩尖猬").previewDefaults.natureId).toBe("cheerful");
  expect(old.find(entry => entry.spiritId === owner("雷神之子").id).natureId).toBe("grounded");
  expect(old.some(entry => entry.spiritId === owner("轮滑豆").id)).toBe(false);
});

it("does not fill missing S6 card recommendations from the general skill pool", () => {
  const id = owner("光怪鹭").id;
  const learnsets = runtime.learnsets.map(row => row.spiritId === id ? { ...row, defaultSkillIds: undefined } : row);
  expect(() => buildS5PopularConfigLibrary({ ...runtime, learnsets })).toThrow(/S6 推荐配招无效：光怪鹭/);
});

it("uses reviewed S6 builds on both fresh picks and team slots, never over a personal build", () => {
  const initialState = createInitialState(runtime);
  const presets = buildS5PopularConfigLibrary(runtime).entries;
  const available = new Set(runtime.spirits.filter(canRecommendSpirit).map(row => row.id));
  expect(Object.keys(runtime.pvpPresets).sort()).toEqual(presets.map(row => row.spiritId).sort());
  expect(presets.every(entry => available.has(entry.spiritId))).toBe(true);
  expect(buildS5PopularConfigLibrary().entries.some(entry => entry.spiritId === "spirit_preview_s5_boss-abu")).toBe(true);
  for (const { spiritId, displayIvs, natureId, skills } of presets) {
    const fresh = createTeamMember(runtime, spiritId);
    expect(fresh).toMatchObject({ natureId, displayIvs, skills: { four: skills } });
    expect(Object.values(displayIvs).filter(Boolean)).toEqual([60, 60, 60]);
  }
  const spiritId = owner("阿布").id;
  const pick = personalConfiguration => selectSpirit(initialState, {
    initialState, personalConfiguration, side: "attacker", snapshot: runtime, spiritId,
  }).state.sides.attacker;
  const fresh = createTeamMember(runtime, spiritId);
  expect(pick()).toMatchObject({ nature: fresh.natureId, displayIvs: fresh.displayIvs });
  expect(pick({ ...fresh, natureId: "silent" }).nature).toBe("silent");
  expect(createTeamMember({ ...runtime, meta: { ...runtime.meta, serverId: "global" } }, spiritId).natureId)
    .not.toBe(fresh.natureId);
});

it("keeps all selectable S6 forms at three 60s with identical solo and team builds, separate from trials", () => {
  const initialState = createInitialState(runtime);
  const bad = [];
  for (const row of runtime.spirits.filter(canRecommendSpirit)) {
    const m = createTeamMember(runtime, row.id);
    const side = selectSpirit(initialState, {
      initialState, side: "attacker", snapshot: runtime, spiritId: row.id,
    }).state.sides.attacker;
    const ranked = getRankedSkillIds(runtime, row.id);
    const fixed = row.previewDefaults?.authority === "boss-trial" ? row.previewDefaults.forcedSkillId : null;
    if (Object.values(m.displayIvs).sort().join() !== "0,0,0,60,60,60" ||
        Object.keys(m.displayIvs).some(key => side.displayIvs[key] !== m.displayIvs[key]) ||
        side.nature !== m.natureId ||
        m.skills.four.some((id, index) => !ranked.includes(id) && !(index === 0 && id === fixed)) ||
        !m.skills.four.every((id,i) => id && id === (side.skills.four[i]?.skillId ?? side.skills.four[i]))) bad.push(row.fullName);
  }
  expect(bad).toEqual([]);
  expect(runtime.pvpPresets[owner("迪莫").id]).toBeUndefined();
  const variant = owner("音速犬（看守麦田的样子）").id;
  expect(runtime.pvpVariants[variant]).toBe(owner("音速犬").id);
  expect(runtime.pvpPresets[variant]).toBeUndefined();
  expect(createTeamMember(runtime, owner("幻影荆棘").id).skills.four[2]).toBe(skill("孢子").id);
});

it("keeps S6 popular and fresh loadouts playable without changing unbanned presets or S5", () => {
  const original = new Map(buildS5PopularConfigLibrary().entries.map(entry => [entry.spiritId, entry]));
  const presets = new Map(buildS5PopularConfigLibrary(runtime).entries.map(entry => [entry.spiritId, entry]));
  const preset = name => presets.get(owner(name).id);
  const ids = names => names.map(name => skill(name).id);
  for (const spirit of runtime.spirits) {
    const banned = spirit.rankedBannedSkillIds ?? [];
    const entry = presets.get(spirit.id);
    if (!banned.length) continue;
    expect(chooseDefaultSkillIds(runtime, spirit.id).some(id => banned.includes(id)), spirit.fullName).toBe(false);
    if (!entry) continue;
    const selected = entry.skills.filter(Boolean);
    expect(selected.some(id => banned.includes(id)), spirit.fullName).toBe(false);
    expect(new Set(selected).size).toBe(selected.length);
    const old = original.get(spirit.id);
    if (old.skills.includes(skill("先发制人").id) && banned.includes(skill("先发制人").id)) {
      expect(selected).toContain(skill("全力撞击").id);
    }
    expect(entry.traitValues).toEqual(old.traitValues);
    expect(entry.displayIvs).toEqual(old.displayIvs);
  }
  for (const name of ["恶魔狼", "恶魔狼王"]) {
    const skills = ids(["火焰切割", "蝙蝠", "全力撞击", "吞噬"]);
    expect(preset(name)).toMatchObject({ natureId: "adamant", skills });
    expect(owner(name).previewDefaults.natureId).toBe("adamant");
    expect(chooseDefaultSkillIds(runtime, owner(name).id)).toEqual(skills);
    expect(owner(name, previous).previewDefaults?.skillIds).toBeUndefined();
  }
  const initialState = createInitialState(runtime);
  const pick = (state, side, name) => selectSpirit(state, { initialState, side, snapshot: runtime,
    spiritId: owner(name).id, personalConfiguration: { ...preset(name), skills: { four: preset(name).skills } },
  }).state;
  for (const [first, second] of [["恶魔狼", "恶魔狼王"], ["恶魔狼王", "恶魔狼"]]) {
    const state = pick(pick(initialState, "attacker", first), "defender", second);
    const stacks = name => getTraitView(runtime, owner(name), "attacker").inputs.find(input => input.contextKey === "attackerTraitStacks").id;
    expect(state.directions.forward.context[stacks(first)]).toBe(first === "恶魔狼" ? 4 : 7);
    expect(state.directions.reverse.context[stacks(second)]).toBe(second === "恶魔狼" ? 4 : 7);
  }
  expect(preset("火羽").skills).toEqual(ids(["高温回火", "持续高温", "虹光冲击", "回旋风暴"]));
  for (const name of ["阿布", "超能阿布"]) {
    expect(preset(name).skills.slice(2)).toEqual(ids(["光之矛", "全力撞击"]));
  }
  expect(preset("伊贝粉粉").skills[2]).toBe(skill("防御").id);
  expect(preset("水灵").skills[1]).toBe(skill("落雨").id);
  expect(preset("圣水守护").skills[2]).toBe(skill("落雨").id);
  expect(chooseDefaultSkillIds(runtime, owner("伊贝粉粉").id)).toContain(skill("先发制人").id);
  expect(original.get(owner("恶魔狼").id).natureId).toBe("cheerful");
});

it("separates new learners, bloodline replacements and species-specific ranked bans", () => {
  for (const { targets, skillId } of changes.learn) for (const [name] of targets) {
    expect(pool(name, current).skillIds).toContain(skillId);
    expect(pool(name, previous).skillIds).not.toContain(skillId);
  }
  for (const { target: [name], from, to } of changes.blood) {
    const old = skill(from).id, next = skill(to).id;
    expect(pool(name, previous).skillIds).toContain(old);
    expect(pool(name, previous).skillIds).not.toContain(next);
    expect(pool(name, current).acquisitions[next]).toEqual(pool(name, previous).acquisitions[old]);
    expect(pool(name, runtime).skillIds).not.toContain(old);
    expect(pool(name, runtime).bloodlineSkillIds).toContain(next);
  }
  for (const { targets, skill: name } of changes.bans) for (const [member] of targets) {
    const entry = getSkillChoices(runtime, owner(member).id).find(row => row.name === name);
    expect(entry).toMatchObject({ learnable: true, rankedBanned: true });
    expect(owner(member, previous).rankedBannedSkillIds ?? []).not.toContain(entry.id);
  }
  const impactOwners = [
    "晃晃驹", "冰虎宝", "冰晶虎", "冰晶古齿虎", "古齿帝牙", "学院呱呱", "棋契陛下（白棋棋绮后分支）", "棋契陛下（黑棋棋绮后分支）",
    ...changes.bans.filter(row => row.additional === "全力撞击").flatMap(row => row.targets.map(([name]) => name)),
    ...cards.presets.filter(row => row.skills.includes("全力撞击")).map(row => row.name),
  ];
  expect(skillLearners(current, skill("全力撞击").id).map(row => row.fullName).sort())
    .toEqual([...new Set(impactOwners)].sort());
  for (const { name, owner: member } of changes.newSkills) {
    expect(skill(name, previous)).toBeUndefined();
    expect(readFileSync("public" + skill(name).iconUrl).toString("ascii", 1, 4)).toBe("PNG");
    expect(skill(name, current).introducedSeason).toBe("S6");
    if (member) expect(pool(member, current).skillIds).toContain(skill(name).id);
  }
});

it("uses the changed effects for S6 only, including choices and counters", () => {
  const effect = name => getSkillStatusEffect(skill(name));
  expect(effect("快速移动").resolve({}).ownSpeedFlat).toBe(70);
  expect(effect("快速移动").resolve({ counterDefenseSucceeded: true }).ownSpeedFlat).toBe(140);
  expect(getSkillStatusEffect(skill("快速移动", previous)).resolve({}).ownSpeedFlat).toBe(80);
  expect(effect("示弱").ownSpeedFlat).toBe(80);
  expect(effect("加固").ownDefense).toBe(12);
  expect(effect("鼓劲").ownDefense).toBe(14);
  expect(effect("蒸汽进行曲").resolve({ applySpeedBoost: true, choiceTrait: "一意孤行" }).ownSpeedFlat).toBe(180);
  expect(effect("焚尽").resolve({ dispelledMarkStacks: 3 }).ownAttack).toBe(9);
  expect(getDefenseSkillReductionPercent(skill("刺盾"))).toBe(80);
  expect(getSkillEffectRule(skill("垂死反击")).ruleParams.changePerInterval).toBe(10);
  expect(getSkillEffectRule(skill("回旋踢")).ruleParams.add).toBe(80);
  for (const [name, value] of [["冻土", 15], ["指挥家", 40]]) {
    expect(getTraitEffectRule(runtime.traits.find(row => row.name === name && row.s6Adjusted)).effect).toBe(value);
  }
});

it("uses the normal-type skill card and increments its cost only for prior uses", () => {
  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  state.mode = "single";
  state.sides.attacker.spiritId = owner("恶魔狼").id;
  state.sides.defender.spiritId = owner("立方人").id;
  state.sides.attacker.skills.single = skill("全力撞击").id;
  const calc = () => buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" }).result.selectedResult;
  expect(calc()).toMatchObject({ status: "exact", skillCost: 2, actualPower: 65 });
  state.directions.forward.context = { s6ImpactUses: 2 };
  expect(calc()).toMatchObject({ status: "exact", skillCost: 6, actualPower: 65 });
  expect(skill("全力撞击").type).toBe("普通");
});

it("uses the resisted display power of 万毒鸩羽 in single-skill mode", () => {
  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  state.mode = "single";
  state.sides.defender.spiritId = owner("立方人").id;
  state.sides.attacker.spiritId = owner("厉毒鸩兽").id;
  state.sides.attacker.skills.single = skill("万毒鸩羽").id;
  const { selectedResult } = buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" }).result;
  expect(selectedResult).toMatchObject({
    status: "exact", skillCost: 4, staticPower: 80, panelPower: 50, totalDamage: 0, venom: { layers: 5, marks: 0 },
  });
});

it("有完整官图配置的首领不能按普通终阶归类", () => {
  const form = owner("纸鸢儿");
  const boss = { ...form, stage: "首领", previewIdentity: { ...form.previewIdentity, kind: "boss" } };
  expect(resolveSpiritFormRole(boss).formRole).toBe("boss");
  expect(resolveSpiritFormRole(form).formRole).toBe("final");
  expect(previewFinalForms({ ...current, spirits: [boss, form] })).toEqual([form]);
});

it("保留官图技能的零能耗和已知威力，缺少信息时不补零", () => {
  const attack = cards.skills.find(row => row.name === "能量轮");
  const status = cards.skills.find(row => row.name === "短休");
  const known = buildCardSkill({ ...attack, cost: 0, basePower: 65 });
  expect(known).toMatchObject({ cost: 0, basePower: 65 });
  expect(known.calculationStatus).toBeUndefined();
  expect(buildCardSkill({ ...status, cost: 0 }).calculationStatus).toBeUndefined();
  expect(buildCardSkill({ ...attack, cost: 2, basePower: null })).toMatchObject({
    cost: 2, basePower: null, calculationStatus: "pending-skill-data",
  });
  expect(() => buildCardSkill({ ...attack, cost: -1 })).toThrow(/能量轮/);
});

it("keeps card art, evolutions and suggested builds in S6 without changing the S5 hidden dragon", () => {
  const gallery = previewFinalForms(current);
  expect(gallery.map(row => row.fullName).sort()).toEqual([...cards.presets, ...variants].map(row => row.name).sort());
  expect(new Set(gallery.map(row => row.id)).size).toBe(gallery.length);
  expect(previewFinalForms(previous)).toEqual([]);
  const firstBatch = cards.families.filter(row => ["atlas", "encounters"].includes(row.source));
  expect(firstBatch).toHaveLength(11);
  expect(cards.presets.map(row => row.name)).toEqual(expect.arrayContaining([
    "幻晶龙炎", "彩尖猬", "抹抹擦", "针织哼哼", "梭织团团", "轮滑豆",
    "纸鸢儿", "不倒奇驹", "寄远舟", "爆米栗鼠", "蜜糖砂翁", "七珠猪",
  ]));
  for (const family of cards.families) {
    for (const { name, key, stage, evolvesFrom } of family.forms) {
      const row = owner(name);
      expect(row.stage).toBe(stage);
      const chain = evolvesFrom ? [family.forms[0].name, evolvesFrom, name] : family.forms.map(form => form.name);
      expect(row.evolutionChainIds ?? [row.id]).toEqual(chain.map(form => owner(form).id));
      expect(row.asset.localUrl).toBe("/assets/spirits/s6-" + key + ".png");
      expect(readFileSync("public" + row.asset.localUrl).toString("ascii", 1, 4)).toBe("PNG");
      const preset = cards.presets.find(item => item.name === name);
      if (!preset) {
        expect(resolveSpiritFormRole(row).formRole).toBe("growth");
        expect(row.raceStats.total).toBeGreaterThan(0);
        expect(chooseDefaultSkillIds(runtime, row.id).filter(Boolean)).toHaveLength(4);
        continue;
      }
      expect(canRecommendSpirit(row)).toBe(true);
      expect(row.raceStats).toMatchObject(preset.raceStats);
      expect(owner(name, current).calculationStatus).not.toBe("pending-race-stats");
      expect(row.traitName).toBe(preset.trait);
      expect(row.previewDefaults.natureId).toBe(preset.natureId);
      expect(Object.values(row.previewDefaults.displayIvs).sort()).toEqual([0, 0, 0, 60, 60, 60]);
      const ids = preset.skills.map(title => skill(title).id);
      expect(chooseDefaultSkillIds(runtime, row.id)).toEqual(ids);
      expect(pool(name, current).skillIds).toEqual(expect.arrayContaining(ids));
    }
  }
  for (const { name, cost = null, basePower = null } of cards.skills) {
    expect(skill(name)).toMatchObject({ basePower, cost });
    expect(skill(name, previous)).toBeUndefined();
    expect(readFileSync("public" + skill(name).iconUrl).toString("ascii", 1, 4)).toBe("PNG");
  }
  const world = cards.families.filter(family => family.source === "world1223");
  expect(world).toHaveLength(9);
  expect(world.flatMap(family => family.forms)).toHaveLength(22);
  for (const { forms } of world) {
    for (const { name } of forms) {
      expect(owner(name, previous), name).toBeUndefined();
      expect(owner(name, current).familyId).toBe(owner(forms[0].name, current).familyId);
    }
  }
  expect(skill("投毒")).toMatchObject({ id: skill("投毒", previous).id, basePower: 90, cost: 3 });
  expect(skill("万毒鸩羽")).toMatchObject({ type: "毒", category: "magical", cost: 4, basePower: 80 });
  for (const [name, traitName] of [["藻龙骨", "拖龙骨"], ["菌宝", "菌丝领主"], ["梦残卷", "段折翼"]]) {
    const row = owner(name);
    expect(row.traitName).toBe(traitName);
    expect(row.raceStats.total).toBeGreaterThan(0);
    expect(runtime.traits.find(t => t.id === row.traitIds[0]).name).toBe(traitName);
    expect(owner(name, previous)?.traitName).not.toBe(traitName);
  }
  expect(pool("厉毒鸩兽", current).acquisitions[skill("坏死").id]).toEqual(["技能石"]);
  expect(owner("幻晶龙炎", previous)).toMatchObject({ raceStats: null, calculationStatus: "pending-race-stats" });
  expect(pool("幻晶龙炎", previous).skillIds).toEqual([]);
  expect(pool("幻晶龙炎", previous).defaultSkillIds ?? []).toEqual([]);
  expect(owner("幻晶龙炎").raceStats.total).toBe(613);
  expect(owner("针织哼哼", previous)).toBeUndefined();
  expect(owner("针织哼哼", current).familyId).toBe(owner("梭织团团", current).familyId);
});

it("keeps preview levels, stones and bloodlines searchable without leaking them into S5", () => {
  for (const [member, name, level] of [
    ["冰晶古齿虎", "冰之雾", 30], ["冰晶古齿虎", "雪迷", 44],
    ["罗卡德", "追踪弹", 28], ["罗卡德", "力场护盾", 36],
    ["红顶剑龙", "怨力打击", 23], ["赤顶翼龙", "怨力打击", 23],
    ["幻晶龙炎", "怨力打击", 23], ["冰晶古齿虎", "暴风雪", 38],
    ["光怪鹭", "乱打", 21], ["恶魔红钻（毒花的样子）", "有效预防", 8],
  ]) {
    const entry = skillLearners(current, skill(name).id).find(row => row.fullName === member);
    expect(entry.methods).toEqual(["默认学习 Lv." + level]);
  }
  for (const [member, hidden] of [["鬼笔伯爵", "药尾灵螈"], ["朽木船", "腐木船"]]) {
    expect(owner(member, current).familyId).not.toBe(owner(hidden, current).familyId);
  }
  expect(owner("鬼笔伯爵", previous).familyId).toBe(owner("药尾灵螈", previous).familyId);
  // The presenter of a skill card need not be on its skill-stone list.
  const methods = (member, name) => pool(member, current).acquisitions[skill(name).id];
  expect(methods("冰晶古齿虎", "全力撞击")).toEqual(["技能石"]);
  expect(skillLearners(current, skill("先发制人").id).some(row => row.fullName === "冰晶古齿虎")).toBe(false);
  expect(methods("幻晶龙炎", "火爪")).toEqual(["技能石"]);
  expect(methods("幻晶龙炎", "火焰冲锋")).toEqual(["火系血脉 Lv.15"]);
  expect(methods("不倒奇驹", "引燃")).toEqual(["火系血脉 Lv.15"]);
  expect(methods("冰晶古齿虎", "缠丝劲")).toEqual(["武系血脉 Lv.15"]);
  expect(methods("紫花雀", "坏死")).toEqual(["默认学习 Lv.45"]);
  expect(methods("紫花雀", "飞箭")).toEqual(["默认学习 Lv.31"]);
  expect(methods("晃晃驹", "引燃")).toEqual(["火系血脉 Lv.15"]);
  expect(methods("褓宝豆", "风起")).toEqual(["技能石"]);
  expect(methods("小皮擦", "清洗")).toEqual(["技能石"]);
  expect(methods("小皮擦", "硬化")).toBeUndefined();
  expect(methods("紫花雀", "飞羽")).toEqual(["技能石"]);
  for (const member of ["堇楹苞", "蔓羽兽"]) {
    expect(methods(member, "坏死")).toEqual(["技能石"]);
    expect(methods(member, "万毒鸩羽")).toEqual(["专属技能"]);
    expect(methods(member, "毒液渗透")).toEqual(["默认学习 Lv.40"]);
  }
  const dragon = pool("幻晶龙炎", current);
  expect(dragon.skillIds).toHaveLength(46);
  expect(dragon.bloodlineSkillIds).toHaveLength(18);
  expect(dragon.acquisitions[skill("梦回童年").id]).toEqual(["专属技能"]);
  expect(dragon.acquisitions[skill("拍击").id]).toEqual(["普通系血脉 Lv.15"]);
  expect(getSkillChoices(runtime, dragon.spiritId).find(row => row.name === "拍击")).toMatchObject({
    bloodlineSkill: true, learnable: true,
  });
  expect(pool("幻晶龙炎", previous).bloodlineSkillIds ?? []).toEqual([]);
  const old = pool("学院呱呱", previous), next = pool("学院呱呱", current);
  const added = next.skillIds.filter(id => !old.skillIds.includes(id));
  expect(added).toHaveLength(33);
  expect(added).toContain(mapping.skills[7050580]);
  expect(added.every(id => next.acquisitions[id]?.includes("技能石"))).toBe(true);
});

it("keeps unknown attack power blank and applies card conditions to a supplied base", () => {
  const power = (name, context) => resolveSkillPower(skill(name), { basePowerOverride: 50, ...context });
  expect(resolveSkillPower({ ...skill("龙之传承"), basePower: null, calculationStatus: "pending-skill-data" }, {}).status).not.toBe("exact");
  expect(power("龙之传承", { enemySwitchedThisTurn: true }).value).toBe(250);
  expect(power("未竟之念", { enemyEnergy: 4 }).value).toBe(100);
  expect(power("未竟之念", { enemyEnergy: 5 }).value).toBe(50);
  expect(power("火龙卷", { s6EnemyBurning: true }).hitCount).toBe(5);
  expect(power("火龙卷", { s6EnemyBurning: false }).hitCount).toBe(2);
  expect(power("挠场").hitCount).toBe(2);
  expect(skill("糖酵解")).toMatchObject({ cost: 4, basePower: 0 });
  expect(resolveSkillPower(skill("糖酵解"), { s6EnergyRestored: 3 }).value).toBe(45);
  expect(power("糖酵解", { s6EnergyRestored: 3 }).value).toBe(95);
  expect(power("嗅迹", { s6OtherCheapUses: 2 }).value).toBe(110);
});

it("limits preset status rules to S6 and keeps permanent yarn boosts through a form change", () => {
  for (const name of cards.presets.flatMap(preset => preset.skills)) {
    expect(skill(name).s6CardRule, name).toBe(true);
    expect(skill(name, previous)?.s6CardRule, name).toBeUndefined();
  }
  const effects = (name, context = {}) => resolveSkillStatusActivation(skill(name), context).operations;
  for (const name of ["巴掌", "超级糖果"]) {
    const input = getSkillEffectInputs(skill(name)).find(control => control.contextKey === "attackerMoeActive");
    expect(effects(name).ownMoeLayers).toBeUndefined();
    expect(effects(name, { [input.id]: true }).ownMoeLayers).toBe(1);
  }
  expect(resolveSkillStatusActivation(skill("赤子之心")).applied).toBe(false);
  expect(effects("赤子之心", { attackerMoeActive: true })).toMatchObject({ ownMoeLayers: 1, s6Discount: 2 });
  expect(effects("蹦跶")).toMatchObject({ ownMoeLayers: 1 });
  expect(effects("蹦跶", { s6BounceMoe: "clear" })).toMatchObject({ clearOwnMoe: true });
  expect(effects("虫茧")).toMatchObject({ healPercent: 20, lifestealPercent: 10 });
  expect(effects("离魂术")).toMatchObject({ s6StealEnergy: 2 });
  expect(effects("信息素").s6Donations).toBe(1);
  expect(effects("信息素", { s6EarthLastTurn: true }).s6Donations).toBe(4);
  expect(resolveSkillStatusActivation(skill("叠加态"), { s6AttackLayers: 15 }).applied).toBe(false);
  expect(resolveSkillStatusActivation(skill("叠加态"), {
    s6AttackLayers: 7, s6DefenseLayers: 6, s6SpeedLayers: 3,
  }).deltas).toMatchObject({ ownAttack: 7, ownDefense: 6, ownSpeedFlat: 30 });

  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  const side = "attacker";
  state.mode = "four";
  state.sides[side].spiritId = owner("梭织团团").id;
  state.sides.defender.spiritId = owner("恶魔狼").id;
  state.sides[side].skills.four[0] = { skillId: skill("毛线团").id, context: { defenseCounterSucceeded: true } };
  const activate = state => applyBattleActivation({ snapshot, state, side, skillIndex: 0 }).state;
  const released = activate(activate(state));
  expect(released.directions.reverse.reduction).toBe(1);
  expect(released.directions.forward.overrides.attackLevelStage).toBe(5);
  expect(released.sides[side].s6Turn.moe).toBe(1);
  const boosted = activate(released);
  expect(boosted.directions.forward.overrides.attackLevelStage).toBe(10);
  // 第二次成功应对后直接换形；无需再手动确认，也不能重复结算。
  expect(boosted.sides[side].battleForm.spiritId).toBe(owner("针织哼哼").id);
  expect(boosted.sides[side].s6Turn.moe).toBe(0);
});

it("advances confirmed uses by slot and keeps S6 costs consistent with the carried total", () => {
  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  state.mode = "four";
  state.sides.attacker.spiritId = owner("不倒奇驹").id;
  state.sides.defender.spiritId = owner("恶魔狼").id;
  const hit = skill("全力撞击"), wheel = skill("能量轮");
  const countId = getSkillEffectInputs(hit).find(input => input.contextKey === "s6ImpactUses").id;
  state.sides.attacker.skills.four = [{ skillId: hit.id, context: { [countId]: 1 } }, skill("乘胜追击").id, null, null];
  const use = (state, skillIndex) => applyBattleActivation({ state, skillIndex, side: "attacker", snapshot }).state;
  const after = use(use(use(state, 0), 1), 1);
  const results = buildCalculatorViewModel({ snapshot, state: after, activeDirection: "forward" }).result.results;
  expect(results[0]).toMatchObject({ actualPower: 65, skillCost: 6 });
  expect(results[1]).toMatchObject({ hitCount: 3 });
  const side = after.sides.attacker;
  const byId = Object.fromEntries(runtime.skills.map(row => [row.id, row]));
  const total = () => carriedSkillTotalCost(side, "four", byId, {}, { requireKnown: true });
  expect(total()).toBe(8);
  byId[wheel.id] = { ...wheel, cost: null };
  side.skills.four[2] = wheel.id;
  expect(total()).toBeNull();
  side.skills.four[2] = { skillId: wheel.id, context: { s6BaseCost: 1 } };
  expect(total()).toBe(9);
  side.s6Turn = { discount: 2 };
  expect(total()).toBe(4);
});

it("applies +1 ahead of speed for 风起 and preserves manual action order", () => {
  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  state.mode = "four";
  state.sides.attacker.spiritId = owner("幻晶龙炎").id;
  state.sides.defender.spiritId = owner("纸鸢儿").id;
  state.marks.attacker.positive = { id: "tailwind", stacks: 1 };
  state.sides.attacker.skills.four = ["全力撞击", "能量轮", "先发制人"].map(name => ({
    skillId: skill(name).id, overrides: { powerOverride: { mode: "static", value: 65 } },
  }));
  state.sides.defender.skills.four = [skill("疾风刺").id, skill("先发制人").id];
  const active = () => buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" }).result.results
    .slice(0, 3).map(result => result.markSettlements.some(mark => mark.status === "applied"));
  expect(active()).toEqual([true, true, true]);
  state.directions.reverse.selectedSkillIndex = 1;
  expect(active()).toEqual([false, false, false]);
  state.directions.reverse.selectedSkillIndex = 0;
  state.sides.attacker.skills.four[0].context = { actedBeforeEnemy: false };
  expect(active()).toEqual([false, true, true]);
});

it("uses both of the owner's marks once for 焚尽 and dispels only the selected gain with 飞羽", () => {
  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  state.mode = "four";
  state.sides.attacker.spiritId = owner("爆米栗鼠").id;
  state.sides.defender.spiritId = owner("纸鸢儿").id;
  state.sides.attacker.skills.four[0] = skill("焚尽").id;
  state.sides.defender.skills.four[0] = { skillId: skill("飞羽").id, context: { s6Dispel: "physicalAttackLevelStageAdd" } };
  state.marks.attacker = { positive: { id: "attack", stacks: 2 }, negative: { id: "slow", stacks: 3 } };
  state.marks.defender.positive = { id: "tailwind", stacks: 2 };
  state.directions.forward.overrides = { hitCountAdd: 2, attackLevelStage: -2 };
  const use = (state, side) => applyBattleActivation({ state, snapshot, side, skillIndex: 0 });
  const boosted = use(state, "attacker").state;
  expect(boosted.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(15);
  expect(boosted.marks.attacker).toMatchObject({ positive: { stacks: 0 }, negative: { stacks: 0 } });
  expect(boosted.marks.defender.positive.stacks).toBe(2);
  expect(use(boosted, "attacker").state.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(15);
  expect(use(boosted, "defender").state.directions.forward.overrides).toMatchObject({
    physicalAttackLevelStageAdd: 0, hitCountAdd: 2, attackLevelStage: -2,
  });
});

it("耍赖 applies one dual attack stage per actual hit in the preview", () => {
  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  state.mode = "four";
  state.sides.attacker.spiritId = owner("梭织团团").id;
  state.sides.defender.spiritId = owner("恶魔狼").id;
  for (const attackerDebuffed of [true, false]) {
    state.sides.attacker.skills.four[0] = { skillId: skill("耍赖").id, context: { attackerDebuffed } };
    const result = buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" }).result;
    const count = attackerDebuffed ? 3 : 2;
    expect(result.results[0].hitCount).toBe(count);
    const used = applyBattleActivation({ state, snapshot, side: "attacker", skillIndex: 0, calculation: { forward: result } });
    expect(used.state.directions.forward.overrides.attackLevelStage).toBe(count);
  }
});

it("ignores enemy attack and defense stage changes of either sign only for 童心", () => {
  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  state.mode = "single";
  state.sides.attacker.skills.single = skill("全力撞击").id;
  const damage = (attacker, defender, attackLevelStage, defenseLevelStage) => {
    state.sides.attacker.spiritId = owner(attacker).id;
    state.sides.defender.spiritId = owner(defender).id;
    Object.assign(state.directions.forward, { attackLevelStage, defenseLevelStage });
    const result = buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" }).result.selectedResult;
    expect(result.status).toBe("exact");
    return result.totalDamage;
  };
  const horse = "不倒奇驹", other = "恶魔狼";
  for (const stage of [-3, 4]) {
    expect(damage(horse, other, 0, stage)).toEqual(damage(horse, other, 0, 0));
    expect(damage(other, horse, stage, 0)).toEqual(damage(other, horse, 0, 0));
    expect(damage(horse, other, stage, 0)).not.toEqual(damage(horse, other, 0, 0));
    expect(damage(other, horse, 0, stage)).not.toEqual(damage(other, horse, 0, 0));
  }
});

it("matches each community alias to the intended final form only", () => {
  const index = createSpiritSearchIndex(withCalculatorExtras(runtime).spirits);
  for (const [alias, name] of [["风筝", "纸鸢儿"], ["铅笔", "彩尖猬"], ["橡皮", "抹抹擦"]]) {
    expect(index.search(alias)[0].fullName).toBe(name);
    expect(owner(name, previous)).toBeUndefined();
  }
});

it("includes both yarn evolutions in each ranking and only adds the skate bonus to the special speed line", () => {
  const speed = createSpeedTargets(runtime);
  const bulk = createDurabilityRanking(runtime).rows;
  for (const list of [speed, bulk]) {
    const ids = list.filter(item => item.spirit.previewIdentity?.catalogId === "s6-announcement").map(row => row.spiritId);
    const bosses = read("data/candidates/s6-bosses-20261225.json").forms;
    expect(ids.sort()).toEqual([...cards.presets, ...variants, ...bosses].map(row => owner(row.name).id).sort());
  }
  const skate = speed.find(row => row.name === "轮滑豆");
  const extra = createSpeedSpecialTargets({ snapshot: runtime }).find(row => row.spiritId === skate.spiritId);
  expect(extra).toMatchObject({ specialLabel: "交叉步法", speed: skate.speed + 50 });
  expect(owner("针织哼哼").raceStats.hp).toBe(108);
  expect(owner("毛线虫").types).toEqual(["萌"]);
});

it("引力偏转 triggers the existing magical starfall segment exactly once on a confirmed counter", () => {
  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  state.mode = "four";
  state.sides.attacker.spiritId = owner("抹抹擦").id;
  state.sides.defender.spiritId = owner("恶魔狼").id;
  const context = { defenseCounterSucceeded: true };
  const ability = skill("引力偏转");
  const entry = { skillId: ability.id, context };
  state.sides.attacker.skills.four = [entry, skill("水弹枪").id, null, null];
  state.directions.forward.overrides = { magicalAttackLevelStageAdd: 3, magicalDefenseLevelStageAdd: -2 };
  const results = () => buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" }).result.results;
  expect(results()[0].totalDamage).toBeNull();
  state.marks.defender.negative = { id: "starfall", stacks: 5 };
  const [counter, reference] = results();
  expect(reference.additionalDamage).toBeGreaterThan(0);
  expect(counter).toMatchObject({ mainDamage: 0, additionalDamage: reference.additionalDamage,
    totalDamage: reference.additionalDamage, skillCost: 2 });
  expect(getDefenseSkillReductionPercent(ability, context)).toBe(80);
  entry.context = { defenseCounterSucceeded: false };
  expect(results()[0].totalDamage).toBeNull();
});
