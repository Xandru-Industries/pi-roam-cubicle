// Making a Box from the project snapshot: one Box, labelled with its make key, with the backstop and its record.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import { make } from "../src/server/boxes.ts";
import type { StoredMade } from "../src/server/store.ts";
import { type FakeBox, fakeCubicle } from "./fake-cubicle.ts";

const org = "acme";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: ["boxes:write"] };

const projectSnapshot = "snapshot-of-checkout";

const makeKey = "chat-session-1-1";

const madeLabels = { "pi-roam": "true", "pi-roam-made": "install-1", "pi-roam-project": "checkout" };

const labelsWithKey = { ...madeLabels, "pi-roam-key": makeKey };

const recordOfBoxThing = { project: "checkout", thing: "box-thing-1" };

const agentEnvironment = "agent";

// Polls every 10 ms, so waits for a Box don't take the SDK's default second.
const fastPollMs = 10;

let cubicle: Awaited<ReturnType<typeof fakeCubicle>> | undefined;

afterEach(() => cubicle?.close());

/** A fake holding `boxes` and the agent Environment, the records kept in a map, and a make of `makeKey` against both. */
async function setUp({ boxes = [] }: { boxes?: FakeBox[] }) {
	cubicle = await fakeCubicle({ connection, boxes, environments: [agentEnvironment] });
	const client = new Cubicle({ apiUrl: cubicle.url, apiKey: cubicle.apiKey, org, pollIntervalMs: fastPollMs });
	const saved = new Map<string, StoredMade>();

	const records = {
		set: async (key: string, made: StoredMade) => {
			saved.set(key, made);
		},
	};

	const makeFromSnapshot = ({ environment }: { environment: string }) => {
		const spec = { key: makeKey, snapshot: projectSnapshot, size: "small", environment, labels: madeLabels } as const;

		return make({ client, records, record: recordOfBoxThing, spec });
	};

	return { fake: cubicle, saved, makeFromSnapshot };
}

test("given a make of a key, Cubicle holds one Box from the snapshot, with the backstop and its Environment", async () => {
	const { fake, saved, makeFromSnapshot } = await setUp({});

	const made = await makeFromSnapshot({ environment: agentEnvironment });

	const [box] = fake.boxes;

	assert.equal(fake.boxes.length, 1);
	assert.deepEqual(
		{ snapshotId: box?.snapshotId, pauseOnIdleSeconds: box?.pauseOnIdleSeconds, labels: box?.labels },
		{ snapshotId: projectSnapshot, pauseOnIdleSeconds: 1800, labels: labelsWithKey },
	);
	assert.deepEqual({ id: made.id, environment: made.environment }, { id: box?.id, environment: agentEnvironment });
	assert.deepEqual(saved.get(makeKey), { ...recordOfBoxThing, boxId: box?.id, org });
});
