// A build a Pi restart cuts off carries on at its saved phase, through the Build member and the server's own job.

import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { CubicleAccount, type CubicleAccountId, CubicleProject, type CubicleProjectId } from "../src/contract.ts";
import { CubicleStore } from "../src/server/store.ts";
import { fakeCubicle } from "./fake-cubicle.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const connection = { id: "connection-1", applicationId: "pi-roam", org: { name: "acme" }, permissions: ["boxes:exec"] };
const helloWorld = { repo: "octocat/Hello-World", branch: "master" };
// Enough refusals that the build still waits to delete its builder when the Pi restarts.
const refusalsUntilRestart = 1000;

let server: TestServer | undefined;
let cubicle: Awaited<ReturnType<typeof fakeCubicle>> | undefined;
let staged = "";

afterEach(async () => {
	await server?.close(ctx);
	await cubicle?.close();
	await rm(staged, { recursive: true, force: true });
	delete process.env.CUBICLE_API_URL;
});

/** The plugin as a Pi loads it: its files and the Cubicle SDK, without the test's own Pi Roam. */
async function stagePlugin() {
	const dir = await mkdtemp(join(tmpdir(), "cubicle-build-plugin-"));
	for (const entry of await readdir(ROOT)) {
		if (entry === "node_modules" || entry === "test" || entry.startsWith(".")) continue;
		await cp(join(ROOT, entry), join(dir, entry), { recursive: true });
	}
	await cp(join(ROOT, "node_modules/@cubicle-hq"), join(dir, "node_modules/@cubicle-hq"), { recursive: true });
	await cp(join(ROOT, "node_modules/yaml"), join(dir, "node_modules/yaml"), { recursive: true });
	return dir;
}

type ProjectAt = { on: TestServer; pi: WorkspaceId; thing: CubicleProjectId; phase: string };

/** Hello World's project settings once its build reached `phase` on server `on`. */
async function projectAt({ on, pi, thing, phase }: ProjectAt) {
	const me = await owner(on, ctx);
	return on.host.root(
		async (c) => {
			const project = await c.get(CubicleProject.contract, { workspace: pi, thing });
			await until(project.settings!, (settings) => settings.build.phase === phase, within(phase, c));
			return project.settings!.value;
		},
		ctx,
		{ principal: me },
	);
}

test("given a build waiting to delete its builder when the Pi restarts, it ends ready on its first builder and snapshot", async () => {
	const fake = await fakeCubicle({ connection, deletesRefusedWhileUploading: refusalsUntilRestart });
	cubicle = fake;
	process.env.CUBICLE_API_URL = fake.url;
	staged = await stagePlugin();
	const firstServer = await testServer({ plugins: [staged] }, ctx);
	server = firstServer;
	const me = await owner(firstServer, ctx);
	const pi = await firstServer.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);
	// The API key goes into Pi's file vault, which seeds after the server starts.
	await firstServer.host.root(async (c) => {
		const vault = await c.get(OneThing, { kind: FileVaultKind.name });
		await until(vault.thing, (vaultThing) => vaultThing !== "", within("the file vault", c));
	}, ctx);
	const thing = await firstServer.host.root(
		async (c) => {
			const account = (await (await c.get(CubicleStore, {})).meta.get("default", c))?.activeAccount;
			const cubicleAccount = await c.get(CubicleAccount.contract, {
				workspace: pi,
				thing: account as CubicleAccountId,
			});
			await cubicleAccount.configure!({ apiKey: fake.apiKey }, c);
			const made = await (await c.get(Workspace, { workspace: pi })).makeThing!(
				{ kind: CubicleProject.name, name: "Hello World", input: {} },
				c,
			);
			// SAFETY: makeThing made a thing of the CubicleProject kind.
			const project = await c.get(CubicleProject.contract, { workspace: pi, thing: made.thing as CubicleProjectId });
			await project.change!(helloWorld, c);
			await project.build!({}, c);
			return made.thing as CubicleProjectId;
		},
		ctx,
		{ principal: me },
	);
	await projectAt({ on: firstServer, pi, thing, phase: "deleting" });

	const restarted = await firstServer.restart(ctx);
	server = restarted;
	fake.refuseDeletes(0);
	const project = await projectAt({ on: restarted, pi, thing, phase: "ready" });

	assert.equal(fake.made.length, 1);
	assert.deepEqual(fake.boxes, []);
	assert.deepEqual(fake.snapshots, [{ id: project.snapshot, name: `pi-roam-${thing}`, includeMemory: false }]);
});
