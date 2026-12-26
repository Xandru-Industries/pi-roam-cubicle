// Other plugins' Box hooks against a fake Cubicle, with a stand-in plugin that registers a readiness check: what a wake
// starts, runs on the Box and answers, and what reading a Box leaves.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { afterEach, test } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type Reference } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { CubicleBoxHooks } from "../src/contract.server.ts";
import { fakeCubicle } from "./fake-cubicle.ts";
import { attachAtPi, stagePlugin, stageStandIn } from "./hooked-pi.ts";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: "acme" }, permissions: [] };

// A UUID, since the SDK reads any other reference as a Box name in the org.
const boxId = "44444444-4444-4444-8444-444444444444";

const readyCheck = "standin.ready";

const readyCommand = ["test", "-e", "/run/standin/ready"];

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

/** A Pi with a paused Box attached, the stand-in's command exiting as `exitCodeOf` says, and a call to the hooks. */
async function pausedBoxAtPi({ exitCodeOf }: Pick<Parameters<typeof fakeCubicle>[0], "exitCodeOf"> = {}) {
	const paused = { id: boxId, name: "dev", size: "small", state: "paused", labels: { "pi-roam": "true" } };
	const fake = await fakeCubicle({ connection, boxes: [paused], exitCodeOf });
	opened.cubicle = fake;
	process.env.CUBICLE_API_URL = fake.url;
	const plugin = await stagePlugin();
	const standIn = await stageStandIn(plugin, { readyCheck, readyCommand });
	opened.staged = [plugin, standIn];
	const server = await testServer({ plugins: [plugin, standIn] }, ctx);
	opened.server = server;

	const machine = await attachAtPi(server, { apiKey: fake.apiKey, boxRef: boxId });

	const asOtherPlugin = <T>(use: (hooks: Reference<typeof CubicleBoxHooks>) => Promise<T>) =>
		server.host.root(async (c) => use(await c.get(CubicleBoxHooks, { caller: "test.standin" })), ctx);

	return { fake, machine, asOtherPlugin };
}

test("given a paused Box, another plugin's wake starts it once and answers it running", async () => {
	const { fake, machine, asOtherPlugin } = await pausedBoxAtPi();

	const view = await asOtherPlugin((hooks) => hooks.wake({ box: machine }, ctx));

	assert.deepEqual(
		{ view, starts: fake.starts },
		{ view: { box: machine, boxId, name: "dev", state: "running", size: "small" }, starts: [boxId] },
	);
});

test("given a check that passes on its second try, wake runs it twice and answers the Box running", async () => {
	// The check's command exits 1 (not ready), then 0 (ready).
	const notReadyThenReady = [1, 0];
	const { fake, machine, asOtherPlugin } = await pausedBoxAtPi({ exitCodeOf: () => notReadyThenReady.shift() ?? 0 });

	const view = await asOtherPlugin((hooks) => hooks.wake({ box: machine, ready: readyCheck }, ctx));

	assert.deepEqual(
		{ state: view.state, starts: fake.starts, ran: fake.commands },
		{ state: "running", starts: [boxId], ran: [readyCommand, readyCommand] },
	);
});

test("given a check no plugin registered, wake refuses and leaves the Box paused", async () => {
	const { fake, machine, asOtherPlugin } = await pausedBoxAtPi();

	await assert.rejects(
		asOtherPlugin((hooks) => hooks.wake({ box: machine, ready: "standin.unknown" }, ctx)),
		/no plugin registered the readiness check standin.unknown/,
	);
	assert.deepEqual({ starts: fake.starts, state: fake.boxes[0]?.state }, { starts: [], state: "paused" });
});

test("given a paused Box, boxView answers it paused and starts nothing", async () => {
	const { fake, machine, asOtherPlugin } = await pausedBoxAtPi();

	const view = await asOtherPlugin((hooks) => hooks.boxView({ box: machine }, ctx));

	assert.deepEqual(
		{ view, starts: fake.starts },
		{ view: { box: machine, boxId, name: "dev", state: "paused", size: "small" }, starts: [] },
	);
});
