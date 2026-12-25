// A chat worker's kept pi-env connection to its Box starts again only through the wake gate, as the server's own
// lookup does, so a lost connection can't wake a Box a person or the loop just paused.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import { BACKGROUND_CONTEXT, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	Connection,
	connectionFetch,
	openProcess,
	RemoteExecutionEnv,
	type Transport,
	type TransportEvents,
} from "@earendil-works/pi-roam/v1/worker";
import type { CubicleBoxId } from "../src/contract.ts";
import { wakeGate } from "../src/server/gate.ts";
import { BoxConnections } from "../src/worker/host-connections.ts";
import { fakeCubicle } from "./fake-cubicle.ts";
import { unusedTarget } from "./runner-cases.ts";

const org = "acme";

const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: org }, permissions: ["boxes:connect"] };

// A UUID, since the SDK reads any other reference as a Box name in the org.
const boxId = "66666666-6666-4666-8666-666666666666";

// SAFETY: BoxConnections passes the workspace only to lookup, which this test's stand-in ignores.
const workspace = "workspace-1" as WorkspaceId;

// SAFETY: Pi Roam names a CubicleBox machine by its thing ID; this test has no thing, so the Box ID stands in.
const chatBox = boxId as CubicleBoxId;

const repoFolder = { machine: chatBox, folder: "/home/cubicle/repo" };

/** The target the server hands out; the stand-in daemon never reads it. */
const chatBoxTarget = { ...unusedTarget, revision: 1 };

let cubicle: Awaited<ReturnType<typeof fakeCubicle>> | undefined;

let worker: BoxConnections | undefined;

afterEach(async () => {
	worker?.close();
	await cubicle?.close();
});

/** pi-env frames (pi-env's docs/protocol.md): u32 length, u8 type, u32 request ID, u32 JSON length, JSON, payload. */
const request = 1;

const result = 2;

const headerLength = 13;

/** What a Linux Box's pi-env answers to `hello`. */
const helloFromLinuxBox = JSON.stringify({ protocol: 1, os: "linux", arch: "x86_64", home: "/home/cubicle" });

const emptyReply = "{}";

/** Each ssh the worker opens to the Box, as a pi-env daemon that answers every request; `drop` ends the latest. */
function boxDaemon() {
	const opened: TransportEvents[] = [];

	const transport = async (token: string, events: TransportEvents): Promise<Transport> => {
		let unread = Buffer.alloc(0);

		const answer = (id: number, json: string) => {
			const body = Buffer.from(json);
			const head = Buffer.alloc(headerLength);
			head.writeUInt32BE(headerLength - 4 + body.length, 0);
			head.writeUInt8(result, 4);
			head.writeUInt32BE(id, 5);
			head.writeUInt32BE(body.length, 9);
			events.data(Buffer.concat([head, body]));
		};

		const write = (data: Uint8Array) => {
			unread = Buffer.concat([unread, data]);

			while (unread.length >= 4 && unread.length >= 4 + unread.readUInt32BE(0)) {
				const jsonLength = unread.readUInt32BE(9);
				const { op } = JSON.parse(unread.subarray(headerLength, headerLength + jsonLength).toString());
				const type = unread.readUInt8(4);
				const id = unread.readUInt32BE(5);
				unread = unread.subarray(4 + unread.readUInt32BE(0));

				if (type === request) {
					answer(id, op === "hello" ? helloFromLinuxBox : emptyReply);
				}
			}
		};

		opened.push(events);
		events.data(Buffer.from(`PI-ENV ${token}\n`));

		return { write, close: () => undefined };
	};

	return { opened, transport, drop: () => opened.at(-1)?.end("pi-env connection lost") };
}

/** A chat worker holding an env on a running Box of a fake Cubicle, whose lookup asks the gate as the server's does. */
async function workerOnRunningBox() {
	const chatBoxRunning = { id: boxId, name: "chat-box", size: "small", state: "running" };
	cubicle = await fakeCubicle({ connection, boxes: [chatBoxRunning] });
	const client = new Cubicle({ apiUrl: cubicle.url, apiKey: cubicle.apiKey, org });
	const gate = wakeGate();
	const daemon = boxDaemon();

	worker = new BoxConnections({
		lookup: async () => {
			await gate.admit(client, boxId);

			return chatBoxTarget;
		},
		sshConnection: () => ({ connection: new Connection({ transport: daemon.transport }), remote: () => undefined }),
		piEnvDaemons: () => {
			throw new Error("the stand-in daemon needs no upload");
		},
		RemoteExecutionEnv,
		openProcess,
		connectionFetch,
	});
	const env = await worker.env(chatBox, workspace, repoFolder, BACKGROUND_CONTEXT);
	const makeBuildFolder = () => env.createDir("/home/cubicle/repo/build", {}, BACKGROUND_CONTEXT);

	return { fake: cubicle, gate, daemon, makeBuildFolder };
}

/** The person's or loop's Pause: Cubicle pauses the Box, which ends the worker's ssh. */
function pause({
	fake,
	daemon,
}: {
	fake: Awaited<ReturnType<typeof fakeCubicle>>;
	daemon: ReturnType<typeof boxDaemon>;
}) {
	const [box] = fake.boxes;

	if (box) {
		box.state = "paused";
	}

	daemon.drop();
}

test("given the worker's connection lost to a Pause, a background request is refused and the Box isn't started", async () => {
	const { fake, daemon, makeBuildFolder } = await workerOnRunningBox();
	assert.equal((await makeBuildFolder()).ok, true);

	pause({ fake, daemon });
	const afterPause = await makeBuildFolder();

	assert.match(afterPause.ok ? "made" : afterPause.error.message, /is paused and nobody asked to wake it/);
	assert.deepEqual({ starts: fake.starts, sshOpened: daemon.opened.length }, { starts: [], sshOpened: 1 });
});

test("given the worker's connection lost to a Pause, a request after a person's message wakes the Box and reconnects", async () => {
	const { fake, gate, daemon, makeBuildFolder } = await workerOnRunningBox();
	assert.equal((await makeBuildFolder()).ok, true);

	pause({ fake, daemon });
	gate.intent(boxId);
	const afterMessage = await makeBuildFolder();

	assert.deepEqual(
		{ made: afterMessage.ok, starts: fake.starts, sshOpened: daemon.opened.length },
		{ made: true, starts: [boxId], sshOpened: 2 },
	);
});
