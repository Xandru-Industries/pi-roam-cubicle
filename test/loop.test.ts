// The pause loop: a made Box pauses 5 minutes after the agent's last work and 20 after the person's last message,
// counting its first sight as the agent's work, and the loop never wakes it again. A lease holds it awake, and a Box
// kept awake gets a touch once Cubicle's last activity is 10 minutes old.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { CubicleBox, type CubicleBoxId } from "../src/contract.ts";
import { wakeGate } from "../src/server/gate.ts";
import { idleClocks, toolLeaseMs } from "../src/server/leases.ts";
import { type PauseTick, pauseIdle } from "../src/server/loop.ts";
import { commandsRunner } from "../src/server/runner.ts";
import { type FakeBox, fakeCubicle } from "./fake-cubicle.ts";

const org = "acme";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: ["boxes:write"] };

const installId = "this-pi";

const madeKey = "chat-session-1-1";

const chatMachine = ids.thing("chat-box-thing", CubicleBox);

const minute = 60_000;
const firstTick = Date.parse("2026-12-25T12:00:00Z");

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
async function loopOver({
	boxes,
	pausesRefusedAsStarting = 0,
}: {
	boxes: FakeBox[];
	pausesRefusedAsStarting?: number;
}) {
	cubicle = await fakeCubicle({ connection, boxes, pausesRefusedAsStarting });
	const clock = { now: firstTick };
	const now = () => clock.now;
	const clocks = idleClocks({ agentMs: 5 * minute, personMs: 20 * minute }, now);
	const client = new Cubicle({ apiUrl: cubicle.url, apiKey: cubicle.apiKey, org, pollIntervalMs: 10 });
	const pausedByLoop: CubicleBoxId[] = [];
	const reported: string[] = [];
	const machineOf = async (key: string) => (key === madeKey ? chatMachine : undefined);
	const saw: PauseTick["saw"] = async (machine, _box, paused) => {
		if (paused) {
			pausedByLoop.push(machine);
		}
	};

	const gate = wakeGate(now);
	const refusals = new Map<string, number>();
	const report = (what: string) => void reported.push(what);
	const runner = commandsRunner(client);
	const tick = () => pauseIdle({ client, runner, installId, clocks, gate, machineOf, saw, refusals, now, report });
	return { fake: cubicle, clock, clocks, gate, tick, pausedByLoop, reported };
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

test("given a tool call's lease renewed every minute for 40 minutes, the Box runs throughout and is paused 6 minutes after", async () => {
	const chatBox = box();
	const { clock, clocks, tick } = await loopOver({ boxes: [chatBox] });
	const statesAtEachRenewal: string[] = [];

	for (let minutes = 1; minutes <= 40; minutes++) {
		clock.now += minute;
		clocks.hold(chatBox.id, "session-1/call-1", toolLeaseMs);
		await tick();
		statesAtEachRenewal.push(chatBox.state);
	}

	clock.now += 6 * minute;
	await tick();

	assert.deepEqual(statesAtEachRenewal, Array(40).fill("running"));
	assert.equal(chatBox.state, "paused");
});

test("given a lease with 10 minutes to run, the Box runs past the agent's window at 6 minutes and is paused at 11", async () => {
	const chatBox = box();
	const { clock, clocks, tick } = await loopOver({ boxes: [chatBox] });
	const tenMinutes = 10 * minute;
	clocks.hold(chatBox.id, "plugin-lease", tenMinutes);

	clock.now += 6 * minute;
	await tick();
	assert.equal(chatBox.state, "running");

	clock.now += 5 * minute;
	await tick();
	assert.equal(chatBox.state, "paused");
});

test("given a Box kept awake, a tick runs nothing while Cubicle's last activity is 9 minutes old and `true` at 11", async () => {
	const nineMinutesBeforeFirstTick = "2026-12-25T11:51:00Z";
	const chatBox = { ...box(), lastActivityAt: nineMinutesBeforeFirstTick };
	const { fake, clock, tick } = await loopOver({ boxes: [chatBox] });
	await tick();
	const commandsAtNineMinutes = [...fake.commands];

	clock.now += 2 * minute;
	await tick();

	assert.deepEqual(commandsAtNineMinutes, []);
	assert.deepEqual(fake.commands, [["true"]]);
});

test("given an idle Box whose pause Cubicle refuses as starting, the first two refusals aren't reported and the third is", async () => {
	const chatBox = box();
	const { clock, tick, reported } = await loopOver({ boxes: [chatBox], pausesRefusedAsStarting: 3 });
	await tick();
	clock.now += 6 * minute;

	await tick();
	await tick();
	const reportedAfterTwoRefusals = [...reported];
	await tick();

	assert.deepEqual(reportedAfterTwoRefusals, []);
	assert.deepEqual(reported, [`cubicle: pausing idle box ${chatBox.id}`]);
});

test("given a job holding the Box's lock when its windows end, the loop leaves it running, then pauses it once the job is done", async () => {
	const chatBox = box();
	const { gate, clock, tick } = await loopOver({ boxes: [chatBox] });
	await tick();
	const { promise: jobEnded, resolve: endJob } = Promise.withResolvers<void>();
	const sshJob = gate.withBox(chatBox.id, () => jobEnded);

	clock.now += 6 * minute;
	await tick();
	assert.equal(chatBox.state, "running");

	endJob();
	await sshJob;
	await tick();
	assert.equal(chatBox.state, "paused");
});
