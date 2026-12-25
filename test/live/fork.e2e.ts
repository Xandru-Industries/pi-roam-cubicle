// Live forks: a fork of a running Box the stand-in made keeps no chat label, and its key label names its own make.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { CubicleBoxHooks } from "../../src/contract.server.ts";
import { CubicleStore, madeRecord } from "../../src/server/store.ts";
import { attachAtPi, stagePlugin, stageStandIn } from "../hooked-pi.ts";
import { cubicle, liveKey, liveLabels, liveRun } from "./live.ts";

// live.ts deletes this run's Boxes when the file ends; the fork inherits the run's label.
test("given a running Box the stand-in made with a chat label, its fork has no chat label and its own key", async (t) => {
	const labels = { ...liveLabels, "pi-roam": "true", "pi-roam-chat": `session-${liveRun}` };
	const box = await cubicle.boxes.create({ size: "small", baseImage: "debian-cloud", labels });
	const plugin = await stagePlugin();
	const standIn = await stageStandIn(plugin);
	const server = await testServer({ plugins: [plugin, standIn] }, ctx);

	try {
		const machine = await attachAtPi(server, { apiKey: liveKey.apiKey, boxRef: box.id });
		const made = { ...madeRecord({ boxId: box.id, org: "", project: "", thing: machine }), owner: "test.standin" };

		const { boxId } = await server.host.root(async (c) => {
			await (await c.get(CubicleStore, {})).setMade({ key: `${liveRun}-source`, made }, c);

			return (await c.get(CubicleBoxHooks, { caller: "test.standin" })).forkBox({ box: machine, key: liveRun }, c);
		}, ctx);

		const fork = await cubicle.boxes.get(boxId);
		t.diagnostic(JSON.stringify({ source: box.id, fork: fork.id, labels: fork.labels }));

		assert.deepEqual(
			{ chatLabel: fork.labels["pi-roam-chat"], keyLabel: fork.labels["pi-roam-key"] },
			{ chatLabel: undefined, keyLabel: `fork-test.standin-${liveRun}` },
		);
	} finally {
		await server.close(ctx);
		await Promise.all([plugin, standIn].map((dir) => rm(dir, { recursive: true, force: true })));
	}
});
