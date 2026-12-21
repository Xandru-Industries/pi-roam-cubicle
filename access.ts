// Server-side coordinator (`CubicleAccess`) for Cubicle API calls, secrets, Box lifecycle,
// and SSH target preparation (including SSH Gateway host-key pinning into `<dataDir>/cubicle/known_hosts`).

import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { BoxInfo } from "@cubicle-hq/sdk";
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
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { type CubicleClient, type CubicleClientFactory, defaultClientFactory } from "./client.ts";
import {
	ConfigureAccountArgs,
	ConfigureResult,
	CubicleAccountId,
	CubicleBoxId,
	CubicleBoxInput,
	ListedRemoteBox,
	SnapshotResult,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { CubicleTarget } from "./own.ts";
import { boxesPlugin } from "./plugin.ts";
import { problemOf } from "./problems.ts";
import { CubicleStore, DEFAULT_API_URL, emptyAccount, type StoredAccount, type StoredBox } from "./store.ts";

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

		const knownHostsPath = () => join(runtime.value.dataDir, "cubicle", "known_hosts");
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
						apiUrl: account.apiUrl || DEFAULT_API_URL,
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

		return {
			accountProblems,
			boxProblems,

			configureAccount: async ({ account: accountId, args }, ctx) => {
				const current = await readAccount(accountId, ctx);
				const nextUrl = (args.apiUrl ?? current.apiUrl).trim() || DEFAULT_API_URL;
				let nextOrg = args.org !== undefined ? args.org.trim() : current.org;
				const nextIdentity =
					args.sshIdentityFile !== undefined ? args.sshIdentityFile.trim() : current.sshIdentityFile;
				const nextSize = args.defaultSize ?? current.defaultSize;
				const nextImage = args.defaultBaseImage ?? current.defaultBaseImage;

				let token = current.apiKeyToken;
				const providedKey = args.apiKey?.trim();

				if (token && !providedKey && nextUrl !== current.apiUrl) {
					throw invalid("args", "cubicle: changing the API URL requires a new API key", {
						message: messages.message("apiKeyRequired"),
					});
				}
				if (providedKey) {
					try {
						const client = createClient({
							apiKey: providedKey,
							apiUrl: nextUrl,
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
					apiUrl: nextUrl,
					org: nextOrg,
					sshIdentityFile: nextIdentity,
					defaultSize: nextSize,
					defaultBaseImage: nextImage,
					revision: current.revision + 1,
				};
				await store.setActiveAccount({ account: accountId }, ctx);
				await store.setAccount({ thing: accountId, account: next }, ctx);
				await setAccountProblem(accountId, null, ctx);
				return { org: nextOrg, apiUrl: nextUrl };
			},

			disconnectAccount: async ({ account: accountId }, ctx) => {
				const current = await readAccount(accountId, ctx);
				if (current.apiKeyToken !== "") {
					await secrets.remove({ thing: accountId, token: current.apiKeyToken }, ctx);
				}
				await store.setAccount(
					{
						thing: accountId,
						account: { ...current, apiKeyToken: "", revision: current.revision + 1 },
					},
					ctx,
				);
				await setAccountProblem(accountId, null, ctx);
				return null;
			},

			clearGatewayTrust: async ({ account: accountId }, ctx) => {
				const current = await readAccount(accountId, ctx);
				if (current.gatewayHost !== "") {
					const target: PiEnvTarget = {
						host: current.gatewayHost,
						knownHostsFile: knownHostsPath(),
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
			},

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
				await store.clearBox({ thing: machine }, ctx);
				await boxProblems.retire(machine, ctx);
				return null;
			},

			prepareTarget: async ({ machine }, ctx) => {
				const box = await readBox(machine, ctx);
				const accountId = await findAccountId(ctx);
				let account = await readAccount(accountId, ctx);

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

				const knownHostsFile = knownHostsPath();
				const hostKeyAlias = hostKeyAliasFor(sshHost);
				await mkdir(join(runtime.value.dataDir, "cubicle"), { recursive: true, mode: 0o700 });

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
			},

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
