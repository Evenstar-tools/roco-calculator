import { flashChoices } from "../domain/s6-turn.js";

// 仅允许已接入的对战字段。回合记录参与分享、撤销与本地会话，不写入队伍和配置库。
export function isValidS6Turn(turn) {
  if (!turn || typeof turn !== "object" || Array.isArray(turn)) return false;
  return Object.entries(turn).every(([key, value]) => {
    const count = Number.isSafeInteger(value) && value >= 0;
    switch (key) {
      case "energy": return value === null || (count && value <= 10);
      case "deltaEnergy": return Number.isSafeInteger(value);
      case "flash": return value === "" || flashChoices.includes(value);
      case "firstAction": return typeof value === "boolean";
      case "nextExtra": case "costUp": return count && value <= 99;
      case "fin": return typeof value === "boolean";
      case "grounded": return count && value <= 3;
      case "fieldShield": return value === null || ["current", "extend", "next"].includes(value);
      case "anger": return value === null || (value && typeof value === "object" &&
        Object.keys(value).every(field => ["turns", "skillId"].includes(field)) &&
        [1, 2, 3].includes(value.turns) && typeof value.skillId === "string");
      case "spent": return count && value < 10;
      case "poisonApplications": return count && value <= 99;
      case "poisonLoss": return count && value <= 9999;
      case "flowerFirst": return typeof value === "boolean";
      case "flowerPoison": return count && value <= 99;
      case "venomExhausted": return typeof value === "boolean";
      case "ban": return count && value <= 3;
      case "discount": case "donations": case "moe": return count;
      case "egg": case "web": case "barrel": case "tailwind": case "leave": case "quench": return typeof value === "boolean";
      case "burnTarget": return value === "holder" || value === "user";
      case "future": return Array.isArray(value) && value.every(n => n === 1 || n === 2);
      case "interrupted": return value === null || (typeof value === "object" &&
        Object.keys(value).length === 3 && typeof value.skillId === "string" && value.skillId.length > 0 &&
        Number.isInteger(value.index) && value.index >= 0 &&
        (value.mode === "single" ? value.index === 0 : value.mode === "four" && value.index < 7));
      case "steps": return Array.isArray(value) && new Set(value).size === value.length &&
        value.every(id => typeof id === "string" && id.length > 0);
      default: return false;
    }
  });
}
