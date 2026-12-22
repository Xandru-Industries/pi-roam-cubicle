// Integration test for `cubicle.boxes` loaded into a real Pi Roam `testServer`
// against a local fake Cubicle HTTP API server.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, until, Workspace } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import {
	CubicleAccount,
	type CubicleAccountId,
	CubicleBox,
	type CubicleBoxId,
	CubiclePreview,
	type CubiclePreviewId,
} from "../src/contract.ts";
import { CubicleAccess } from "../src/server/access.ts";
import { CubicleStore } from "../src/server/store.ts";

const gatewayKey = `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${"A".repeat(43)}`;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BOX_ID = "11111111-2222-3333-4444-555555555555";

/** Starts a minimal local HTTP server implementing the Cubicle v1 endpoints used by `@cubicle-hq/sdk`. */
async function startFakeCubicleApi() {
	const keys = new Map<string, { id: string; publicKey: string; fingerprint: string }>();
	const gateway = { host: "ssh.cubicle.sh", publicKey: gatewayKey };
	const connection = {
		id: "app1",
		applicationId: "pi-roam",
		org: { name: "acme" },
		permissions: ["boxes:read", "boxes:write", "boxes:connect"],
	};
	const logouts: string[] = [];
	let grants = 0;
	let boxState = "running";
	let boxName = "dev-box";
	let deleted = false;
	let labels: Record<string, string> = { team: "dev" };
	const previews = new Map<number, { port: number; url: string; browserUrl: string; token: string }>();

	const boxPayload = () => ({
		id: BOX_ID,
		name: boxName,
		createdBy: { id: "u1", identity: "acme/api" },
		org: { id: "o1", name: "acme" },
		size: "small",
		baseImage: "debian-cloud",
		environment: null,
		labels,
		state: boxState,
		memorySaved: boxState === "paused",
		failure: null,
		pauseAt: null,
		pauseOnIdleSeconds: null,
		lastActivityAt: null,
		sourceSnapshotId: null,
		forkedFrom: null,
		expiresAt: null,
		ssh: {
			user: "cubicle",
			host: "ssh.cubicle.sh",
			command: `ssh ${BOX_ID}@ssh.cubicle.sh`,
			hostname: `${boxName}.acme.cubicle.sh`,
			hostKey: null,
		},
		createdAt: "2026-12-21T00:00:00Z",
	});

	const server: Server = createServer(async (req, res) => {
		const url = new URL(req.url ?? "/", "http://127.0.0.1");
		const method = req.method ?? "GET";
		const chunks: Buffer[] = [];
		for await (const chunk of req) chunks.push(chunk as Buffer);
		const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};

		const json = (status: number, data: unknown) => {
			res.writeHead(status, { "content-type": "application/json" });
			res.end(JSON.stringify(data));
		};

		if (url.pathname === "/v1/auth/device") {
			assert.equal(body.clientId, "pi-roam");
			assert.deepEqual(body.scope, connection.permissions);
			return json(200, {
				deviceCode: "private",
				userCode: "1234",
				verificationUriComplete: "https://example.org/approve",
				expiresIn: 60,
				interval: 1,
			});
		}
		if (url.pathname === "/v1/auth/device/token") {
			assert.equal(body.deviceCode, "private");
			return json(200, {
				token: `cbk_managed${++grants}`,
				tokenType: "api_key",
				expiresAt: new Date(Date.now() + 60000).toISOString(),
				connection,
			});
		}
		const auth = req.headers.authorization;
		const managed = auth?.startsWith("Bearer cbk_managed");
		if (managed && auth && !logouts.includes(auth)) {
			if (url.pathname === "/v1/auth/logout") {
				logouts.push(auth);
				return json(204, {});
			}
			if (url.pathname === "/v1/ssh-keys") {
				if (method === "GET") return json(200, { items: [...keys.values()], next: null });
				const id = body.publicKey.split(" ")[2];
				const key = { id, publicKey: body.publicKey.split(" ").slice(0, 2).join(" "), fingerprint: `SHA256:${id}` };
				keys.set(id, key);
				return json(201, key);
			}
			if (method === "DELETE" && url.pathname.startsWith("/v1/ssh-keys/")) {
				return keys.delete(url.pathname.split("/").at(-1)!)
					? json(204, {})
					: json(404, { error: { code: "not_found", message: "Gone" } });
			}
		} else if (auth !== "Bearer cb_live_test_key") {
			return json(401, { error: { code: "unauthenticated", message: "Invalid API key" } });
		}

		if (method === "GET" && url.pathname === "/v1/me") {
			return json(200, {
				...(managed ? { apiKey: { connection }, sshGateway: gateway } : {}),
				id: "key-1",
				identity: "acme/api",
				scope: "write",
				orgs: [{ id: "o1", name: "acme" }],
			});
		}

		if (method === "GET" && url.pathname === "/v1/boxes") {
			const matches = url.searchParams.getAll("label").every((filter) => {
				const [key, value] = filter.split(":");
				return key !== undefined && labels[key] === value;
			});
			return json(200, { items: deleted || !matches ? [] : [boxPayload()], next: null });
		}

		if (method === "POST" && url.pathname === "/v1/boxes") {
			labels = body.labels ?? {};
			boxName = body.name ?? "dev-box";
			boxState = "running";
			deleted = false;
			return json(201, boxPayload());
		}

		if (method === "PATCH" && url.pathname === `/v1/boxes/${BOX_ID}`) {
			Object.assign(labels, body.labels);
			return json(200, boxPayload());
		}
		if (method === "GET" && url.pathname === `/v1/boxes/${BOX_ID}`) {
			if (deleted) return json(404, { error: { code: "not_found", message: "Box deleted" } });
			return json(200, boxPayload());
		}

		if (method === "POST" && url.pathname === `/v1/boxes/${BOX_ID}/pause`) {
			boxState = "paused";
			return json(200, boxPayload());
		}

		if (method === "POST" && url.pathname === `/v1/boxes/${BOX_ID}/start`) {
			boxState = "running";
			return json(200, boxPayload());
		}

		if (method === "POST" && url.pathname === `/v1/boxes/${BOX_ID}/snapshots`) {
			return json(201, {
				id: "snap-1",
				name: body.name ?? "snap",
				boxId: BOX_ID,
				state: "complete",
				size: "small",
				memorySaved: true,
				createdAt: "2026-12-21T00:00:00Z",
			});
		}

		if (method === "DELETE" && url.pathname === `/v1/boxes/${BOX_ID}`) {
			deleted = true;
			boxState = "deleting";
			res.writeHead(204);
			res.end();
			return;
		}

		if (method === "GET" && url.pathname === `/v1/boxes/${BOX_ID}/previews`) {
			return json(200, { previews: [...previews.values()] });
		}

		if (method === "POST" && url.pathname === `/v1/boxes/${BOX_ID}/previews`) {
			const port = Number(body.port);
			const p = {
				port,
				url: `https://p${port}.preview.cubicle.sh`,
				token: `tok-${port}`,
				browserUrl: `https://p${port}.preview.cubicle.sh/_cubicle/auth#tok-${port}`,
			};
			previews.set(port, p);
			return json(201, p);
		}

		const delPreview = /^\/v1\/boxes\/[^/]+\/previews\/(\d+)$/.exec(url.pathname);
		if (method === "DELETE" && delPreview !== null) {
			previews.delete(Number(delPreview[1]));
			res.writeHead(204);
			res.end();
			return;
		}

		json(404, { error: { code: "not_found", message: `Unhandled ${method} ${url.pathname}` } });
	});

	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return {
		keys,
		gateway,
		logouts,
		apiUrl: `http://127.0.0.1:${port}`,
		get labels() {
			return labels;
		},
		get deleted() {
			return deleted;
		},
		close: () => {
			server.closeAllConnections();
			return new Promise<void>((resolve) => server.close(() => resolve()));
		},
	};
}

