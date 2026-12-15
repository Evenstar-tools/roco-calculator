import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { baselineSource, loadModule, outputRoot, read } from "./season-rehearsal.mjs";

const stats = { hp: "hp", atk: "physicalAttack", spa: "magicalAttack", def: "physicalDefense", spd: "magicalDefense", spe: "speed" };
const sorted = values => [...new Set(values)].sort();
const byId = rows => new Map(rows.map(row => [row.id, row]));
const game = row => row.provenance?.nrc?.gameId ?? row.provenance?.candymo?.id;
const category = row => ({ 防御: "defense", 状态: "status" })[row.category] ??
  ({ 物攻: "physical", 魔攻: "magical" })[row.damage_class];
const type = name => name.replace(/系$/u, "");

function put(result, kind, id, row) {
  assert.ok(Number.isSafeInteger(id) && id > 0, kind + " 缺少游戏 ID " + row.name);
  const key = kind + ":" + id;
  assert.ok(!Object.hasOwn(result, key), "游戏 ID 重复 " + key);
  result[key] = row;
}

// Only project fields that BWIKI actually owns. Local rules, slots and saves stay on the original IDs.
export function projectSnapshot(snapshot) {
  assert.equal(snapshot.meta.serverId ?? "cn", "cn");
  assert.equal(snapshot.serverId ?? "cn", "cn");
  const result = {};
  const skills = byId(snapshot.skills);
  const traits = byId(snapshot.traits);
  const spirits = byId(snapshot.spirits);
  const pools = new Map(snapshot.learnsets.map(pool => [pool.spiritId, pool]));
  for (const row of snapshot.skills) if (game(row) != null) {
    const { name, description, category, type, cost, basePower } = row;
    put(result, "skill", game(row), { name, description, category, type, cost, basePower, icon: row.provenance.nrc?.icon ?? null });
  }
  for (const row of snapshot.spirits) if (game(row) != null) {
    const pool = pools.get(row.id);
    const methods = {};
    for (const id of pool?.skillIds ?? []) {
      const key = game(skills.get(id));
      if (key != null) methods[key] = sorted(pool.acquisitions?.[id] ?? []);
    }
    const family = (row.evolutionChainIds ?? [row.id]).map(id => game(spirits.get(id))).filter(id => id != null);
    put(result, "spirit", game(row), { name: row.fullName, types: row.types, stage: row.stage,
      trait: row.traitName, traitDescription: row.traitDescription, family: sorted(family), methods,
      traitEffects: traits.get(row.traitIds?.[0])?.effectDetails ?? null,
      head: row.provenance.nrc?.head ?? null,
      ...Object.fromEntries(Object.values(stats).map(field => [field, row.raceStats?.[field] ?? null])) });
  }
  return result;
}

export function projectEvidence(evidence, season) {
  assert.equal(evidence.schemaVersion, 1);
  assert.equal(evidence.current?.season, season, "来源赛季不符");
  const shards = evidence.seasons.filter(row => row.code === season);
  assert.equal(shards.length, 1, "赛季分片身份不唯一");
  const [shard] = shards;
  for (const key of ["Roster", "Arts", "Gifts", "Aux", "Links"]) {
    assert.ok(shard?.sources?.[key]?.revision, "缺少分片 " + key);
  }
  const m = evidence.modules;
  const result = {};
  assert.ok(Object.keys(m.Catalog).length && Object.keys(m.Skills).length, "来源目录为空");
  for (const raw of Object.values(m.Skills)) if (raw.category !== "特性") {
    assert.ok(category(raw) && raw.name && typeof raw.desc === "string" && raw.element, "技能字段无效 " + raw.name);
    put(result, "skill", raw.game_id, { name: raw.name, description: raw.desc, category: category(raw),
      type: type(raw.element), cost: raw.energy ?? null, basePower: raw.power ?? null, icon: raw.icon ?? null });
  }
  const families = new Map();
  for (const branches of Object.values(m.Evolutions)) for (const branch of branches) {
    const members = [...(branch.chain ?? []), ...(branch.lord_branches ?? [])].map(item => item.id);
    for (const id of members) {
      assert.ok(Object.hasOwn(m.Catalog, id), "未知进化形态 " + id);
      families.set(id, [...(families.get(id) ?? []), ...members]);
    }
  }
  for (const [id, raw] of Object.entries(m.Catalog)) {
    const trait = m.Skills[m.SeasonFeatures?.[id] ?? raw.feature_skill_id];
    assert.equal(trait?.category, "特性", "特性缺失 " + raw.title);
    const pool = m.Learnsets[raw.learnset_id];
    assert.ok(pool && raw.title && Number.isInteger(raw.stage) && raw.stage >= 1 && raw.stage <= 4 &&
      raw.types?.length && trait.name && typeof trait.desc === "string", "形态、特性或学习面缺失 " + id);
    const extra = m.SeasonLearnsets?.[id] ?? {};
    const methods = {};
    function add(skill, method) {
      const key = m.Skills[skill]?.game_id;
      assert.ok(result["skill:" + key] && m.Skills[skill].category !== "特性", "未知技能 " + skill);
      methods[key] = sorted([...(methods[key] ?? []), method]);
    }
    for (const p of [pool, extra]) {
      for (const item of p.native_skills ?? []) add(item.skill, "默认学习 Lv." + item.level);
      for (const item of p.blood_skills ?? []) add(item.skill, item.blood + "系血脉 Lv." + item.level);
      for (const skill of p.skill_stones ?? []) add(skill, "技能石");
    }
    const legendary = extra.legendary ?? pool.legendary;
    if (legendary && (!legendary.requires || legendary.requires === raw.title)) {
      add(legendary.skill, "传说技能（" + (legendary.requires ?? raw.title) + "）");
    }
    const panel = {};
    for (const [key, field] of Object.entries(stats)) {
      assert.ok(Number.isSafeInteger(raw.stats?.[key]) && raw.stats[key] > 0, "六维缺失 " + raw.title + "/" + field);
      panel[field] = raw.stats[key];
    }
    put(result, "spirit", raw.game_id, { name: raw.title, types: raw.types.map(type),
      stage: [null, "一阶", "二阶", "三阶", "首领"][raw.stage], trait: trait.name, traitDescription: trait.desc,
      traitEffects: trait.effect_details ?? null,
      family: sorted((families.get(id) ?? [id]).map(key => m.Catalog[key].game_id)), methods,
      head: raw.image?.head ?? null, ...panel });
  }
  return result;
}

