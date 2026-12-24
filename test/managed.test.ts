// The sign-in's permissions: a grant without Box commands and deletion still reaches Boxes, and asks to reconnect.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Cubicle } from "@cubicle-hq/sdk";
import { gatewayFor, missingPermissionsProblem } from "../src/server/managed.ts";
import { type FakeConnection, fakeCubicle, fakeGatewayKey } from "./fake-cubicle.ts";

const org = "acme";
const connectionId = "connection-1";
const grantAt761511e = ["boxes:read", "boxes:write", "boxes:connect", "environments:read", "environments:use"];
const fakeGatewayHost = "ssh.cubicle.sh";
const commandsAndDeletion = ["boxes:exec", "boxes:delete"] as const;

let cubicle: Awaited<ReturnType<typeof fakeCubicle>> | undefined;

afterEach(() => cubicle?.close());

async function gatewayForGrant({ permissions }: { permissions: string[] }) {
	const connection: FakeConnection = { id: connectionId, applicationId: "pi-roam", org: { name: org }, permissions };

	cubicle = await fakeCubicle({ connection });

	return gatewayFor(new Cubicle({ apiKey: cubicle.apiKey, apiUrl: cubicle.url, org }), connectionId, org);
}

test("given the grant 761511e asked for, gatewayFor still returns the gateway and names commands and deletion as missing", async () => {
	const gateway = await gatewayForGrant({ permissions: grantAt761511e });

	assert.deepEqual(gateway, { host: fakeGatewayHost, publicKey: fakeGatewayKey, missing: commandsAndDeletion });
});

test("given a grant with commands and deletion, gatewayFor names nothing missing", async () => {
	const gateway = await gatewayForGrant({ permissions: [...grantAt761511e, ...commandsAndDeletion] });

	assert.deepEqual(gateway, { host: fakeGatewayHost, publicKey: fakeGatewayKey, missing: [] });
});

test("given commands and deletion missing, the account problem asks to reconnect and names both", () => {
	assert.deepEqual(missingPermissionsProblem(commandsAndDeletion), {
		message: { namespace: "cubicle.boxes", key: "reconnectForPermissions", params: ["boxes:exec and boxes:delete"] },
		details: "boxes:exec and boxes:delete",
	});
});

test("given nothing missing, there is no account problem", () => {
	assert.equal(missingPermissionsProblem([]), null);
});
