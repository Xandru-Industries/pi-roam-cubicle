// Live Box hooks: a stand-in plugin wakes a memory-paused Box through the hooks and waits for its own readiness check.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { CubicleBoxHooks } from "../../src/contract.server.ts";
import { attachAtPi, stagePlugin, stageStandIn } from "../hooked-pi.ts";
import { cubicle, liveKey, liveLabels } from "./live.ts";

const readyCheck = "standin.home";

const tenSeconds = 10_000;

// live.ts deletes this run's Boxes when the file ends.
test("given a memory-paused Box, a stand-in's wake answers it running and ready within 10 s", async (t) => {
	// Carries pi-roam already, so attaching doesn't replace the labels live.ts cleans up by.
	const labels = { ...liveLabels, "pi-roam": "true" };
	const box = await cubicle.boxes.create({ size: "small", baseImage: "debian-cloud", labels });

	await cubicle.boxes.pause(box.id, { includeMemory: true });
	const plugin = await stagePlugin();
	const standIn = await stageStandIn(plugin, { readyCheck, readyCommand: ["test", "-d", "/home/cubicle"] });
	const server = await testServer({ plugins: [plugin, standIn] }, ctx);

	try {
		const machine = await attachAtPi(server, { apiKey: liveKey.apiKey, boxRef: box.id });
		const wakeStartedAt = Date.now();

		const view = await server.host.root(
			async (c) =>
				(await c.get(CubicleBoxHooks, { caller: "test.standin" })).wake({ box: machine, ready: readyCheck }, c),
			ctx,
		);

		const wakeMs = Date.now() - wakeStartedAt;
		t.diagnostic(`woken and ready in ${wakeMs} ms; Cubicle reads ${view.state}`);

		assert.deepEqual(
			{ state: view.state, readyInTime: wakeMs < tenSeconds },
			{ state: "running", readyInTime: true },
		);
	} finally {
		await server.close(ctx);

		for (const dir of [plugin, standIn]) {
			await rm(dir, { recursive: true, force: true });
		}
	}
});
