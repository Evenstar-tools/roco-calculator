import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

export const SHARED_SOURCE_MANIFEST_PATH =
  "scripts/miniapp/shared-source-manifest.mjs";

const MANIFEST_START = "/* SHARED_SOURCE_MANIFEST_START\n";
const MANIFEST_END = "\nSHARED_SOURCE_MANIFEST_END */";
const MANIFEST_SOURCE = `/* SHARED_SOURCE_MANIFEST_START
{
  "shared": [
    "src/data/form-role-manifest-v1.js",
    "src/features/team-ability/domain/durability.js",
    "src/features/team-ability/domain/ranking-tools.js",
    "src/features/team-ability/domain/durability-ranking.js",
    "src/features/team-ability/domain/spirit-form-role.js",
    "src/features/team-ability/domain/speed-targets.js",
    "src/features/team-ability/domain/ranking-cosmetics.js",
    "src/features/team-ability/domain/speed-modifiers.js",
    "src/features/team-ability/domain/ranking-levels.js",
    "src/domain/beast-flower-bloodline.js",
    "src/domain/baron-greed.js",
    "src/domain/battle-form.js",
    "src/domain/battle-level.js",
    "src/domain/s5-preview-traits.js",
    "src/domain/s6-buffs.js",
    "src/domain/s6-burn-lifesteal.js",
    "src/domain/s6-card-traits.js",
    "src/domain/s6-dispel.js",
    "src/domain/s6-poison.js",
    "src/domain/s6-status-skills.js",
    "src/domain/s6-tiger.js",
    "src/domain/s6-turn.js",
    "src/state/pvp-defaults.js",
    "src/state/s6-defense-use.js",
    "src/state/s6-turn-storage.js",
    "src/state/s6-turn.js",
    "src/domain/spirit-discovery.js",
    "src/domain/season-rules.js",
    "src/domain/attack-stages.js",
    "src/features/s5-preview/calculation-guard.js",
    "src/features/s5-preview/settlement.js",
    "src/features/s5-preview/turn-end.js",
    "src/features/s5-preview/energy-use.js",
    "src/features/s5-preview/cost-discount-use.js",
    "src/features/s5-preview/turn-end-inputs.js",
    "src/features/s5-preview/level-input-migration.js",
    "src/features/s5-preview/charge-input-migration.js",
    "src/features/s5-preview/energy-input-migration.js",
    "src/features/s5-preview/dice-input-migration.js",
    "src/features/s5-preview/family-trait-identity.js",
    "src/features/s5-preview/mechanics.js",
    "src/domain/bloodline-magic.js",
    "src/domain/calculate.js",
    "src/domain/server-environment.js",
    "src/domain/calculator-view-model.js",
    "src/domain/choice-skill-sequence.js",
    "src/domain/clown-trick.js",
    "src/domain/constants.js",
    "src/domain/contract-shape.js",
    "src/domain/damage.js",
    "src/domain/effective-traits.js",
    "src/domain/skill-damage-ranking.js",
    "src/domain/starfall-thresholds.js",
    "src/features/damage-comparison/useDamageComparison.js",
    "src/state/damage-comparison.js",
    "src/state/starfall-thresholds.js",
    "src/domain/fair-pigeon.js",
    "src/domain/gain-provenance.js",
    "src/domain/skill-gain-summary.js",
    "src/domain/marks.js",
    "src/domain/moon-memory.js",
    "src/domain/moon-memory-trait-options.js",
    "src/domain/natures.js",
    "src/domain/negative-status-rules.js",
    "src/domain/negative-status-context.js",
    "src/domain/negative-status.js",
    "src/domain/power-override.js",
    "src/domain/refraction.js",
    "src/domain/result-presentation.js",
    "src/domain/skill-effects.js",
    "src/domain/skill-loadout.js",
    "src/domain/skill-presentation.js",
    "src/domain/skill-result/calculate-skill-result.js",
    "src/domain/skill-result/direct-trait-damage.js",
    "src/domain/skill-result/direction.js",
    "src/domain/skill-result/loadout.js",
    "src/domain/skill-result/numeric.js",
    "src/domain/skill-result/results.js",
    "src/domain/skill-result/starfall.js",
    "src/domain/skill-result/status-skill.js",
    "src/domain/skill-rules.js",
    "src/domain/skill-slot-capacity.js",
    "src/domain/snapshot-indexes.js",
    "src/domain/skill-status-effects.js",
    "src/domain/stat.js",
    "src/domain/trait-effects.js",
    "src/domain/trait-hit-count.js",
    "src/domain/trait-runtime.js",
    "src/domain/trait-damage.js",
    "src/domain/traits.js",
    "src/domain/team-type-analysis.js",
    "src/domain/trigger-controls.js",
    "src/domain/type-chart.js",
    "src/domain/wing-extension.js",
    "src/state/defaults.js",
    "src/state/battle-activation.js",
    "src/state/calculator-session.js",
    "src/state/share-input.js",
    "src/state/reducer.js",
    "src/state/weather.js",
    "src/state/spirit-configs.js",
    "src/state/storage-namespace.js",
    "src/state/server-storage.js",
    "src/state/trigger-context.js",
    "src/state/trait-values.js"
  ],
  "webOnly": [
    "src/domain/element-colors.js"
  ]
}
SHARED_SOURCE_MANIFEST_END */`;

