// A project's plain variables on a Box, against a fake Cubicle.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import { writeVariables } from "../src/server/on-box.ts";
import { commandsRunner } from "../src/server/runner.ts";
import { fakeCubicle } from "./fake-cubicle.ts";

const org = "acme";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: [] };
const chatBox = { id: "7d3e1c2a-5b6f-4c8d-9e0f-1a2b3c4d5e6f", name: "chat-box", size: "small", state: "running" };

let cubicle: Awaited<ReturnType<typeof fakeCubicle>> | undefined;

afterEach(() => cubicle?.close());

/** A fake holding a chat Box, and a client for it. */
async function setUp() {
	cubicle = await fakeCubicle({ connection, boxes: [{ ...chatBox }] });
	const client = new Cubicle({ apiUrl: cubicle.url, apiKey: cubicle.apiKey, org });

	return { fake: cubicle, client };
}

test("given a value with a quote and a space, the variables reach the Box quoted on stdin, never in the command's argv", async () => {
	const { fake, client } = await setUp();
	const valueAsTheShellQuotesIt = "'it'\\''s here'";

	await writeVariables(commandsRunner(client), chatBox.id, [{ name: "GREETING", value: "it's here" }]);

	const [command = []] = fake.commands;
	const stdinFiles = [...fake.files.values()];
	assert.deepEqual(stdinFiles, ["GREETING='it'\\''s here'\n"]);
	assert.equal(command.join(" ").includes(valueAsTheShellQuotesIt), false);
	assert.match(command.join(" "), /systemctl restart cubicle-pi.target/);
});
