// Live Restore: a Box's own disk snapshot goes back onto it in place.

import assert from "node:assert/strict";
import { test } from "node:test";
import { restoreSnapshot } from "../../src/server/api.ts";
import { run, tryIt } from "../../src/server/on-box.ts";
import { cubicle, liveLabels, liveRun, runner } from "./live.ts";

// live.ts deletes this run's Boxes and its snapshots, named liveRun, when the file ends.
test("given a disk snapshot of a running Box, Restore brings back a file deleted since, and the Box runs", async (t) => {
	const marker = "/home/cubicle/before-change";
	const commandLimitSeconds = 30;
	const box = await cubicle.boxes.create({ size: "small", baseImage: "debian-cloud", labels: liveLabels });
	await run(runner, box.id, ["touch", marker], commandLimitSeconds);
	const snapshot = await cubicle.boxes.snapshot(box.id, liveRun, { includeMemory: false });
	await run(runner, box.id, ["rm", marker], commandLimitSeconds);
	const restoredAt = Date.now();

	const restored = await restoreSnapshot(cubicle, box.id, snapshot.id);
	t.diagnostic(`restore took ${Date.now() - restoredAt} ms`);
	const markerBack = await tryIt(runner, box.id, `test -f ${marker}`);

	assert.deepEqual({ state: restored.state, exitCode: markerBack.exitCode }, { state: "running", exitCode: 0 });
});
