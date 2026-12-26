// The shared job cases against the commands transport, on a fake Cubicle that runs each command on this machine.

import { Cubicle } from "@cubicle-hq/sdk";
import { commandsRunner } from "../src/server/runner.ts";
import { fakeCubicle } from "./fake-cubicle.ts";
import { runnerCases } from "./runner-cases.ts";

const org = "acme";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: ["boxes:exec"] };

// A UUID, since the SDK reads any other reference as a Box name in the org.
const boxId = "44444444-4444-4444-8444-444444444444";

runnerCases("commands API", async () => {
	const box = { id: boxId, name: "dev", size: "small", state: "running" };
	const fake = await fakeCubicle({ connection, boxes: [box], runCommands: true });
	const runner = commandsRunner(new Cubicle({ apiUrl: fake.url, apiKey: fake.apiKey, org }));

	return { runner, boxId, written: (path) => fake.files.get(`${boxId}:${path}`), stop: () => fake.close() };
});
