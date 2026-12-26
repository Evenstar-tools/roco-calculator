import { readFileSync } from "node:fs";

// Read the formal artifact, never the selected appearance or /pre/ data.
export function expectsRetiredEncounter() {
  return JSON.parse(readFileSync("dist/client/data/runtime.json", "utf8")).meta.seasonId !== "S5";
}
