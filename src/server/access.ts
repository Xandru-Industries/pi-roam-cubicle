// Server-side coordinator (`CubicleAccess`) for Cubicle API calls, secrets, Box lifecycle,
// and SSH target preparation (including SSH Gateway host-key pinning into `<dataDir>/cubicle/known_hosts`).

import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { type BoxInfo, CubicleApiError } from "@cubicle-hq/sdk";
import {
	arr,
	bool,
	type Ctx,
	type FacetHost,
	int,
	invalid,
	keyed,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	Problem,
	type Reference,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import {
	acceptHostKey,
	forgetHostKey,
	type SshTarget as PiEnvTarget,
	ServerRuntime,
	scanHostKey,
} from "@earendil-works/pi-roam/v1/server";
import { reconnectMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	ApprovalLink,
	BeginConnect,
	ConfigureAccountArgs,
	ConfigureResult,
	CubicleAccountId,
	CubicleBoxId,
	CubicleBoxInput,
	ListedRemoteBox,
	PollConnect,
	SnapshotResult,
} from "../contract.ts";
import { messages } from "../messages.ts";
import { CubicleTarget } from "../own.ts";
import { boxesPlugin } from "../plugin.ts";
import { apiEndpoint, type CubicleClient, type CubicleClientFactory, defaultClientFactory } from "./client.ts";
import {
	type Approval,
	beginApproval,
	gatewayFor,
	identityPath,
	pollApproval,
	provision,
	removeFiles,
	signOut,
	unregister,
	verifyIdentity,
} from "./managed.ts";
import { problemOf } from "./problems.ts";
import { CubicleStore, emptyAccount, type StoredAccount, type StoredBox } from "./store.ts";

/** Injectable hooks for `serveAccess` (used by unit tests). */
export type AccessHooks = {
	readonly createClient?: CubicleClientFactory;
	readonly scanHostKey?: typeof scanHostKey;
	readonly acceptHostKey?: typeof acceptHostKey;
	readonly forgetHostKey?: typeof forgetHostKey;
};

/** One preview entry returned by `listPreviews` / `openPreview`. */
export const PreviewRecord = obj({
	port: int({ min: 1, max: 65_535 }),
	url: str(),
	browserUrl: opt(str()),
});
export type PreviewRecord = Static<typeof PreviewRecord>;

const ProblemDoc = obj({ problem: union([Problem, nul()]) });

const AccountProblems = boxesPlugin.document("account-problems", {
	schema: ProblemDoc,
	version: 1,
	keyed: true,
	initial: () => ({ problem: null }),
});

const BoxProblems = boxesPlugin.document("box-problems", {
	schema: ProblemDoc,
	version: 1,
	keyed: true,
	initial: () => ({ problem: null }),
});

/** Internal server coordinator contract for the Cubicle plugin. */
export const CubicleAccess = boxesPlugin.local("access", {
	version: 1,
	params: {},
	members: {
		/** Per-account last problem in memory (`null`: healthy). */
		accountProblems: keyed(ProblemDoc),
		/** Per-Box last problem in memory (`null`: healthy). */
		boxProblems: keyed(ProblemDoc),

		/** Configures the seeded Cubicle account (stores API key in `pi.secrets`). */
		beginConnect: method(obj({ account: CubicleAccountId, args: BeginConnect }), ApprovalLink),
		pollConnect: method(obj({ account: CubicleAccountId, args: PollConnect }), bool()),
		rotateKey: method(obj({ account: CubicleAccountId }), nul()),
		checkConnection: method(obj({ account: CubicleAccountId }), nul()),
		configureAccount: method(obj({ account: CubicleAccountId, args: ConfigureAccountArgs }), ConfigureResult),
		/** Removes the stored API key from `pi.secrets`. */
		disconnectAccount: method(obj({ account: CubicleAccountId }), nul()),
		/** Clears pinned SSH Gateway host keys. */
		clearGatewayTrust: method(obj({ account: CubicleAccountId }), nul()),
		/** Lists Boxes from the configured Cubicle organization. */
		listRemoteBoxes: method(obj({ account: CubicleAccountId }), arr(ListedRemoteBox)),

		/** Creates or attaches a Box during `CubicleBox`'s `making` hook. */
		makeBox: method(obj({ machine: CubicleBoxId, input: CubicleBoxInput }), nul()),
		/** Refreshes a Box's metadata from Cubicle. */
		refreshBox: method(obj({ machine: CubicleBoxId }), nul()),
		/** Starts a Box and waits until running. */
		startBox: method(obj({ machine: CubicleBoxId }), nul()),
		/** Pauses a Box. */
		pauseBox: method(obj({ machine: CubicleBoxId, includeMemory: opt(bool()) }), nul()),
		/** Takes a snapshot of a Box. */
		snapshotBox: method(obj({ machine: CubicleBoxId, name: str(), includeMemory: opt(bool()) }), SnapshotResult),
		/** Permanently deletes the remote Box on Cubicle. */
		deleteRemoteBox: method(obj({ machine: CubicleBoxId }), nul()),
		/** Cleans up local store state when a `CubicleBox` thing is deleted in Roam. */
		forgetBox: method(obj({ machine: CubicleBoxId }), nul()),

		/** Prepares an SSH connection target for a Box (pins SSH Gateway host key on first use). */
		prepareTarget: method(obj({ machine: CubicleBoxId }), CubicleTarget),
		/** Records a connection problem (or clears it with `null`) for a Box. */
		reportBoxProblem: method(
			obj({ machine: CubicleBoxId, revision: int(), problem: union([Problem, nul()]) }),
			nul(),
		),

		/** Lists Cubicle Previews for a Box (for `ForwardCarriers`). */
		listPreviews: method(obj({ machine: CubicleBoxId }), arr(PreviewRecord)),
		/** Creates/rotates a Cubicle Preview on `port` for a Box (for `ForwardCarriers`). */
		openPreview: method(obj({ machine: CubicleBoxId, port: int({ min: 1, max: 65_535 }) }), PreviewRecord),
		/** Deletes a Cubicle Preview on `port` for a Box (for `ForwardCarriers`). */
		closePreview: method(obj({ machine: CubicleBoxId, port: int({ min: 1, max: 65_535 }) }), nul()),
	},
});

const ROAM_LABEL = { "pi-roam": "true" };
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

/** Computes a compact SHA-256 fingerprint label from a list of OpenSSH known-hosts or public key lines. */
export function gatewayFingerprintOf(keys: readonly string[]): string {
	const first = keys[0];
	if (first === undefined) return "";
	const parts = first.trim().split(/\s+/);
	// Support both `<type> <base64>` and `<host> <type> <base64>` lines.
	const hasHostPrefix = parts.length >= 3 && !parts[0]!.startsWith("ssh-") && !parts[0]!.startsWith("ecdsa-");
	const keyType = hasHostPrefix ? (parts[1] ?? "") : (parts[0] ?? "");
	const blob = hasHostPrefix ? (parts[2] ?? "") : (parts[1] ?? "");
	if (blob === "") return "";
	const hash = createHash("sha256").update(Buffer.from(blob, "base64")).digest("base64").replace(/=+$/, "");
	return `${keyType} SHA256:${hash}`;
}

/** Serves `CubicleAccess` on `host`. */
export function serveAccess(host: FacetHost<PiRoamPrincipal>, hooks: AccessHooks = {}): void {
	const createClient = hooks.createClient ?? defaultClientFactory;
	const doScan = hooks.scanHostKey ?? scanHostKey;
	const doAccept = hooks.acceptHostKey ?? acceptHostKey;
	const doForget = hooks.forgetHostKey ?? forgetHostKey;

	host.serve(CubicleAccess, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const store = self.get(CubicleStore, {});
		const secrets = self.get(Secrets, {});

		const accountProblems = self.document(AccountProblems);
		const boxProblems = self.document(BoxProblems);

		const setAccountProblem = (id: CubicleAccountId, problem: Problem | null, ctx: Ctx) =>
			accountProblems.change(
				id,
				(draft) => {
					draft.problem = problem;
				},
				ctx,
			);

		const setBoxProblem = (id: CubicleBoxId, problem: Problem | null, ctx: Ctx) =>
			boxProblems.change(
				id,
				(draft) => {
					draft.problem = problem;
				},
				ctx,
			);

		const dataDir = () => join(runtime.value.dataDir, "cubicle");
		const pending = new Map<CubicleAccountId, Approval>();
		const machines = new Set<CubicleBoxId>();
		async function resetConnections(ctx: Ctx<PiRoamPrincipal>) {
			await Promise.all([...machines].map((machine) => reconnectMachine(machine, ctx)));
		}
		// Serialize account writes with target preparation, including first-use pinning.
		let writes = Promise.resolve();
		function exclusive<T>(fn: () => Promise<T>) {
			const result = writes.then(fn);
			writes = result.then(
				() => {},
				() => {},
			);
			return result;
		}
		const knownHostsPath = (managed: boolean) => join(dataDir(), managed ? "verified_hosts" : "known_hosts");
		const hostKeyAliasFor = (sshHost: string) => `cubicle-gateway-${sshHost.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

		async function findAccountId(ctx: Ctx): Promise<CubicleAccountId> {
			const meta = await store.meta.get("default", ctx);
			if (meta === undefined || meta.activeAccount === "") {
				throw invalid("args", "cubicle: no Cubicle account configured", {
					message: messages.message("notConfigured"),
				});
			}
			return meta.activeAccount as CubicleAccountId;
		}

		async function readAccount(accountId: CubicleAccountId, ctx: Ctx): Promise<StoredAccount> {
			return (await store.accounts.get(accountId, ctx)) ?? emptyAccount();
		}

		async function readBox(machine: CubicleBoxId, ctx: Ctx): Promise<StoredBox> {
			const box = await store.boxes.get(machine, ctx);
			if (box === undefined || box.boxId === "") {
				throw invalid("args", `cubicle: box ${machine} not found`, {
					message: messages.message("noBox"),
				});
			}
			return box;
		}

		async function withClient<T>(
			accountId: CubicleAccountId | undefined,
			fn: (client: CubicleClient, account: StoredAccount) => Promise<T>,
			ctx: Ctx,
		): Promise<T> {
			const id = accountId ?? (await findAccountId(ctx));
			const account = await readAccount(id, ctx);
			const endpoint = account.managed?.endpoint ?? account.apiUrl;
			if (account.apiKeyToken && endpoint && endpoint.replace(/\/+$/, "") !== apiEndpoint())
				throw new Error("Restore the original Cubicle endpoint before using this connection.");
			if (account.apiKeyToken === "") {
				throw invalid("args", "cubicle: API key not configured", {
					message: messages.message("notConfigured"),
				});
			}
			return withSecret(
				secrets,
				{ thing: id, token: account.apiKeyToken },
				async (bytes) => {
					const apiKey = DECODER.decode(bytes).trim();
					const client = createClient({
						apiKey,
						...(account.org === "" ? {} : { org: account.org }),
					});
					return fn(client, account);
				},
				ctx,
			);
		}

		async function saveBoxFromInfo(
			machine: CubicleBoxId,
			info: BoxInfo,
			previousRevision: number,
			ctx: Ctx,
		): Promise<void> {
			const stored: StoredBox = {
				boxId: info.id,
				boxName: info.name,
				org: info.org.name,
				boxState: info.state,
				size: info.size,
				sshHost: info.ssh.host ?? "",
				revision: previousRevision + 1,
			};
			await store.setBox({ thing: machine, box: stored }, ctx);
			await setBoxProblem(machine, null, ctx);
		}

		async function checkGateway(gateway: { host: string; publicKey: string }) {
			const alias = hostKeyAliasFor(gateway.host);
			const target = {
				host: gateway.host,
				hostKeyAlias: alias,
				knownHostsFile: knownHostsPath(true),
				configFile: "none",
				identityAgent: "none",
				identityFile: "none",
				user: "probe",
			};
			const line = `${alias} ${gateway.publicKey}`;
			const scanned = await doScan(target);
			if (!scanned.lines.some((value) => value.trim() === line))
				throw new Error("SSH Gateway host key does not match the Controller.");
			await doAccept(target, [line]);
			return line;
		}

		async function retire(dir: string, client: CubicleClient, key: { file: string; keyId: string }) {
			await unregister(client, key.keyId);
			await removeFiles(dir, key.file);
		}

		async function revokeToken(id: CubicleAccountId, token: string, ctx: Ctx) {
			await withSecret(secrets, { thing: id, token }, (bytes) => signOut(DECODER.decode(bytes)), ctx);
		}

		// Persist the previous identity until Cubicle confirms its removal. A retry can
		// then finish an interrupted renewal without replacing the new identity again.
		async function cleanupPrevious(id: CubicleAccountId, current: StoredAccount, client: CubicleClient, ctx: Ctx) {
			if (!current.managed?.previous) return;
			const { previous, ...managed } = current.managed;
			await retire(dataDir(), client, previous);
			if (previous.apiKeyToken) await revokeToken(id, previous.apiKeyToken, ctx);
			await store.setAccount({ thing: id, account: { ...current, managed } }, ctx);
			if (previous.apiKeyToken) await secrets.remove({ thing: id, token: previous.apiKeyToken }, ctx);
		}

		async function finishApproval(
			id: CubicleAccountId,
			current: StoredAccount,
			grant: NonNullable<Awaited<ReturnType<typeof pollApproval>>>,
			ctx: Ctx<PiRoamPrincipal>,
		) {
			const org = grant.connection.org.name;
			const connectionId = grant.connection.id;
			const client = createClient({ apiKey: grant.token, org });
			const dir = dataDir();
			let key: Awaited<ReturnType<typeof provision>> | undefined;
			let token = "";
			try {
				if (current.apiKeyToken && !current.managed) throw new Error("Disconnect the manual account first.");
				if (
					current.managed &&
					(current.managed.connectionId !== connectionId || current.managed.endpoint !== apiEndpoint())
				)
					throw new Error("Disconnect before switching organizations.");
				const gateway = await gatewayFor(client, connectionId, org);
				const line = await checkGateway(gateway);
				await cleanupPrevious(id, current, client, ctx);
				key = await provision(dir, client);
				await verifyIdentity(dir, client, key);
				const bytes = ENCODER.encode(grant.token);
				try {
					token = await secrets.put({ thing: id, value: bytes }, ctx);
				} finally {
					bytes.fill(0);
				}
				const managed = {
					...key,
					endpoint: apiEndpoint(),
					connectionId,
					expiresAt: grant.expiresAt,
					...(current.managed
						? {
								previous: {
									file: current.managed.file,
									keyId: current.managed.keyId,
									apiKeyToken: current.apiKeyToken,
								},
							}
						: {}),
				};
				const next = {
					...current,
					managed,
					org,
					apiKeyToken: token,
					sshIdentityFile: "",
					gatewayHost: gateway.host,
					gatewayHostKeys: [line],
					revision: current.revision + 1,
				};
				await store.setActiveAccount({ account: id }, ctx);
				await store.setAccount({ thing: id, account: next }, ctx);
			} catch (error) {
				if (key) await retire(dir, client, key);
				if (token) await secrets.remove({ thing: id, token }, ctx);
				await signOut(grant.token);
				throw error;
			}
			await resetConnections(ctx);
			await cleanupPrevious(id, await readAccount(id, ctx), client, ctx);
			await setAccountProblem(id, null, ctx);
		}

		return {
			accountProblems,
			boxProblems,

			beginConnect: ({ account, args }, ctx) =>
				exclusive(async () => {
					const current = await readAccount(account, ctx);
					if (current.apiKeyToken && !current.managed) throw new Error("Disconnect the manual account first.");
					const attempt = await beginApproval(args.allowDelete, ctx.abortSignal);
					pending.set(account, attempt);
					return { userCode: attempt.userCode, url: attempt.verificationUriComplete, interval: attempt.interval };
				}),
			pollConnect: ({ account, args }, ctx) =>
				exclusive(async () => {
					const attempt = pending.get(account);
					if (!attempt || attempt.userCode !== args.userCode) throw new Error("Start a new Cubicle connection.");
					const current = await readAccount(account, ctx);
					const grant = await pollApproval(attempt, ctx.abortSignal);
					if (!grant) return false;
					pending.delete(account);
					await finishApproval(account, current, grant, ctx);
					return true;
				}),
			checkConnection: ({ account }, ctx) =>
				exclusive(async () => {
					await withClient(
						account,
						async (client, current) => {
							const identity = current.managed;
							if (!identity) {
								await client.me();
								return;
							}
							const gateway = await gatewayFor(client, identity.connectionId, current.org);
							await checkGateway(gateway);
							await verifyIdentity(dataDir(), client, identity);
							await cleanupPrevious(account, current, client, ctx);
						},
						ctx,
					);
					await setAccountProblem(account, null, ctx);
					return null;
				}),
			rotateKey: ({ account }, ctx) =>
				exclusive(async () => {
					await withClient(
						account,
						async (client, current) => {
							const identity = current.managed;
							if (!identity) throw new Error("Connect with Cubicle first.");
							const dir = dataDir();
							const gateway = await gatewayFor(client, identity.connectionId, current.org);
							const line = await checkGateway(gateway);
							await cleanupPrevious(account, current, client, ctx);
							const key = await provision(dir, client);
							const managed = { ...identity, ...key, previous: { file: identity.file, keyId: identity.keyId } };
							const next = {
								...current,
								managed,
								gatewayHost: gateway.host,
								gatewayHostKeys: [line],
								revision: current.revision + 1,
							};
							try {
								await verifyIdentity(dir, client, managed);
								await store.setAccount({ thing: account, account: next }, ctx);
							} catch (error) {
								await retire(dir, client, key);
								throw error;
							}
							await resetConnections(ctx);
							await cleanupPrevious(account, next, client, ctx);
						},
						ctx,
					);
					return null;
				}),
			configureAccount: ({ account: accountId, args }, ctx) =>
				exclusive(async () => {
					const current = await readAccount(accountId, ctx);
					let nextOrg = args.org !== undefined ? args.org.trim() : current.org;
					const nextIdentity =
						args.sshIdentityFile !== undefined ? args.sshIdentityFile.trim() : current.sshIdentityFile;
					const nextSize = args.defaultSize ?? current.defaultSize;
					const nextImage = args.defaultBaseImage ?? current.defaultBaseImage;

					let token = current.apiKeyToken;
					const providedKey = args.apiKey?.trim();
					if (current.managed && (providedKey || nextIdentity || nextOrg !== current.org))
						throw new Error("Disconnect before switching to manual credentials.");
					pending.delete(accountId);

					if (providedKey) {
						try {
							const client = createClient({
								apiKey: providedKey,
								...(nextOrg === "" ? {} : { org: nextOrg }),
							});
							const me = await client.me();
							if (nextOrg === "") nextOrg = me.orgs[0]?.name ?? "";
						} catch (error) {
							await setAccountProblem(accountId, problemOf(error), ctx);
							throw error;
						}
						const keyBytes = ENCODER.encode(providedKey);
						try {
							if (token === "") {
								token = await secrets.put({ thing: accountId, value: keyBytes }, ctx);
							} else {
								await secrets.replace({ thing: accountId, token, value: keyBytes }, ctx);
							}
						} finally {
							keyBytes.fill(0);
						}
					}

					const next: StoredAccount = {
						...current,
						apiKeyToken: token,
						...(providedKey ? { apiUrl: apiEndpoint() } : {}),
						org: nextOrg,
						sshIdentityFile: nextIdentity,
						defaultSize: nextSize,
						defaultBaseImage: nextImage,
						revision: current.revision + 1,
					};
					await store.setActiveAccount({ account: accountId }, ctx);
					await store.setAccount({ thing: accountId, account: next }, ctx);
					await setAccountProblem(accountId, null, ctx);
					await resetConnections(ctx);
					return { org: nextOrg };
				}),

			disconnectAccount: ({ account }, ctx) =>
				exclusive(async () => {
					pending.delete(account);
					const current = await readAccount(account, ctx);
					const { managed, ...rest } = current;
					let warning: Problem | null = null;
					if (managed) {
						try {
							await withClient(
								account,
								async (client) => {
									await cleanupPrevious(account, current, client, ctx);
									await retire(dataDir(), client, managed);
								},
								ctx,
							);
							await revokeToken(account, current.apiKeyToken, ctx);
						} catch (error) {
							if (!(error instanceof CubicleApiError && error.status === 401)) throw error;
							// Expired or revoked credentials cannot remove remote keys.
							await removeFiles(dataDir(), managed.file);
							if (managed.previous) {
								await removeFiles(dataDir(), managed.previous.file);
								if (managed.previous.apiKeyToken)
									await secrets.remove({ thing: account, token: managed.previous.apiKeyToken }, ctx);
							}
							warning = { message: messages.message("remoteCleanup"), details: managed.fingerprint };
						}
					}
					await store.setAccount(
						{
							thing: account,
							account: {
								...rest,
								apiKeyToken: "",
								gatewayHost: "",
								gatewayHostKeys: [],
								revision: current.revision + 1,
							},
						},
						ctx,
					);
					await resetConnections(ctx);
					if (current.apiKeyToken) await secrets.remove({ thing: account, token: current.apiKeyToken }, ctx);
					await setAccountProblem(account, warning, ctx);
					return null;
				}),
			clearGatewayTrust: ({ account: accountId }, ctx) =>
				exclusive(async () => {
					const current = await readAccount(accountId, ctx);
					if (current.gatewayHost !== "") {
						const target: PiEnvTarget = {
							host: current.gatewayHost,
							knownHostsFile: knownHostsPath(!!current.managed),
							hostKeyAlias: hostKeyAliasFor(current.gatewayHost),
						};
						await doForget(target);
					}
					await store.setAccount(
						{
							thing: accountId,
							account: { ...current, gatewayHostKeys: [], gatewayHost: "", revision: current.revision + 1 },
						},
						ctx,
					);
					return null;
				}),

			listRemoteBoxes: async ({ account: accountId }, ctx) => {
				try {
					const rows = await withClient(
						accountId,
						async (client) => {
							const listed: Static<typeof ListedRemoteBox>[] = [];
							for await (const box of client.boxes.list({ labels: ROAM_LABEL, signal: ctx.abortSignal })) {
								listed.push({
									id: box.id,
									name: box.name,
									org: box.org.name,
									state: box.state,
									size: box.size,
									sshHost: box.ssh.host,
								});
							}
							return listed;
						},
						ctx,
					);
					await setAccountProblem(accountId, null, ctx);
					return rows;
				} catch (error) {
					await setAccountProblem(accountId, problemOf(error), ctx);
					throw error;
				}
			},

			makeBox: async ({ machine, input }, ctx) => {
				await withClient(
					undefined,
					async (client, account) => {
						let info: BoxInfo;
						if (input.mode === "create") {
							const size = input.size ?? account.defaultSize;
							const chosenImage = input.baseImage ?? account.defaultBaseImage;
							const created = await client.boxes.create(
								{
									...(input.boxName && input.boxName.trim() !== "" ? { name: input.boxName.trim() } : {}),
									size,
									labels: ROAM_LABEL,
									...(chosenImage !== "" ? { baseImage: chosenImage } : {}),
									...(input.pauseOnIdleSeconds !== undefined
										? { pauseOnIdleSeconds: input.pauseOnIdleSeconds }
										: {}),
									...(input.environment && input.environment.trim() !== ""
										? { environment: input.environment.trim() }
										: {}),
								},
								{ signal: ctx.abortSignal },
							);
							info = await created.info();
						} else {
							const options = { signal: ctx.abortSignal };
							info = await client.boxes.get(input.boxRef.trim(), options);
							if (info.labels["pi-roam"] !== ROAM_LABEL["pi-roam"]) {
								info = await client.boxes.update(info.id, { labels: ROAM_LABEL }, options);
							}
						}
						await saveBoxFromInfo(machine, info, 0, ctx);
					},
					ctx,
				);
				return null;
			},

			refreshBox: async ({ machine }, ctx) => {
				const box = await readBox(machine, ctx);
				try {
					const info = await withClient(undefined, (client) => client.boxes.get(box.boxId), ctx);
					await saveBoxFromInfo(machine, info, box.revision, ctx);
				} catch (error) {
					await setBoxProblem(machine, problemOf(error), ctx);
					throw error;
				}
				return null;
			},

			startBox: async ({ machine }, ctx) => {
				const box = await readBox(machine, ctx);
				try {
					const info = await withClient(
						undefined,
						(client) => client.boxes.start(box.boxId, { signal: ctx.abortSignal }),
						ctx,
					);
					await saveBoxFromInfo(machine, info, box.revision, ctx);
				} catch (error) {
					await setBoxProblem(machine, problemOf(error), ctx);
					throw error;
				}
				return null;
			},

			pauseBox: async ({ machine, includeMemory }, ctx) => {
				const box = await readBox(machine, ctx);
				try {
					const info = await withClient(
						undefined,
						(client) =>
							client.boxes.pause(box.boxId, {
								...(includeMemory === undefined ? {} : { includeMemory }),
								signal: ctx.abortSignal,
							}),
						ctx,
					);
					await saveBoxFromInfo(machine, info, box.revision, ctx);
				} catch (error) {
					await setBoxProblem(machine, problemOf(error), ctx);
					throw error;
				}
				return null;
			},

			snapshotBox: async ({ machine, name, includeMemory }, ctx) => {
				const box = await readBox(machine, ctx);
				try {
					const snap = await withClient(
						undefined,
						(client) =>
							client.boxes.snapshot(box.boxId, name, {
								...(includeMemory === undefined ? {} : { includeMemory }),
								signal: ctx.abortSignal,
							}),
						ctx,
					);
					await setBoxProblem(machine, null, ctx);
					return { id: snap.id, name: snap.name, state: snap.state };
				} catch (error) {
					await setBoxProblem(machine, problemOf(error), ctx);
					throw error;
				}
			},

			deleteRemoteBox: async ({ machine }, ctx) => {
				const box = await readBox(machine, ctx);
				try {
					await withClient(
						undefined,
						(client) => client.boxes.delete(box.boxId, { signal: ctx.abortSignal }),
						ctx,
					);
					await store.setBox(
						{ thing: machine, box: { ...box, boxState: "deleted", revision: box.revision + 1 } },
						ctx,
					);
					await setBoxProblem(machine, null, ctx);
				} catch (error) {
					await setBoxProblem(machine, problemOf(error), ctx);
					throw error;
				}
				return null;
			},

			forgetBox: async ({ machine }, ctx) => {
				machines.delete(machine);
				await store.clearBox({ thing: machine }, ctx);
				await boxProblems.retire(machine, ctx);
				return null;
			},

			prepareTarget: ({ machine }, ctx) =>
				exclusive(async () => {
					const box = await readBox(machine, ctx);
					const accountId = await findAccountId(ctx);
					let account = await readAccount(accountId, ctx);

					if (!account.apiKeyToken)
						throw invalid("args", "Cubicle disconnected", { message: messages.message("notConfigured") });
					if (account.org && account.org !== box.org) throw new Error("This Box belongs to another organization.");
					machines.add(machine);
					let revision = box.revision;
					let sshHost = box.sshHost;
					if (sshHost === "") {
						const info = await withClient(accountId, (client) => client.boxes.get(box.boxId), ctx);
						sshHost = info.ssh.host ?? "";
						revision++;
						await saveBoxFromInfo(machine, info, box.revision, ctx);
					}
					if (sshHost === "") {
						const error = invalid("args", `cubicle: box ${box.boxId} has no SSH Gateway host`, {
							message: messages.message("noSshGateway"),
						});
						await setBoxProblem(machine, problemOf(error), ctx);
						throw error;
					}

					const knownHostsFile = knownHostsPath(!!account.managed);
					const hostKeyAlias = hostKeyAliasFor(sshHost);
					await mkdir(join(runtime.value.dataDir, "cubicle"), { recursive: true, mode: 0o700 });

					if (account.managed) {
						const identity = account.managed;
						const gateway = await withClient(
							accountId,
							(client) => gatewayFor(client, identity.connectionId, account.org),
							ctx,
						);
						if (gateway.host !== sshHost) throw new Error("Box SSH Gateway differs from the verified gateway.");
						const line = `${hostKeyAlias} ${gateway.publicKey}`;
						await doAccept({ host: sshHost, knownHostsFile, hostKeyAlias }, [line]);
						if (account.gatewayHost !== sshHost || account.gatewayHostKeys[0] !== line) {
							account = {
								...account,
								gatewayHost: sshHost,
								gatewayHostKeys: [line],
								revision: account.revision + 1,
							};
							await store.setAccount({ thing: accountId, account }, ctx);
						}
						return {
							host: sshHost,
							user: box.boxId,
							identityFile: identityPath(dataDir(), identity.file),
							configFile: "none",
							identityAgent: "none",
							knownHostsFile,
							hostKeyAlias,
							revision: revision + account.revision,
						};
					}
					const piTarget: PiEnvTarget = {
						host: sshHost,
						user: box.boxId,
						...(account.sshIdentityFile === "" ? {} : { identityFile: account.sshIdentityFile }),
						knownHostsFile,
						hostKeyAlias,
					};

					let pinnedLines = account.gatewayHost === sshHost ? account.gatewayHostKeys : [];
					if (pinnedLines.length === 0) {
						const scanned = await doScan(piTarget);
						pinnedLines = [...scanned.lines];
						account = {
							...account,
							gatewayHost: sshHost,
							gatewayHostKeys: pinnedLines,
							revision: account.revision + 1,
						};
						await store.setAccount({ thing: accountId, account }, ctx);
					}
					await doAccept(piTarget, pinnedLines);

					return {
						host: sshHost,
						user: box.boxId,
						...(account.sshIdentityFile === "" ? {} : { identityFile: account.sshIdentityFile }),
						knownHostsFile,
						hostKeyAlias,
						revision: revision + account.revision,
					};
				}),

			reportBoxProblem: async ({ machine, revision, problem }, ctx) => {
				const box = await store.boxes.get(machine, ctx);
				if (box === undefined) return null;
				const accountId = await findAccountId(ctx).catch(() => undefined);
				const account = accountId === undefined ? emptyAccount() : await readAccount(accountId, ctx);
				if (box.revision + account.revision === revision) {
					await setBoxProblem(machine, problem, ctx);
				}
				return null;
			},

			listPreviews: async ({ machine }, ctx) => {
				const box = await readBox(machine, ctx);
				return withClient(
					undefined,
					async (client) => {
						const previews = await client.boxes.previews(box.boxId).list();
						return previews.map((p) => ({ port: p.port, url: p.url }));
					},
					ctx,
				);
			},

			openPreview: async ({ machine, port }, ctx) => {
				const box = await readBox(machine, ctx);
				return withClient(
					undefined,
					async (client) => {
						const created = await client.boxes.previews(box.boxId).create(port);
						return { port: created.port, url: created.url, browserUrl: created.browserUrl };
					},
					ctx,
				);
			},

			closePreview: async ({ machine, port }, ctx) => {
				const box = await readBox(machine, ctx);
				await withClient(undefined, (client) => client.boxes.previews(box.boxId).delete(port), ctx);
				return null;
			},
		};
	});
}

/** Helper type for references to `CubicleAccess`. */
export type CubicleAccessRef = Reference<typeof CubicleAccess>;
