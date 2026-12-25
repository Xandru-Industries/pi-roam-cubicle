// Live variables: a running service reads a variable written after it started, as a login shell does.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { installServices, run, writeVariables } from "../../src/server/on-box.ts";
import { parseServices } from "../../src/server/services.ts";
import { cubicle, liveLabels } from "./live.ts";

const greetingFile = "/home/cubicle/greeting";
const servicesFile = `services:\n  greet:\n    command: echo "$GREETING" > ${greetingFile}; exec sleep 600\n`;
const greeting = { name: "GREETING", value: "hello from pi-roam" };
const commandLimitSeconds = 30;
const polls = 12;
const pollMs = 5000;

// live.ts deletes this run's Boxes when the file ends.
test("given a service started before the variables, writing them restarts it with GREETING, and a login shell has it", async (t) => {
	const box = await cubicle.boxes.create({ size: "small", baseImage: "debian-cloud", labels: liveLabels });
	const onBox = async (command: string) =>
		(await run(cubicle, box.id, ["sh", "-c", command], commandLimitSeconds)).log;

	await onBox("mkdir -p /home/cubicle/repo");
	await installServices(cubicle, box.id, parseServices(servicesFile).services);
	await onBox("sudo systemctl start cubicle-pi.target");
	await writeVariables(cubicle, box.id, [greeting]);
	let printed = await onBox(`cat ${greetingFile}`);
	for (let poll = 0; poll < polls && printed.trim() !== greeting.value; poll++)
		printed = await sleep(pollMs).then(() => onBox(`cat ${greetingFile}`));
	const inLoginShell = await onBox("bash -lc 'echo $GREETING'");
	t.diagnostic(`service printed ${JSON.stringify(printed)}; login shell ${JSON.stringify(inLoginShell)}`);

	assert.deepEqual(
		{ printed: printed.trim(), inLoginShell: inLoginShell.trim() },
		{ printed: greeting.value, inLoginShell: greeting.value },
	);
});
