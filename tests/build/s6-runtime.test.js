// @vitest-environment node
import { expect, test } from "vitest";
import { buildS6Runtime } from "../../scripts/s6-announcement.mjs";
import { packS5RuntimeRelations, restoreS5RuntimeRelations } from "../../src/data/s5-runtime-relations.js";

test("S6 压缩学习途径后所有形态、历史、预设与原数据一致，不串改同族技能", async () => {
  const runtime = await buildS6Runtime();
  const wire = JSON.stringify(packS5RuntimeRelations(runtime));
  expect(Buffer.byteLength(wire)).toBeLessThan(2.5 * 1024 * 1024);
  const packed = JSON.parse(wire);
  const restored = restoreS5RuntimeRelations(packed);
  expect(restored).toEqual(JSON.parse(JSON.stringify(runtime)));
  const repeated = packed.learnsets.findIndex((p, i, pools) =>
    p.acquisitions != null && pools.findIndex(q => q.acquisitions === p.acquisitions) < i);
  expect(repeated).toBeGreaterThanOrEqual(0);
  const first = packed.learnsets.findIndex(p => p.acquisitions === packed.learnsets[repeated].acquisitions);
  expect(restored.learnsets[first].acquisitions).not.toBe(restored.learnsets[repeated].acquisitions);
  packed.learnsets[first].acquisitions = -1;
  expect(() => restoreS5RuntimeRelations(packed)).toThrow("学习途径");
}, 30000);
