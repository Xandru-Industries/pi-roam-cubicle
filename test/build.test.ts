// The project build: a builder Box clones and sets up the repo, its disk becomes the snapshot, and the builder goes.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import type { ProjectBuild } from "../src/contract.ts";
import { snapshotQuota } from "../src/server/api.ts";
import { branchHead } from "../src/server/github.ts";
import { type BuildJob, buildProject, checkBranch } from "../src/server/project.ts";
import { commandsRunner } from "../src/server/runner.ts";
import { type FakeBox, type FakeSnapshot, fakeCubicle } from "./fake-cubicle.ts";
import { fakeGithub } from "./fake-github.ts";

const org = "acme";
const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: ["boxes:exec"] };
const helloWorld = { repo: "octocat/Hello-World", branch: "master", size: "small", image: "debian-cloud" } as const;
const snapshotName = "pi-roam-hello-world";
const buildId = "build-1";
const notBuilt: ProjectBuild = { phase: "idle", id: "", builder: "", snapshot: "", log: "" };
// Polls and retries every 10 ms, so a refused delete doesn't wait the build's 4 s.
const fastMs = 10;

const previous: FakeSnapshot = { id: "snapshot-before", name: snapshotName, includeMemory: false };

const masterHead = "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d";
const olderHead = "553c2077f0edc3d5dc5d17262f6aa498e69d6f8e";
/** The fake's clone prints the commit it got, as the build's clone script does. */
const cloneOfMaster = (argv: string[]) => (argv.includes(helloWorld.repo) ? `Head: ${masterHead}\n` : "");

let cubicle: Awaited<ReturnType<typeof fakeCubicle>> | undefined;
let github: Awaited<ReturnType<typeof fakeGithub>> | undefined;
afterEach(async () => {
	await cubicle?.close();
	await github?.close();
	delete process.env.GITHUB_API_URL;
});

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
	const labelsAndName = { labels: {}, name: snapshotName, runner: commandsRunner(client) };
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

test("given a clone of master, the build records master's head as the commit it cloned", async () => {
	const { saved } = await built({ build: { ...notBuilt, phase: "making", id: buildId }, stdoutOf: cloneOfMaster });

	assert.equal(saved.build.head, masterHead);
});

/** Check branch for Hello World at master against a fake GitHub where master points at `masterHead`. */
async function checkedAgainst({ lastBuildHead }: { lastBuildHead: string }) {
	github = await fakeGithub({ token: "", heads: { [`/repos/${helloWorld.repo}/commits/master`]: masterHead } });
	process.env.GITHUB_API_URL = github.url;
	const lastBuild: ProjectBuild = { ...notBuilt, phase: "ready", id: buildId, head: lastBuildHead };
	let buildsStarted = 0;
	const start = async () => {
		buildsStarted++;
	};
	const { moved } = await checkBranch({ build: lastBuild, readHead: () => branchHead(helloWorld), start });
	return { moved, buildsStarted };
}

test("given master still at the head the last build cloned, Check branch starts no build", async () => {
	assert.deepEqual(await checkedAgainst({ lastBuildHead: masterHead }), { moved: false, buildsStarted: 0 });
});

test("given master moved past the head the last build cloned, Check branch starts one build", async () => {
	assert.deepEqual(await checkedAgainst({ lastBuildHead: olderHead }), { moved: true, buildsStarted: 1 });
});

test("given 3 slots held by two project snapshots and one taken from a Box, the quota counts 3 of 3 and names the Box", async () => {
	const orgSnapshotLimit = 3;
	const thisProjects: FakeSnapshot = { id: "snapshot-this", name: "pi-roam-project-a", includeMemory: false };
	const otherProjects: FakeSnapshot = { id: "snapshot-other", name: "pi-roam-project-b", includeMemory: false };
	const workbench = { id: "22222222-2222-4222-8222-222222222222", name: "workbench" };
	const beforeChange: FakeSnapshot = {
		id: "snapshot-mine",
		name: "before-change",
		includeMemory: true,
		box: workbench,
	};
	const snapshots = [thisProjects, otherProjects, beforeChange];
	cubicle = await fakeCubicle({ connection, snapshots, snapshotLimit: orgSnapshotLimit });
	const client = new Cubicle({ apiUrl: cubicle.url, apiKey: cubicle.apiKey, org });

	assert.deepEqual(await snapshotQuota(client, org), {
		max: orgSnapshotLimit,
		holders: [
			{ id: "snapshot-this", name: "pi-roam-project-a", box: "", boxId: "", project: true },
			{ id: "snapshot-other", name: "pi-roam-project-b", box: "", boxId: "", project: true },
			{ id: "snapshot-mine", name: "before-change", box: "workbench", boxId: workbench.id, project: false },
		],
	});
});
