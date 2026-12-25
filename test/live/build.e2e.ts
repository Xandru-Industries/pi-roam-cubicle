// Live project build: octocat/Hello-World gives a disk-only snapshot, and the builder Box is gone. A later build whose
// .agents/setup exits 1 ends Setup failed and keeps that snapshot.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import type { ProjectBuild } from "../../src/contract.ts";
import { buildProject } from "../../src/server/project.ts";
import { cubicle, liveLabels as labels, liveBoxes, liveKey, liveRun, liveSnapshots } from "./live.ts";

const helloWorld = { repo: "octocat/Hello-World", branch: "master", size: "small", image: "debian-cloud" } as const;

/** A build starting at `id`, and what it saves: its phase and the snapshot chat Boxes use. */
function newBuild({ id, snapshot }: { id: string; snapshot: string }) {
	const build: ProjectBuild = { phase: "making", id, builder: "", snapshot: "", log: "" };
	const saved = { build, snapshot };
	const save = async (next: ProjectBuild, newSnapshot = saved.snapshot) => {
		Object.assign(saved, { build: next, snapshot: newSnapshot });
	};
	return { build, snapshot, saved, save };
}

// Hello World has no .agents/setup, so this one, written after the clone, stands in for a repo whose setup fails.
const failingSetup = `mkdir -p .agents && printf '#!/bin/sh\\necho "setup fails on purpose"\\nexit 1\\n' > .agents/setup
if [ -e .agents/setup ]`;

/** A second live client whose commands get `failingSetup` in the build's clone script; every other call is unchanged. */
const failingClient = new Cubicle(liveKey);
const exec = failingClient.boxes.exec.bind(failingClient.boxes);
failingClient.boxes.exec = (box, argv, options) =>
	exec(
		box,
		argv.map((arg) => arg.replace("if [ -e .agents/setup ]", failingSetup)),
		options,
	);

// The first build's snapshot, which the failing build must keep.
let readySnapshot = "";

test("given octocat/Hello-World, a build ends ready with this run's snapshot, disk only, and no builder left", async () => {
	const { saved, ...job } = newBuild({ id: liveRun, snapshot: "" });

	// live.ts deletes this run's Boxes and snapshots when the file ends.
	await buildProject({ client: cubicle, project: helloWorld, ...job, labels, name: liveRun });
	const snapshots = await liveSnapshots();
	readySnapshot = saved.snapshot;

	assert.equal(saved.build.phase, "ready", saved.build.log);
	assert.deepEqual(
		snapshots.map(({ id, memorySaved }) => ({ id, memorySaved })),
		[{ id: saved.snapshot, memorySaved: false }],
	);
	assert.deepEqual(await liveBoxes(), []);
});

test("given a ready build, a build whose .agents/setup exits 1 ends Setup failed with its log and keeps the ready snapshot", async () => {
	const { saved, ...job } = newBuild({ id: `${liveRun}-failing`, snapshot: readySnapshot });

	await buildProject({ client: failingClient, project: helloWorld, ...job, labels, name: liveRun });

	assert.equal(saved.build.phase, "setupFailed", saved.build.log);
	// The log holds the setup's stdout, then its stderr (git's clone lines), then why the build stopped.
	assert.match(saved.build.log, /^setup fails on purpose\n[\s\S]*Setup exited with code 1\.$/);
	assert.equal(saved.snapshot, readySnapshot);
	assert.deepEqual(
		(await liveSnapshots()).map(({ id }) => id),
		[readySnapshot],
	);
	assert.deepEqual(await liveBoxes(), []);
});
