// The project build: a builder Box clones and sets up the repo, its disk becomes the snapshot, and the builder goes.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import type { ProjectBuild } from "../src/contract.ts";
import { type BuildJob, buildProject } from "../src/server/project.ts";
import { type FakeBox, type FakeSnapshot, fakeCubicle } from "./fake-cubicle.ts";

const org = "acme";
const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: ["boxes:exec"] };
const helloWorld = { repo: "octocat/Hello-World", branch: "master", size: "small", image: "debian-cloud" } as const;
const snapshotName = "pi-roam-hello-world";
const buildId = "build-1";
const notBuilt: ProjectBuild = { phase: "idle", id: "", builder: "", snapshot: "", log: "" };
// Polls and retries every 10 ms, so a refused delete doesn't wait the build's 4 s.
const fastMs = 10;

const previous: FakeSnapshot = { id: "snapshot-before", name: snapshotName, includeMemory: false };

let cubicle: Awaited<ReturnType<typeof fakeCubicle>> | undefined;
afterEach(() => cubicle?.close());

type FakeSetup = Omit<Parameters<typeof fakeCubicle>[0], "connection">;
type BuildSetup = { build: ProjectBuild; snapshot?: string } & Pick<BuildJob, "prepare"> & FakeSetup;

/** Runs Hello World's `build` against a fake holding the rest of the setup; returns the fake and what was saved. */
async function built({ build, snapshot = "", prepare, ...fake }: BuildSetup) {
	cubicle = await fakeCubicle({ connection, ...fake });
	const client = new Cubicle({ apiUrl: cubicle.url, apiKey: cubicle.apiKey, org, pollIntervalMs: fastMs });
	const saved = { build, snapshot };
	const save = async (next: ProjectBuild, newSnapshot = saved.snapshot) => {
		Object.assign(saved, { build: next, snapshot: newSnapshot });
	};

	const project = helloWorld;
	const labelsAndName = { labels: {}, name: snapshotName };
	await buildProject({ client, project, build, snapshot, save, prepare, ...labelsAndName, retryMs: fastMs });
	return { fake: cubicle, saved };
}

test("given a new build whose builder delete is refused twice while uploading, it ends ready on a new disk-only snapshot with the builder and old snapshot gone", async () => {
	const { fake, saved } = await built({
		build: { ...notBuilt, phase: "making", id: buildId },
		snapshot: previous.id,
		snapshots: [previous],
		deletesRefusedWhileUploading: 2,
	});

	assert.equal(fake.made.length, 1);
	assert.deepEqual(fake.commands[0]?.slice(-2), [helloWorld.repo, helloWorld.branch]);
	assert.deepEqual(fake.boxes, []);
	assert.deepEqual(fake.snapshots, [{ id: saved.snapshot, name: snapshotName, includeMemory: false }]);
	assert.equal(saved.build.phase, "ready");
});

test("given a build cut off after setup, the rerun makes no Box, runs nothing and snapshots the same builder", async () => {
	// A UUID, since the SDK reads any other reference as a Box name in the org.
	const builder: FakeBox = {
		id: "11111111-1111-4111-8111-111111111111",
		name: "builder",
		size: "small",
		state: "running",
	};
	const cutOffAfterSetup: ProjectBuild = { ...notBuilt, phase: "snapshotting", id: buildId, builder: builder.id };
	const { fake, saved } = await built({ build: cutOffAfterSetup, boxes: [builder] });

	assert.deepEqual({ made: fake.made, commands: fake.commands }, { made: [], commands: [] });
	assert.deepEqual(fake.boxes, []);
	assert.deepEqual(fake.snapshots, [{ id: saved.snapshot, name: snapshotName, includeMemory: false }]);
	assert.equal(saved.build.phase, "ready");
});

test("given a prepare step, such as the git token's hand-off, it readies the builder before the clone runs", async () => {
	const prepared: { builder: string; commandsBefore?: number }[] = [];
	const prepare = async (builder: string) => void prepared.push({ builder, commandsBefore: cubicle?.commands.length });
	const { fake } = await built({ build: { ...notBuilt, phase: "making", id: buildId }, prepare });

	assert.deepEqual(prepared, [{ builder: fake.made[0]?.id, commandsBefore: 0 }]);
	assert.deepEqual(fake.commands[0]?.slice(-2), [helloWorld.repo, helloWorld.branch]);
});

test("given a build whose setup passes, the builder installs the resume unit before its snapshot", async () => {
	const { fake, saved } = await built({ build: { ...notBuilt, phase: "making", id: buildId } });

	const [clone, resumeInstall] = fake.commands;
	assert.deepEqual(clone?.slice(-2), [helloWorld.repo, helloWorld.branch]);
	assert.match(resumeInstall?.join(" ") ?? "", /systemctl enable cubicle-pi-resume\.service/);
	assert.match(resumeInstall?.join(" ") ?? "", /ExecStart=\/home\/cubicle\/repo\/\.agents\/resume/);
	assert.equal(saved.build.phase, "ready");
});

test("given a repo with .amp/services.yaml, the builder enables its services and the log names what was skipped", async () => {
	const servicesFile = "services:\n  web:\n    command: npm run dev\n    review: false\n";
	const stdoutOf = (argv: string[]) => (argv.join(" ").includes("|| cat ") ? servicesFile : "");
	const { fake, saved } = await built({ build: { ...notBuilt, phase: "making", id: buildId }, stdoutOf });

	const servicesInstall = fake.commands.at(-1)?.join(" ") ?? "";
	assert.match(servicesInstall, /systemctl enable \$units/);
	assert.match(servicesInstall, /ExecStart=\/etc\/cubicle-pi\/svc\/web\.sh/);
	assert.match(saved.build.log, /Services from \.amp\/services\.yaml: web\.\nSkipped web: review\.\n$/);
});

test("given .agents/setup exits 1, the build ends Setup failed with its log, the builder gone and the previous snapshot kept", async () => {
	const setupOutput = "npm ERR! missing script: setup\n";
	const setupExitsOne = (argv: string[]) => (argv.includes(helloWorld.repo) ? 1 : 0);
	const { fake, saved } = await built({
		build: { ...notBuilt, phase: "making", id: buildId },
		snapshot: previous.id,
		snapshots: [previous],
		stdoutOf: (argv) => (argv.includes(helloWorld.repo) ? setupOutput : ""),
		exitCodeOf: setupExitsOne,
	});

	assert.equal(saved.build.phase, "setupFailed");
	assert.equal(saved.build.log, `${setupOutput}Setup exited with code 1.`);
	assert.equal(saved.snapshot, previous.id);
	assert.deepEqual(fake.snapshots, [previous]);
	assert.deepEqual(fake.boxes, []);
});

test("given Cubicle refuses to delete the replaced snapshot, the build stays ready on its new snapshot and its log names the one left", async () => {
	const { fake, saved } = await built({
		build: { ...notBuilt, phase: "making", id: buildId },
		snapshot: previous.id,
		snapshots: [previous],
		refuseSnapshotDeletes: true,
	});

	assert.equal(saved.build.phase, "ready");
	assert.notEqual(saved.snapshot, previous.id);
	assert.match(saved.build.log, /The replaced snapshot snapshot-before is left: snapshot is busy$/);
	assert.deepEqual(
		fake.snapshots.map(({ id }) => id),
		[previous.id, saved.snapshot],
	);
});
