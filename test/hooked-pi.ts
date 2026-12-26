// The plugin staged as a Pi loads it, and a Pi signed in to Cubicle with one Box attached, for the Box hooks' tests.

import assert from "node:assert/strict";
import { cp, mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, until, Workspace } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { CubicleAccount, type CubicleAccountId, CubicleBox, type CubicleBoxId } from "../src/contract.ts";
import { CubicleStore } from "../src/server/store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Narrows a thing ID to its kind's ID, which Pi Roam's own types don't carry. */
function assertThingOf<Id extends string>(thing: string | undefined): asserts thing is Id {
	assert.ok(thing);
}

/** The plugin's files and its runtime dependencies, without the test's own Pi Roam. */
export async function stagePlugin() {
	const plugin = await mkdtemp(join(tmpdir(), "cubicle-hooks-plugin-"));

	for (const entry of await readdir(ROOT)) {
		if (entry !== "node_modules" && entry !== "test" && !entry.startsWith(".")) {
			await cp(join(ROOT, entry), join(plugin, entry), { recursive: true });
		}
	}

	for (const dependency of ["@cubicle-hq", "yaml"]) {
		await cp(join(ROOT, "node_modules", dependency), join(plugin, "node_modules", dependency), { recursive: true });
	}

	return plugin;
}

/** Signs the Pi in with `apiKey` and attaches Cubicle Box `boxRef` at Pi; answers its machine. */
export async function attachAtPi(server: TestServer, { apiKey, boxRef }: { apiKey: string; boxRef: string }) {
	return server.host.root(
		async (c) => {
			const pi = await (await c.get(Things, {})).pi({}, c);
			// The API key goes into Pi's file vault, which seeds after the server starts.
			await until((await c.get(OneThing, { kind: FileVaultKind.name })).thing, (v) => v !== "", c);
			const account = (await (await c.get(CubicleStore, {})).meta.get("default", c))?.activeAccount;

			// The store seeds the active account with the CubicleAccount thing's ID.
			assertThingOf<CubicleAccountId>(account);

			const { configure } = await c.get(CubicleAccount.contract, { workspace: pi, thing: account });
			const { makeThing } = await c.get(Workspace, { workspace: pi });

			assert.ok(configure && makeThing);
			await configure({ apiKey }, c);

			const input = { kind: CubicleBox.name, name: "Hooked Box", input: { mode: "attach", boxRef } };
			const { thing } = await makeThing(input, c);

			assertThingOf<CubicleBoxId>(thing);

			return thing;
		},
		ctx,
		{ principal: await owner(server, ctx) },
	);
}