export function parseManifestSource(source) {
  const start = source.indexOf(MANIFEST_START);
  const end = source.indexOf(MANIFEST_END, start + MANIFEST_START.length);
  if (start < 0 || end < 0) {
    const legacy = source.match(
      /export const SHARED_SOURCE_MANIFEST = Object\.freeze\(\{\s*shared: Object\.freeze\(\[([\s\S]*?)\]\),\s*webOnly: Object\.freeze\(\[([\s\S]*?)\]\),\s*\}\);/u,
    );
    if (!legacy) {
      throw new Error("Shared source manifest markers are missing");
    }
    const parseLegacyArray = (entries) =>
      JSON.parse(`[${entries.replace(/,\s*$/u, "")}]`);
    return normalizeManifest({
      shared: parseLegacyArray(legacy[1]),
      webOnly: parseLegacyArray(legacy[2]),
    });
  }
  return normalizeManifest(
    JSON.parse(source.slice(start + MANIFEST_START.length, end)),
  );
}

const parsedManifest = parseManifestSource(MANIFEST_SOURCE);

export const SHARED_SOURCE_MANIFEST = Object.freeze({
  shared: Object.freeze(parsedManifest.shared),
  webOnly: Object.freeze(parsedManifest.webOnly),
});

export function mirrorPathFor(sourcePath) {
  assertSafeSourcePath(sourcePath);
  return `miniapp/src/shared/${sourcePath.replace(/^src\//, "")}`;
}

export function assertSafeSourcePath(sourcePath) {
  if (
    typeof sourcePath !== "string" ||
    !sourcePath.startsWith("src/") ||
    path.posix.isAbsolute(sourcePath) ||
    sourcePath.split("/").includes("..") ||
    sourcePath.includes("\\")
  ) {
    throw new Error(`Unsafe shared source path: ${String(sourcePath)}`);
  }
}

export function normalizeManifest(manifest = SHARED_SOURCE_MANIFEST) {
  const shared = [...(manifest.shared ?? [])];
  const webOnly = [...(manifest.webOnly ?? [])];
  for (const sourcePath of [...shared, ...webOnly]) {
    assertSafeSourcePath(sourcePath);
  }
  return { shared, webOnly };
}

function listDomainFilesRecursively(repositoryRoot, relative = "src/domain") {
  const absolute = path.join(repositoryRoot, relative);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const child = `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      return listDomainFilesRecursively(repositoryRoot, child);
    }
    return entry.name.endsWith(".js") ? [child] : [];
  });
}

export function getManifestCoverage({
  actualDomain,
  hasSource,
  manifest = SHARED_SOURCE_MANIFEST,
  repositoryRoot = process.cwd(),
} = {}) {
  const { shared, webOnly } = normalizeManifest(manifest);
  const domainFiles =
    actualDomain ?? listDomainFilesRecursively(repositoryRoot).sort();
  const sourceExists = hasSource ?? ((sourcePath) =>
    existsSync(path.join(repositoryRoot, sourcePath)));
  const allClassified = [...shared, ...webOnly];
  const counts = new Map();
  for (const sourcePath of allClassified) {
    counts.set(sourcePath, (counts.get(sourcePath) ?? 0) + 1);
  }
  const duplicates = [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([sourcePath]) => sourcePath)
    .sort();
  const classifiedDomain = new Set(
    allClassified.filter((sourcePath) => sourcePath.startsWith("src/domain/")),
  );
  const actualSet = new Set(domainFiles);

  return {
    duplicates,
    missing: allClassified
      .filter((sourcePath) =>
        sourcePath.startsWith("src/domain/")
          ? !actualSet.has(sourcePath)
          : !sourceExists(sourcePath),
      )
      .sort(),
    unclassified: domainFiles
      .filter((sourcePath) => !classifiedDomain.has(sourcePath))
      .sort(),
  };
}
