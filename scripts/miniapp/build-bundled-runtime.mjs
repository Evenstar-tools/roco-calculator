import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { loadMiniappReleaseData } from "./release-source.mjs";
import { buildCommonSpiritConfig } from "./build-common-spirit-config.mjs";

const scriptPath = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(scriptPath), "../..");
const outputPath = path.join(
  projectRoot,
  "miniapp/src/data/bundled-runtime.json",
);
const compressedOutputPath = path.join(
  projectRoot,
  "miniapp/src/data/bundled-runtime.payload.js",
);
const PUBLIC_SITE_ORIGIN = "https://rococalc.top";
const LOCAL_ASSET_PATTERN = /^\/assets\/(?:skills|spirits)\/[a-zA-Z0-9_./-]+\.(?:png|webp|jpe?g)$/u;

function miniappSkillIconUrl(value) {
  return typeof value === "string" && LOCAL_ASSET_PATTERN.test(value) && !value.includes("..")
    ? `${PUBLIC_SITE_ORIGIN}${value}`
    : value;
}

function displayedChangeInfo(changeInfo) {
  if (!changeInfo) return undefined;
  // EntityChangeHint renders the selected patch and its items, never the Web
  // history timeline. Keep current details; omit only the unrendered archive.
  const { history: _history, ...displayed } = changeInfo;
  return displayed;
}

const { runtime, presets, source, sourceRevision } = await loadMiniappReleaseData({ root: projectRoot });
const manifest = JSON.parse(readFileSync(path.join(source, "public/assets/spirits/manifest.json"), "utf8"));
const imageUrls = new Map(
  (manifest.assets ?? []).map((asset) => [asset.id, asset.sourceUrl]),
);

