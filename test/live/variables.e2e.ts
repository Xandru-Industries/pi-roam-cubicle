// Live variables: a running service reads a variable written after it started, as a login shell does.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { installServices, run, writeVariables } from "../../src/server/on-box.ts";
import { parseServices } from "../../src/server/services.ts";
import { cubicle, liveLabels, runner } from "./live.ts";

const greetingFile = "/home/cubicle/greeting";

const servicesFile = `services:\n  greet:\n    command: echo "$GREETING" > ${greetingFile}; exec sleep 600\n`;

const greeting = { name: "GREETING", value: "hello from pi-roam" };

const commandLimitSeconds = 30;

const polls = 12;

const pollMs = 5000;

// live.ts deletes this run's Boxes when the file ends.
test("given a service started before the variables, writing them restarts it with GREETING, a login shell has it, and no recorded argv does", async (t) => {
	const box = await cubicle.boxes.create({ size: "small", baseImage: "debian-cloud", labels: liveLabels });
	const onBox = async (command: string) => (await run(runner, box.id, ["sh", "-c", command], commandLimitSeconds)).log;

	await onBox("mkdir -p /home/cubicle/repo");
	await installServices(runner, box.id, parseServices(servicesFile).services);
	await onBox("sudo systemctl start cubicle-pi.target");
	await writeVariables(runner, box.id, [greeting]);
	let printed = await onBox(`cat ${greetingFile}`);

	for (let poll = 0; poll < polls && printed.trim() !== greeting.value; poll++) {
		printed = await sleep(pollMs).then(() => onBox(`cat ${greetingFile}`));
	}

	const inLoginShell = await onBox("bash -lc 'echo $GREETING'");
	const recordedArgvs: string[] = [];

	for await (const command of cubicle.boxes.commands(box.id).list()) {
		recordedArgvs.push(command.argv.join(" "));
	}

	const argvsWithTheValue = recordedArgvs.filter((argv) => argv.includes(greeting.value)).length;
	t.diagnostic(`service printed ${JSON.stringify(printed)}; login shell ${JSON.stringify(inLoginShell)}`);
	t.diagnostic(`${recordedArgvs.length} recorded commands, ${argvsWithTheValue} holding the value`);

	assert.deepEqual(
		{ printed: printed.trim(), inLoginShell: inLoginShell.trim(), argvsWithTheValue },
		{ printed: greeting.value, inLoginShell: greeting.value, argvsWithTheValue: 0 },
	);
});
