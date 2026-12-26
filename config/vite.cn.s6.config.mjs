import { createCnConfig } from "./vite.cn.config.mjs";
import { buildS6Runtime, buildS6Snapshot } from "../scripts/s6-announcement.mjs";

export default createCnConfig({
  seasonId: "S6", snapshotLoader: buildS6Snapshot, loadRuntime: buildS6Runtime,
});
