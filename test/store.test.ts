// A Box-per-chat project's settings persist in the store across a restart.

import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, until, Workspace } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { CubicleProject } from "../src/contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let server: TestServer;

let staged: string;

/** The plugin as a Pi loads it: its files and the Cubicle SDK, without the test's own Pi Roam. */
async function stagePlugin() {
	const dir = await mkdtemp(join(tmpdir(), "cubicle-store-plugin-"));

	for (const entry of await readdir(ROOT)) {
		if (entry === "node_modules" || entry === "test" || entry.startsWith(".")) {
			continue;
		}

		await cp(join(ROOT, entry), join(dir, entry), { recursive: true });
	}

	await cp(join(ROOT, "node_modules/@cubicle-hq"), join(dir, "node_modules/@cubicle-hq"), { recursive: true });
	return dir;
}

before(async () => {
	staged = await stagePlugin();
});

after(() => rm(staged, { recursive: true, force: true }));

beforeEach(async () => {
	const dataDir = await mkdtemp(join(tmpdir(), "cubicle-store-data-"));
	server = await testServer({ plugins: [staged], dataDir }, ctx);
});

afterEach(() => server.close(ctx));

test("given a project's repo and branch saved, a restart keeps them and the other settings' defaults", async () => {
	const savedRepo = "acme/checkout";
	const savedBranch = "release";
	const me = await owner(server, ctx);
	const pi = await server.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);

	const thing = await server.host.root(
		async (c) => {
			const { makeThing } = await c.get(Workspace, { workspace: pi });
			assert.ok(makeThing);
			const made = await makeThing({ kind: CubicleProject.name, name: "Checkout", input: {} }, c);
			const project = ids.thing(made.thing, CubicleProject);
			const ref = await c.get(CubicleProject.contract, { workspace: pi, thing: project });
			await ref.change!({ repo: savedRepo, branch: savedBranch }, c);

			return project;
		},
		ctx,
		{ principal: me },
	);

	server = await server.restart(ctx);

	const settings = await server.host.root(
		async (c) => {
			const { settings } = await c.get(CubicleProject.contract, { workspace: pi, thing });
			assert.ok(settings);
			await until(settings, (saved) => saved.repo !== "", within("the saved repo", c));

			return settings.value;
		},
		ctx,
		{ principal: me },
	);

	assert.deepEqual(settings, {
		repo: savedRepo,
		branch: savedBranch,
		size: "default",
		image: "debian-cloud",
		perChat: false,
		environment: "",
	});
});
