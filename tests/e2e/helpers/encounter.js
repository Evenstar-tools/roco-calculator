import { readFileSync } from "node:fs";
import { cnSeasonAdapter } from "../../../scripts/cn-season.mjs";
import { readPreviewReleasePin } from "../../../scripts/build-preview-release.mjs";

export const formalCnSeason = cnSeasonAdapter(readPreviewReleasePin(process.cwd())).seasonId;

// Read the formal artifact, never the selected appearance or /pre/ data.
export function expectsRetiredEncounter() {
  return JSON.parse(readFileSync("dist/client/data/runtime.json", "utf8")).meta.seasonId !== "S5";
}
