import { gainSourcesFor } from "./gain-provenance.js";

const isBurnGain = source => source.kind === "trait" && source.id === "s6-burn-lifesteal";
const lifeGains = overrides => gainSourcesFor(overrides, "lifestealPercent", overrides.lifestealPercent);

export function burnDecayLayers(overrides) {
  return lifeGains(overrides).find(isBurnGain)?.count ?? 0;
}

// 仅替换血与火之诗贡献，保留技能和其他加成。驱散后读取现有增益，避免旧计数重新加回。
export function withBurnDecay(overrides, count) {
  const sources = lifeGains(overrides).filter(source => !isBurnGain(source));
  if (count) sources.push({ kind: "trait", id: "s6-burn-lifesteal", name: "血与火之诗", count, amount: 20 * count });
  const value = sources.reduce((sum, source) => sum + source.amount, 0);
  return { ...overrides, lifestealPercent: value, gainSources: { ...overrides.gainSources, lifestealPercent: { value, sources } } };
}
