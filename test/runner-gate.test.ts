// The SSH transport asks the wake gate before it connects, since Cubicle's gateway starts any paused Box it reaches.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import { wakeGate } from "../src/server/gate.ts";
import { sshRunner } from "../src/server/runner.ts";
import type { SshLaunch } from "../src/server/ssh.ts";
import { fakeCubicle } from "./fake-cubicle.ts";
import { localSh, unusedTarget } from "./runner-cases.ts";

const org = "acme";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: ["boxes:connect"] };

// A UUID, since the SDK reads any other reference as a Box name in the org.
const boxId = "55555555-5555-4555-8555-555555555555";

const touch = { argv: ["true"], timeoutSeconds: 30 };

/** An SSH runner on a paused Box of a fake Cubicle, and every command it got past the gate. */
async function pausedBox() {
	const fake = await fakeCubicle({ connection, boxes: [{ id: boxId, name: "dev", size: "small", state: "paused" }] });
	const client = new Cubicle({ apiUrl: fake.url, apiKey: fake.apiKey, org });
	const gate = wakeGate();
	const connected: string[] = [];

	const launch: SshLaunch = (target, command, stdin, limitMs) => {
		connected.push(command);

		return localSh(target, command, stdin, limitMs);
	};

	return { fake, gate, connected, runner: sshRunner({ gate, client, targetOf: async () => unusedTarget, launch }) };
}

test("given a paused Box and no wake intent, a background job is refused and the Box isn't started", async () => {
	const { fake, connected, runner } = await pausedBox();

	try {
		await assert.rejects(runner.run(boxId, touch), /nobody asked to wake it/);

		assert.deepEqual({ starts: fake.starts, connected }, { starts: [], connected: [] });
	} finally {
		await fake.close();
	}
});

test("given a paused Box a person asked to wake, the job starts it and runs", async () => {
	const { fake, gate, runner } = await pausedBox();

	try {
		gate.intent(boxId);
		const { exitCode } = await runner.run(boxId, touch);

		assert.deepEqual({ starts: fake.starts, exitCode }, { starts: [boxId], exitCode: 0 });
	} finally {
		await fake.close();
	}
});
