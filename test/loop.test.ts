// The pause loop: a made Box pauses 5 minutes after the agent's last work and 20 after the person's last message,
// counting its first sight as the agent's work, and the loop never wakes it again.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { CubicleBox, type CubicleBoxId } from "../src/contract.ts";
import { wakeGate } from "../src/server/gate.ts";
import { idleClocks } from "../src/server/leases.ts";
import { type PauseTick, pauseIdle } from "../src/server/loop.ts";
import { type FakeBox, fakeCubicle } from "./fake-cubicle.ts";

const org = "acme";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: ["boxes:write"] };

const installId = "this-pi";

const madeKey = "chat-session-1-1";

const chatMachine = ids.thing("chat-box-thing", CubicleBox);

const minute = 60_000;

let cubicle: Awaited<ReturnType<typeof fakeCubicle>> | undefined;

afterEach(() => cubicle?.close());

const thisPisLabels = { "pi-roam-made": installId, "pi-roam-key": madeKey };

/** A Box in `state` with `labels`, by default this Pi's made Box under `madeKey`; its ID a UUID, as the SDK needs. */
const box = ({
	state = "running",
	labels = thisPisLabels,
}: Partial<Pick<FakeBox, "state" | "labels">> = {}): FakeBox => ({
	id: crypto.randomUUID(),
	name: "chat-box",
	size: "small",
	state,
	labels,
});

/** A loop on a fake clock, with Amp's windows, over `boxes`; only `madeKey`'s record names a thing. */
async function loopOver({ boxes }: { boxes: FakeBox[] }) {
	cubicle = await fakeCubicle({ connection, boxes });
	const clock = { now: 0 };
	const clocks = idleClocks({ agentMs: 5 * minute, personMs: 20 * minute }, () => clock.now);
	const client = new Cubicle({ apiUrl: cubicle.url, apiKey: cubicle.apiKey, org, pollIntervalMs: 10 });
	const pausedByLoop: CubicleBoxId[] = [];
	const machineOf = async (key: string) => (key === madeKey ? chatMachine : undefined);
	const saw: PauseTick["saw"] = async (machine, _box, paused) => {
		if (paused) {
			pausedByLoop.push(machine);
		}
	};
	const gate = wakeGate(() => clock.now);
	const tick = () => pauseIdle({ client, installId, clocks, gate, machineOf, saw });
	return { fake: cubicle, clock, clocks, tick, pausedByLoop };
}

test("given a Box first seen at a tick, as after a server start or a make, it runs at 4 minutes and is paused at 6", async () => {
	const chatBox = box();
	const { fake, clock, tick, pausedByLoop } = await loopOver({ boxes: [chatBox] });
	await tick();

	clock.now += 4 * minute;
	await tick();
	assert.equal(chatBox.state, "running");

	clock.now += 2 * minute;
	await tick();
	await tick();
	assert.deepEqual(
		{ state: chatBox.state, pausedByLoop, starts: fake.starts },
		{ state: "paused", pausedByLoop: [chatMachine], starts: [] },
	);
});

test("given the person's message, the Box runs at 19 minutes and is paused at 21", async () => {
	const chatBox = box();
	const { clock, clocks, tick } = await loopOver({ boxes: [chatBox] });
	// What CubicleChats.ensure records for a request that answers the person's message.
	clocks.agentWorked(chatBox.id);
	clocks.personSpoke(chatBox.id);

	clock.now += 19 * minute;
	await tick();
	assert.equal(chatBox.state, "running");

	clock.now += 2 * minute;
	await tick();
	assert.equal(chatBox.state, "paused");
});

test("given a paused Box woken from outside, as by a preview visit, the loop leaves it running for 19 minutes", async () => {
	const chatBox = box({ state: "paused" });
	const { clock, tick } = await loopOver({ boxes: [chatBox] });
	await tick();
	clock.now += 30 * minute;
	// Cubicle starts it for a preview visit, without the plugin.
	chatBox.state = "running";
	await tick();

	clock.now += 19 * minute;
	await tick();

	assert.equal(chatBox.state, "running");
});

test("given a builder with no make key and another Pi's Box, both run an hour on", async () => {
	const builder = box({ labels: { "pi-roam-made": installId } });
	const otherPisBox = box({ labels: { "pi-roam-made": "another-pi", "pi-roam-key": madeKey } });
	const { clock, tick } = await loopOver({ boxes: [builder, otherPisBox] });
	await tick();

	clock.now += 60 * minute;
	await tick();

	assert.deepEqual([builder.state, otherPisBox.state], ["running", "running"]);
});