// Preview is sparse. Absence means no claim. A revoked relationship is a real deletion.
export function compareFields(before, preview, official) {
  const rows = [];
  for (const key of sorted([...Object.keys(before), ...Object.keys(preview), ...Object.keys(official)])) {
    assert.match(key, /^(spirit|skill):[1-9]\d*$/u);
    const old = before[key] ?? {}, next = official[key], pre = preview[key] ?? {};
    if (!next) {
      rows.push({ key, name: old.name ?? pre.name, status: "missing", preview: pre });
      continue;
    }
    for (const field of sorted([...Object.keys(old), ...Object.keys(next), ...Object.keys(pre)])) {
      const hasPreview = Object.hasOwn(pre, field) && pre[field] !== null;
      const same = isDeepStrictEqual(old[field], next[field]);
      if (!hasPreview && same) continue;
      const status = hasPreview && !isDeepStrictEqual(pre[field], next[field]) ? "conflict" :
        same ? "absorbed" : hasPreview ? "confirmed" : before[key] ? "changed" : "added";
      const row = { key, name: next.name, field, status, before: old[field], preview: pre[field], official: next[field] };
      if (field === "methods") {
        const previous = old.methods ?? {};
        row.added = Object.keys(next.methods).filter(id => !Object.hasOwn(previous, id));
        row.removed = Object.keys(previous).filter(id => !Object.hasOwn(next.methods, id));
        row.changed = Object.keys(previous).filter(id => Object.hasOwn(next.methods, id) &&
          !isDeepStrictEqual(previous[id], next.methods[id]));
      }
      rows.push(row);
    }
  }
  return rows;
}

async function main() {
  const { values } = parseArgs({ options: { season: { type: "string", default: "S6" }, fetch: { type: "boolean" },
    input: { type: "string", multiple: true }, evidence: { type: "string" }, preview: { type: "string" },
    adapter: { type: "string" }, manifest: { type: "string" } } });
  const season = values.season;
  assert.match(season, /^S[1-9]\d*$/u);
  assert.equal([values.fetch, values.input, values.evidence].filter(Boolean).length, 1,
    "选择 --fetch、--input <API响应>（可多次）或 --evidence <合并来源>");
  const { source, sourceRevision } = baselineSource();
  assert.equal(read(path.join(outputRoot, "S5-source.json")).sourceRevision, sourceRevision);
  const snapshot = read(path.join(outputRoot, "S5.json"));
  assert.equal(snapshot.meta.seasonId, "S5");
  const decoder = await loadModule(source, "scripts/bwiki/nrc-season-source.mjs");
  const adapterTitle = values.adapter ?? "模块:精灵图鉴/" + season;
  const options = { expectedSeason: season, adapterTitle, manifestTitle: values.manifest ?? adapterTitle + "/配置" };
  const evidence = values.fetch ? await decoder.fetchNrcSeasonSource(options) : values.input
    ? decoder.parseNrcSeasonSource(values.input.map(read), options) : read(values.evidence);
  const preview = values.preview ? read(values.preview) : { season, fields: {} };
  assert.equal(preview.season, season, "前瞻赛季不匹配");
  const official = projectEvidence(evidence, season);
  const rows = compareFields(projectSnapshot(snapshot), preview.fields, official);
  const folder = path.join(outputRoot, season + "-review");
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "review.json");
  const inputPaths = [values.evidence, values.preview, ...(values.input ?? [])].filter(Boolean);
  for (const target of values.evidence ? [file] : [file, path.join(folder, "evidence.json")]) {
    assert.ok(!inputPaths.some(input => path.relative(input, target) === ""), "输出不可覆盖输入 " + target);
  }
  if (!values.evidence) writeFileSync(path.join(folder, "evidence.json"), JSON.stringify(evidence) + "\n", "utf8");
  const skills = byId(snapshot.skills);
  const restrictions = snapshot.spirits.filter(row => row.rankedBannedSkillIds?.length)
    .map(row => ({ name: row.fullName, id: row.id, banned: row.rankedBannedSkillIds.map(id =>
      ({ id, name: skills.get(id).name, gameId: game(skills.get(id)) })) }));
  const localOnly = [...snapshot.spirits, ...snapshot.skills].filter(row => game(row) == null)
    .map(row => ({ id: row.id, name: row.fullName ?? row.name }));
  const counts = Object.fromEntries([...new Set(rows.map(row => row.status))].map(key =>
    [key, rows.filter(row => row.status === key).length]));
  writeFileSync(file, JSON.stringify({ season, sourceRevision, sources: evidence.sources, counts,
    requiresRankedReview: restrictions, localOnly, rows }, null, 2) + "\n", "utf8");
  console.log(JSON.stringify({ file, counts, status: "review-required" }));
  if (counts.conflict || counts.missing) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