async function stagePluginDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "cubicle-plugin-test-"));
	for (const entry of await readdir(ROOT)) {
		if (entry === "node_modules" || entry.startsWith(".") || entry === "test" || entry.endsWith(".tgz")) continue;
		await cp(join(ROOT, entry), join(dir, entry), { recursive: true });
	}
	// Expose runtime dependency `@cubicle-hq/sdk` without `@earendil-works/pi-roam` (which the server provides).
	await mkdir(join(dir, "node_modules"), { recursive: true });
	await cp(join(ROOT, "node_modules", "@cubicle-hq"), join(dir, "node_modules", "@cubicle-hq"), { recursive: true });
	await rename(join(dir, "src/server.ts"), join(dir, "src/fixture.ts"));
	await writeFile(
		join(dir, "src/server.ts"),
		`import {cubicleServer} from "./fixture.ts";
export default cubicleServer({scanHostKey:async target=>({lines:[target.hostKeyAlias+" ${gatewayKey}"],fingerprints:[]})});`,
	);
	return dir;
}

describe("cubicle.boxes integration", () => {
	let api: Awaited<ReturnType<typeof startFakeCubicleApi>>;
	let server: TestServer;
	let stagedDir: string;
	let previousApiUrl: string | undefined;

	beforeEach(async () => {
		api = await startFakeCubicleApi();
		previousApiUrl = process.env.CUBICLE_API_URL;
		process.env.CUBICLE_API_URL = api.apiUrl;
		stagedDir = await stagePluginDir();
		server = await testServer({ plugins: [stagedDir] }, ctx);
	});

	afterEach(async () => {
		await server?.close(ctx);
		await api?.close();
		if (previousApiUrl === undefined) {
			delete process.env.CUBICLE_API_URL;
		} else {
			process.env.CUBICLE_API_URL = previousApiUrl;
		}
		if (stagedDir) await rm(stagedDir, { recursive: true, force: true });
	});

	async function configureAccount() {
		const me = await owner(server, ctx);
		const pi = await server.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);
		// Wait for the built-in secrets file vault to finish seeding.
		await server.host.root(async (c) => {
			const vault = await c.get(OneThing, { kind: FileVaultKind.name });
			await until(vault.thing, (thing) => thing !== "", within("the file vault", c));
		}, ctx);

		// Read the seeded CubicleAccount id recorded in CubicleStore.
		const accountId = await server.host.root(async (c) => {
			const store = await c.get(CubicleStore, {});
			const meta = await store.meta.get("default", c);
			assert.ok(meta && meta.activeAccount !== "", "seeded account recorded");
			return meta.activeAccount as CubicleAccountId;
		}, ctx);

		await server.host.root(
			async (c) => {
				const account = await c.get(CubicleAccount.contract, { workspace: pi, thing: accountId });
				await until(account.configured!, (v) => v === false, within("unconfigured", c));
				const res = await account.configure!(
					{
						apiKey: "cb_live_test_key",
						sshIdentityFile: "/tmp/id_ed25519",
						defaultSize: "small",
					},
					c,
				);
				assert.equal(res.org, "acme");
				await until(account.configured!, (v) => v === true, within("configured", c));
				await until(account.org!, (v) => v === "acme", within("org", c));
			},
			ctx,
			{ principal: me },
		);
		return { me, pi, accountId };
	}

	it("pins the controller gateway, rotates an isolated identity, and blocks cached targets on disconnect", async () => {
		const { me, pi, accountId } = await configureAccount();
		const machine = await server.host.root(
			async (c) => {
				const account = await c.get(CubicleAccount.contract, { workspace: pi, thing: accountId });
				await account.disconnect!({}, c);
				const approve = async () => {
					const result = await account.beginConnect!({ allowDelete: false }, c);
					assert.equal("deviceCode" in result, false);
					await new Promise((resolve) => setTimeout(resolve, result.interval + 50));
					return account.pollConnect!({ userCode: result.userCode }, c);
				};
				api.gateway.publicKey = `${gatewayKey.slice(0, -1)}B`;
				await assert.rejects(approve);
				assert.equal(api.keys.size, 0);
				assert.equal(api.logouts.length, 1);
				api.gateway.publicKey = gatewayKey;
				assert.equal(await approve(), true);
				await account.checkConnection!({}, c);
				const beforeRenewal = [...api.keys.keys()][0]!;
				assert.equal(await approve(), true);
				assert.equal(api.keys.has(beforeRenewal), false);
				assert.equal(api.keys.size, 1);
				assert.deepEqual(api.logouts, ["Bearer cbk_managed1", "Bearer cbk_managed2"]);
				const ws = await c.get(Workspace, { workspace: pi });
				return (
					await ws.makeThing!(
						{ kind: CubicleBox.name, name: "Managed", input: { mode: "attach", boxRef: BOX_ID } },
						c,
					)
				).thing as CubicleBoxId;
			},
			ctx,
			{ principal: me },
		);
		const target = () =>
			server.host.root(async (c) => (await c.get(CubicleAccess, {})).prepareTarget({ machine }, c), ctx);
		const first = await target();
		assert.equal(first.configFile, "none");
		assert.equal(first.identityAgent, "none");
		assert.equal((await stat(first.identityFile!)).mode & 0o777, 0o600);
		assert.equal(api.keys.size, 1);
		const key = [...api.keys.keys()][0]!;
		await server.host.root(
			async (c) => {
				const account = await c.get(CubicleAccount.contract, { workspace: pi, thing: accountId });
				await account.rotateKey!({}, c);
			},
			ctx,
			{ principal: me },
		);
		assert.equal(api.keys.has(key), false);
		assert.equal(api.keys.size, 1);
		await assert.rejects(stat(first.identityFile!), { code: "ENOENT" });
		const second = await target();
		assert.notEqual(first.identityFile, second.identityFile);
		await server.host.root(
			async (c) => {
				const account = await c.get(CubicleAccount.contract, { workspace: pi, thing: accountId });
				await account.disconnect!({}, c);
			},
			ctx,
			{ principal: me },
		);
		await assert.rejects(stat(second.identityFile!), { code: "ENOENT" });
		assert.equal(api.keys.size, 0);
		assert.equal(api.logouts.length, 3);
		await assert.rejects(target);
	});
	it("removes local access and warns about remote cleanup after token revocation", async () => {
		const { me, pi, accountId } = await configureAccount();
		await server.host.root(
			async (c) => {
				const account = await c.get(CubicleAccount.contract, { workspace: pi, thing: accountId });
				await account.disconnect!({}, c);
				const approval = await account.beginConnect!({ allowDelete: false }, c);
				await new Promise((resolve) => setTimeout(resolve, approval.interval + 50));
				assert.equal(await account.pollConnect!({ userCode: approval.userCode }, c), true);
				const key = [...api.keys.values()][0]!;
				api.logouts.push("Bearer cbk_managed1");
				await assert.rejects(account.checkConnection!({}, c));
				await account.disconnect!({}, c);
				await until(account.configured!, (value) => !value, within("disconnected", c));
				await until(
					account.problem!,
					(value) => value?.details === key.fingerprint,
					within("remote cleanup notice", c),
				);
				assert.equal(api.keys.size, 1);
			},
			ctx,
			{ principal: me },
		);
	});
	it("lists only labeled Boxes after attachment", async () => {
		const { me, pi, accountId } = await configureAccount();
		await server.host.root(
			async (c) => {
				const account = await c.get(CubicleAccount.contract, { workspace: pi, thing: accountId });
				assert.deepEqual(await account.listRemoteBoxes!({}, c), []);
				const ws = await c.get(Workspace, { workspace: pi });
				await ws.makeThing!(
					{ kind: CubicleBox.name, name: "Attached", input: { mode: "attach", boxRef: BOX_ID } },
					c,
				);
				const remote = await account.listRemoteBoxes!({}, c);
				assert.deepEqual(api.labels, { team: "dev", "pi-roam": "true" });
				assert.equal(remote.length, 1);
				assert.equal(remote[0]?.name, "dev-box");
			},
			ctx,
			{ principal: me },
		);
	});
	it("creates a labeled Box, manages its lifecycle, and disconnects", async () => {
		const { me, pi, accountId } = await configureAccount();
		const { thing: boxThingId } = await server.host.root(
			async (c) => {
				const ws = await c.get(Workspace, { workspace: pi });
				return ws.makeThing!(
					{
						kind: CubicleBox.name,
						name: "My Dev Box",
						input: { mode: "create", boxName: "my-dev", size: "small" },
					},
					c,
				);
			},
			ctx,
			{ principal: me },
		);

		await server.host.root(
			async (c) => {
				const box = await c.get(CubicleBox.contract, { workspace: pi, thing: boxThingId as CubicleBoxId });
				await until(box.boxId!, (v) => v === BOX_ID, within("boxId", c));
				await until(box.boxName!, (v) => v === "my-dev", within("boxName", c));
				await until(box.boxState!, (v) => v === "running", within("running", c));
				await until(box.sshHost!, (v) => v === "ssh.cubicle.sh", within("sshHost", c));

				assert.deepEqual(api.labels, { "pi-roam": "true" });
				const account = await c.get(CubicleAccount.contract, { workspace: pi, thing: accountId });
				const listed = await account.listRemoteBoxes!({}, c);
				assert.equal(listed[0]?.name, "my-dev");
				await box.pause!({ includeMemory: true }, c);
				await until(box.boxState!, (v) => v === "paused", within("paused", c));

				await box.start!({}, c);
				await until(box.boxState!, (v) => v === "running", within("started", c));

				const snap = await box.snapshot!({ name: "checkpoint-1" }, c);
				assert.equal(snap.name, "checkpoint-1");
				assert.equal(snap.state, "complete");

				const ws = await c.get(Workspace, { workspace: pi });
				const { thing: previewId } = await ws.makeThing!(
					{
						kind: CubiclePreview.name,
						name: "App :3000",
						input: { box: boxThingId as CubicleBoxId, port: 3000, path: "/dashboard" },
					},
					c,
				);
				const preview = await c.get(CubiclePreview.contract, {
					workspace: pi,
					thing: previewId as CubiclePreviewId,
				});
				await until(
					preview.url!,
					(v) => v.includes("/_cubicle/auth?next=%2Fdashboard#tok-3000"),
					within("preview url", c),
				);
				await preview.navigate!({ path: "/settings" }, c);
				await until(
					preview.url!,
					(v) => v.includes("/_cubicle/auth?next=%2Fsettings#tok-3000"),
					within("navigated preview url", c),
				);

				await box.deleteRemote!({}, c);
				await until(box.boxState!, (v) => v === "deleted", within("deleted", c));
			},
			ctx,
			{ principal: me },
		);
		assert.equal(api.deleted, true);

		await server.host.root(
			async (c) => {
				const account = await c.get(CubicleAccount.contract, { workspace: pi, thing: accountId });
				await account.disconnect!({}, c);
				await until(account.configured!, (v) => v === false, within("disconnected", c));
			},
			ctx,
			{ principal: me },
		);
	});
});
