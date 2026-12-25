// Try it against a fake Cubicle: it runs a person's command, or says which permission Cubicle refused.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import { tryIt } from "../src/server/on-box.ts";
import { commandsRunner } from "../src/server/runner.ts";
import { fakeCubicle } from "./fake-cubicle.ts";

const org = "acme";
const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: ["boxes:write"] };
// A UUID, since the SDK reads any other reference as a Box name in the org.
const boxId = "33333333-3333-4333-8333-333333333333";

let cubicle: Awaited<ReturnType<typeof fakeCubicle>> | undefined;

afterEach(() => cubicle?.close());

/** A client of a fake Cubicle holding one running Box. */
async function runningBox(options: Omit<Parameters<typeof fakeCubicle>[0], "connection" | "boxes"> = {}) {
	const box = { id: boxId, name: "dev", size: "small", state: "running" };
	cubicle = await fakeCubicle({ connection, boxes: [box], ...options });

	return { fake: cubicle, runner: commandsRunner(new Cubicle({ apiUrl: cubicle.url, apiKey: cubicle.apiKey, org })) };
}

test("given a command that prints and fails, Try it runs it in a login shell and answers its exit code and log", async () => {
	const command = "uname -a && false";
	const unameLine = "Linux dev 6.1.0 x86_64 GNU/Linux\n";
	const failedExitCode = 1;
	const { fake, runner } = await runningBox({ stdoutOf: () => unameLine, exitCodeOf: () => failedExitCode });

	const tried = await tryIt(runner, boxId, command);

	assert.deepEqual(
		{ ran: fake.commands, tried },
		{ ran: [["bash", "-lc", command]], tried: { exitCode: failedExitCode, log: unameLine } },
	);
});

test("given a connection not granted boxes:exec, Try it refuses with the page's message naming boxes:exec", async () => {
	const { runner } = await runningBox({ refuseCommands: true });

	await assert.rejects(tryIt(runner, boxId, "uname -a"), {
		message: "cubicle: this connection was not granted boxes:exec; reconnect to request it",
		details: { message: { namespace: "cubicle.boxes", key: "tryItNeedsExec", params: [] } },
	});
});
