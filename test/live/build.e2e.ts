// Live project build: octocat/Hello-World gives a disk-only snapshot, and the builder Box is gone.
// Setup runs in its own unit on the builder, and the build log is that unit's journal.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProjectBuild } from "../../src/contract.ts";
import { buildProject } from "../../src/server/project.ts";
import { cubicle, liveLabels as labels, liveBoxes, liveRun, liveSnapshots, runner } from "./live.ts";

test("given octocat/Hello-World, a build ends ready with this run's snapshot, disk only, and no builder left", async () => {
	const helloWorld = { repo: "octocat/Hello-World", branch: "master", size: "small", image: "debian-cloud" } as const;
	const build: ProjectBuild = { phase: "making", id: liveRun, builder: "", snapshot: "", log: "" };
	const saved = { build, snapshot: "" };
	const save = async (next: ProjectBuild, newSnapshot = saved.snapshot) => {
		Object.assign(saved, { build: next, snapshot: newSnapshot });
	};

	// live.ts deletes this run's Boxes and snapshots when the file ends.
	await buildProject({
		client: cubicle,
		runner,
		project: helloWorld,
		build,
		snapshot: "",
		save,
		labels,
		name: liveRun,
	});
	const snapshots = await liveSnapshots();

	assert.equal(saved.build.phase, "ready", saved.build.log);
	// The journal keeps the clone's stderr and the script's stdout in the order they were printed.
	assert.match(saved.build.log, /Cloning into '\/home\/cubicle\/repo'\.\.\.\nHead: \w+\n/);
	assert.deepEqual(
		snapshots.map(({ id, memorySaved }) => ({ id, memorySaved })),
		[{ id: saved.snapshot, memorySaved: false }],
	);
	assert.deepEqual(await liveBoxes(), []);
});