const spirits = runtime.spirits.map((spirit) => {
  const localImage = spirit.asset?.localUrl ?? spirit.imageUrl;
  // WeChat/Android image cannot rely on Web's SVG silhouette. Keep the native
  // missing-portrait fallback for explicitly incomplete catalog entries.
  const imageUrl = localImage?.endsWith(".svg") ? undefined
    : miniappSkillIconUrl(localImage) ?? imageUrls.get(spirit.id);
  const isPreviewEntry = spirit.changeInfo?.isNew === true &&
    spirit.changeInfo?.patch?.status === "preview" ||
    Boolean(spirit.previewIdentity && spirit.calculationStatus?.startsWith("pending-"));
  if (!isPreviewEntry && !/^https:\/\//u.test(imageUrl ?? "")) {
    throw new Error(`精灵 ${spirit.id} 缺少可用的 HTTPS 图片地址`);
  }
  const raceStats = spirit.raceStats
    ? {
        hp: spirit.raceStats.hp,
        speed: spirit.raceStats.speed,
        physicalAttack: spirit.raceStats.physicalAttack,
        magicalAttack: spirit.raceStats.magicalAttack,
        physicalDefense: spirit.raceStats.physicalDefense,
        magicalDefense: spirit.raceStats.magicalDefense,
      }
    : null;
  return {
    id: spirit.id,
    baseName: spirit.baseName,
    variantName: spirit.variantName,
    fullName: spirit.fullName,
    dexNo: spirit.dexNo,
    stage: spirit.stage,
    introducedSeason: spirit.introducedSeason,
    formerNames: spirit.formerNames,
    sourceCategory: spirit.sourceCategory,
    source: spirit.source,
    ...(spirit.formRole ? { formRole: spirit.formRole } : {}),
    ...(spirit.formRoleEvidence ? { formRoleEvidence: spirit.formRoleEvidence } : {}),
    ...(spirit.evolutionFamilyId ? { evolutionFamilyId: spirit.evolutionFamilyId } : {}),
    ...(spirit.rankedBannedSkillIds ? { rankedBannedSkillIds: spirit.rankedBannedSkillIds } : {}),
    ...(spirit.catalogAvailable === false ? { catalogAvailable: false } : {}),
    ...(spirit.provenance?.nrc?.id ? { provenance: { nrc: { id: spirit.provenance.nrc.id } } } : {}),
    searchText: spirit.searchText,
    types: spirit.types,
    raceStats,
    calculationStatus: spirit.calculationStatus,
    ...(spirit.previewIdentity ? { previewIdentity: spirit.previewIdentity } : {}),
    ...(spirit.previewDefaults
      ? {
          previewDefaults: spirit.previewDefaults,
        }
      : {}),
    traitIds: spirit.traitIds,
    traitName: spirit.traitName,
    traitDescription: spirit.traitDescription,
    evolutionChainIds: spirit.evolutionChainIds,
    initials: spirit.initials,
    pinyin: spirit.pinyin,
    ...(Array.isArray(spirit.aliases) && spirit.aliases.length > 0
      ? { aliases: spirit.aliases }
      : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(spirit.changeInfo ? { changeInfo: displayedChangeInfo(spirit.changeInfo) } : {}),
  };
});

const skills = runtime.skills.map((skill) => {
  const iconUrl = miniappSkillIconUrl(skill.iconUrl);
  return {
    ...skill,
    ...(skill.changeInfo ? { changeInfo: displayedChangeInfo(skill.changeInfo) } : {}),
    ...(iconUrl ? { iconUrl } : {}),
    searchText: String(skill.searchText ?? "")
      .split("|")
      .slice(-2)
      .join("|"),
  };
});

const skillIndexById = new Map(
  skills.map((skill, index) => [skill.id, index]),
);
const learnsetBySpiritId = new Map(
  runtime.learnsets.map((learnset) => [learnset.spiritId, learnset]),
);
function skillIdsToIndexes(skillIds) {
  return skillIds.map((skillId) => {
    const skillIndex = skillIndexById.get(skillId);
    if (skillIndex == null) {
      throw new Error(`技能表引用不存在的技能 ${skillId}`);
    }
    return skillIndex;
  });
}

const learnsetSkillIndexes = spirits.map((spirit) => {
  const learnset = learnsetBySpiritId.get(spirit.id);
  if (!learnset) throw new Error(`精灵 ${spirit.id} 缺少技能表`);
  return skillIdsToIndexes(learnset.skillIds);
});
const defaultSkillIndexes = Object.fromEntries(
  spirits.flatMap((spirit, spiritIndex) => {
    const defaultSkillIds = learnsetBySpiritId.get(spirit.id)?.defaultSkillIds;
    return Array.isArray(defaultSkillIds)
      ? [[spiritIndex, skillIdsToIndexes(defaultSkillIds)]]
      : [];
  }),
);
const learnsetMetadata = Object.fromEntries(spirits.flatMap((spirit, index) => {
  const { spiritId: _spiritId, skillIds: _skillIds, defaultSkillIds: _defaults,
    bloodlineSkillIds, acquisitions, ...metadata } = learnsetBySpiritId.get(spirit.id);
  // Use the same validated skill table for source annotations as the learnset.
  if (bloodlineSkillIds) metadata.bloodlineIndexes = skillIdsToIndexes(bloodlineSkillIds);
  if (acquisitions) metadata.acquisitionPairs = Object.entries(acquisitions)
    .map(([id, methods]) => [skillIdsToIndexes([id])[0], methods]);
  return Object.keys(metadata).length ? [[index, metadata]] : [];
}));

const { learnsets: _learnsets, ...runtimeWithoutLearnsets } = runtime;

const bundledRuntime = {
  ...runtimeWithoutLearnsets,
  meta: { ...runtime.meta, miniappSourceRevision: sourceRevision },
  ...(Object.keys(defaultSkillIndexes).length > 0 ? { defaultSkillIndexes } : {}),
  ...(Object.keys(learnsetMetadata).length > 0 ? { learnsetMetadata } : {}),
  learnsetSkillIndexes,
  skills,
  spirits,
};

// Repeated IDs, paths and rule text can be farther apart than DEFLATE's
// window. Work on JSON string tokens only, preserving keys, order and escapes.
function packRuntime(json) {
  const token = /"(?:[^"\\]|\\.)*"/g;
  const counts = new Map();
  for (const [value] of json.matchAll(token)) {
    if (value.length >= 8) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const strings = [];
  const body = json.replace(token, (value) => {
    const count = counts.get(value);
    if (typeof count === "string") return count;
    if (!(count > 1)) return value;
    // Raw control characters cannot occur in JSON.stringify output.
    const ref = "\x01" + strings.length.toString(36) + ";";
    strings.push(value);
    counts.set(value, ref);
    return ref;
  });
  return strings.length ? "\x01" + strings.join("\n") + "\n\n" + body : json;
}

const output = `${JSON.stringify(bundledRuntime)}\n`;
writeFileSync(outputPath, output, "utf8");
const compressedOutput = `export default ${JSON.stringify(
  deflateRawSync(Buffer.from(packRuntime(output.trim()), "utf8"), { level: 9 }).toString(
    "base64",
  ),
)};\n`;
writeFileSync(compressedOutputPath, compressedOutput, "utf8");
// The tools subpackage reads this exact runtime. Rebuild its history and
// learnsets on a pin change, after the new compressed runtime is on disk.
const catalog = path.join(projectRoot, "miniapp/src/tools/models/catalog.payload.js");
const catalogHeader = "// Generated by miniapp/scripts/build-tools-catalog.mjs from CN Web ";
if (!existsSync(catalog) || !readFileSync(catalog, "utf8").startsWith(catalogHeader + sourceRevision)) {
  execFileSync(process.execPath, [path.join(projectRoot, "miniapp/scripts/build-tools-catalog.mjs")], {
    cwd: projectRoot, input: JSON.stringify(runtime), stdio: ["pipe", "inherit", "inherit"], windowsHide: true,
  });
}
await buildCommonSpiritConfig(presets, path.join(projectRoot, "miniapp/src/data/common-spirit-config.json"));
process.stdout.write(
  `Built bundled miniapp runtime with ${spirits.length} portraits (${Buffer.byteLength(output)} raw bytes, ${Buffer.byteLength(compressedOutput)} compressed bytes).\n`,
);
