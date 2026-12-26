// Live services: a service whose command holds `%T` and `;` is installed enabled, not started, as the build does. A
// Stop and Start (a boot) starts it with the command as written, and a kill brings it back.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { installServices, run } from "../../src/server/on-box.ts";
import { parseServices } from "../../src/server/services.ts";
import { cubicle, liveLabels, runner } from "./live.ts";

const startsFile = "/home/cubicle/starts";

// Each start appends a line; inline in a unit, systemd would turn %T into /tmp and run only the first statement.
const servicesFile = `services:\n  web:\n    command: echo "%T started" >> ${startsFile}; exec sleep 600\n`;

// A boot reaches the target a few seconds after Cubicle says running; this polls up to a minute.
const polls = 12;

const pollMs = 5000;

// live.ts deletes this run's Boxes when the file ends.
test("given a service with %T and ;, a boot starts it as written and a kill brings it back", async () => {
	const box = await cubicle.boxes.create({ size: "small", baseImage: "debian-cloud", labels: liveLabels });
	const onBox = async (argv: string[]) => (await run(runner, box.id, argv, 30)).log;
	const isActive = async () => (await onBox(["systemctl", "is-active", "cubicle-svc-web.service"])).trim();
	const starts = () => onBox(["sh", "-c", `cat ${startsFile} 2>/dev/null`]);

	const startsOnceRunning = async ({ count }: { count: number }) => {
		for (let poll = 0; poll < polls && (await starts()).split("\n").length <= count; poll++) {
			await sleep(pollMs);
		}

		return (await isActive()) === "active" ? starts() : "not running";
	};

	await onBox(["mkdir", "-p", "/home/cubicle/repo"]);
	await installServices(runner, box.id, parseServices(servicesFile).services);
	const beforeBoot = await isActive();
	await cubicle.boxes.pause(box.id, { includeMemory: false });
	await cubicle.boxes.start(box.id);
	const afterBoot = await startsOnceRunning({ count: 1 });
	await onBox(["sudo", "systemctl", "kill", "--signal=KILL", "cubicle-svc-web.service"]);
	const afterKill = await startsOnceRunning({ count: 2 });

	assert.deepEqual(
		{ beforeBoot, afterBoot, afterKill },
		{ beforeBoot: "inactive", afterBoot: "%T started\n", afterKill: "%T started\n%T started\n" },
	);
});
