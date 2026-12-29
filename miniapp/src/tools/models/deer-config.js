import { applyDeerPreset, DEFENSE_TEMPLATES } from "./deer.js";
import { chooseDefaultSkillIds } from "../../shared/domain/skill-loadout.js";

export function switchSpirit(snapshot, setup, sideKey, spirit) {
  const four = chooseDefaultSkillIds(snapshot, spirit.id);
  const state = setup.state;
  const directions = {};
  for (const [key, direction] of Object.entries(state.directions)) {
    const role = (key === "forward") === (sideKey === "attacker") ? "attackerTrait" : "defenderTrait";
    directions[key] = { ...direction, context: Object.fromEntries(Object.entries(direction.context).filter(([id]) => !id.startsWith(role))) };
  }
  const preset = sideKey === "attacker"
    ? { nature: spirit.fullName === "爵士鹿" ? "adamant" : "cheerful", displayIvs: { hp: 60, physicalAttack: 60, speed: 60 } }
    : DEFENSE_TEMPLATES.find(t => t.id === setup.defenseTemplate) ?? DEFENSE_TEMPLATES[1];
  const side = applyDeerPreset({
    ...state.sides[sideKey], spiritId: spirit.id, traitValues: {}, acquiredTraitIds: [], acquiredTraitValues: {},
    ignoreTraits: false, skills: { four, single: four[0] ?? null },
  }, preset);
  return { ...setup, ...(sideKey === "defender" ? { defenseTemplate: preset.id } : {}),
    state: { ...state, directions, sides: { ...state.sides, [sideKey]: side } } };
}
