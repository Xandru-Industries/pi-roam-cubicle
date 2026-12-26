// Other plugins' Box hooks against a fake Cubicle: what a wake starts and answers, and what reading a Box leaves.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { afterEach, test } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type Reference } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { CubicleBoxHooks } from "../src/contract.server.ts";
import { fakeCubicle } from "./fake-cubicle.ts";
import { attachAtPi, stagePlugin } from "./hooked-pi.ts";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: "acme" }, permissions: [] };

// A UUID, since the SDK reads any other reference as a Box name in the org.
const boxId = "44444444-4444-4444-8444-444444444444";

/** What a test opened, closed after it. */
type Opened = { server?: TestServer; cubicle?: { close(): Promise<void> }; staged?: string };

const opened: Opened = {};

afterEach(async () => {
	await opened.server?.close(ctx);
	await opened.cubicle?.close();
	await rm(opened.staged ?? "", { recursive: true, force: true });
	delete process.env.CUBICLE_API_URL;
});

/** A Pi with a paused Box attached, and a call to the hooks as another plugin's server code. */
async function pausedBoxAtPi() {
	const paused = { id: boxId, name: "dev", size: "small", state: "paused", labels: { "pi-roam": "true" } };
	const fake = await fakeCubicle({ connection, boxes: [paused] });
	opened.cubicle = fake;
	process.env.CUBICLE_API_URL = fake.url;
	opened.staged = await stagePlugin();
	const server = await testServer({ plugins: [opened.staged] }, ctx);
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

test("given a paused Box, boxView answers it paused and starts nothing", async () => {
	const { fake, machine, asOtherPlugin } = await pausedBoxAtPi();

	const view = await asOtherPlugin((hooks) => hooks.boxView({ box: machine }, ctx));

	assert.deepEqual(
		{ view, starts: fake.starts },
		{ view: { box: machine, boxId, name: "dev", state: "paused", size: "small" }, starts: [] },
	);
});
