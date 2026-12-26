// Boxes other plugins make for themselves against a fake Cubicle, with the stand-in plugin: a pool Box from the project
// snapshot that no chat owns. And kept terminals listed per Box, so a copy of a Box lists none of its source's.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { afterEach, test } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type Reference, Workspace } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { CubicleBoxHooks } from "../src/contract.server.ts";
import { CubicleProject } from "../src/contract.ts";
import { boxTerminals } from "../src/server/connector.ts";
import { CubicleStore } from "../src/server/store.ts";
import { fakeCubicle } from "./fake-cubicle.ts";
import { attachAtPi, stagePlugin, stageStandIn } from "./hooked-pi.ts";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: "acme" }, permissions: [] };

// A UUID, since the SDK reads any other reference as a Box name in the org.
const boxId = "55555555-5555-4555-8555-555555555555";

/** The stand-in's manifest name, which it calls the hooks as. */
const standInPlugin = "test.standin";

const projectSnapshot = "snapshot-of-hello-world";

const readyBuild = { phase: "ready", id: "build-1", builder: "", snapshot: "", log: "" } as const;

/** What a test opened, closed after it. */
type Opened = { server?: TestServer; cubicle?: { close(): Promise<void> }; staged?: string[] };

const opened: Opened = {};

afterEach(async () => {
	await opened.server?.close(ctx);
	await opened.cubicle?.close();

	for (const dir of opened.staged ?? []) {
		await rm(dir, { recursive: true, force: true });
	}

	delete process.env.CUBICLE_API_URL;
});

/** A Pi with the stand-in, a running Box attached, and a project whose snapshot is built. */
async function standInAtPi() {
	const running = { id: boxId, name: "dev", size: "small", state: "running", labels: { "pi-roam": "true" } };
	const fake = await fakeCubicle({ connection, boxes: [running] });
	opened.cubicle = fake;
	process.env.CUBICLE_API_URL = fake.url;
	const plugin = await stagePlugin();
	const standIn = await stageStandIn(plugin);
	opened.staged = [plugin, standIn];
	const server = await testServer({ plugins: [plugin, standIn] }, ctx);
	opened.server = server;
	await attachAtPi(server, { apiKey: fake.apiKey, boxRef: boxId });

	const asStandIn = <T>(use: (hooks: Reference<typeof CubicleBoxHooks>) => Promise<T>) =>
		server.host.root(async (c) => use(await c.get(CubicleBoxHooks, { caller: standInPlugin })), ctx);

	const project = await server.host.root(
		async (c) => {
			const pi = await (await c.get(Things, {})).pi({}, c);
			const { makeThing } = await c.get(Workspace, { workspace: pi });
			assert.ok(makeThing);
			const input = { kind: CubicleProject.name, name: "Hello World", input: {} };
			const thing = ids.thing((await makeThing(input, c)).thing, CubicleProject);
			await (await c.get(CubicleStore, {})).setBuild({ thing, build: readyBuild, snapshot: projectSnapshot }, c);

			return thing;
		},
		ctx,
		{ principal: await owner(server, ctx) },
	);

	return { fake, project, asStandIn };
}

test("given a built project, two pool makes under one key give one Box from its snapshot, which the stand-in may run on", async () => {
	const { fake, project, asStandIn } = await standInAtPi();
	const poolKey = "pool-1";
	const doNothing = ["true"];

	const first = await asStandIn((hooks) => hooks.makePoolBox({ project, key: poolKey }, ctx));
	const again = await asStandIn((hooks) => hooks.makePoolBox({ project, key: poolKey }, ctx));
	const ran = await asStandIn((hooks) => hooks.run({ box: first.box, argv: doNothing }, ctx));

	assert.deepEqual(
		{
			sameBox: again.box === first.box,
			made: fake.made.map(({ snapshotId, labels }) => ({ snapshotId, project: labels?.["pi-roam-project"] })),
			exitCode: ran.exitCode,
		},
		{ sameBox: true, made: [{ snapshotId: projectSnapshot, project }], exitCode: 0 },
	);
});

test("given a kept terminal on a source Box, the source lists it and a copy of it, which keeps the holder, lists none", async () => {
	const sourceBoxId = "source-box";
	const copyBoxId = "copy-box";

	const keptOnSource = {
		id: "terminal-1",
		pid: 1,
		tag: null,
		cols: 80,
		rows: 24,
		startedAt: 0,
		end: 0,
		exitCode: null,
	};

	const keptByScope = new Map([[`chat-1@${sourceBoxId}`, [keptOnSource]]]);
	const unused = () => Promise.reject(new Error("the test only lists terminals"));

	// The holder a copy keeps from its source, with every terminal opened on either.
	const holder = {
		open: unused,
		attach: unused,
		close: unused,
		list: async (scope: string) => keptByScope.get(scope) ?? [],
	};

	const listed = async (boxId: string) => (await boxTerminals(holder, boxId).list("chat-1")).map(({ id }) => id);

	assert.deepEqual(
		{ onSource: await listed(sourceBoxId), onCopy: await listed(copyBoxId) },
		{ onSource: ["terminal-1"], onCopy: [] },
	);
});
