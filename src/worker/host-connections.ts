// Session worker's SSH connections for `CubicleBox` (`MachineEnvs`):
// keeps one `pi-env` SSH connection per Box while its prepared target stays the same,
// and replaces it whenever the Box or account revision changes. A lost connection starts again only once the server's
// wake gate lets it, so a reconnect can't wake a Box a person or the loop just paused.

import { BACKGROUND_CONTEXT, type Context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	Connection,
	type ConnectionFetch,
	type connectionFetch,
	type ExecutionEnv,
	type openProcess,
	type RemoteExecutionEnv,
	type RemoteInfo,
} from "@earendil-works/pi-roam/v1/worker";
import type { MachineProcess, MachineProcessOptions } from "@earendil-works/pi-roam/v1/worker/environments";
import type { HarnessLocation } from "@earendil-works/pi-roam/v1/worker/harness";
import type { CubicleBoxId } from "../contract.ts";
import type { CubicleTarget } from "../own.ts";
import { type CubicleSshConnecting, connectToBox, filesOf } from "../shared/ssh-connection.ts";

/** Runtime dependencies for `BoxConnections`. */
export type BoxConnecting = CubicleSshConnecting & {
	readonly lookup: (machine: CubicleBoxId, workspace: WorkspaceId, context: Context) => Promise<CubicleTarget>;
	readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
	readonly openProcess: typeof openProcess;
	readonly connectionFetch: typeof connectionFetch;
};

type Kept = {
	readonly target: CubicleTarget;
	readonly connection: Connection;
	readonly http: ConnectionFetch;
};

/** Keeps one `pi-env` connection per Cubicle Box for the lifetime of a session worker. */
export class BoxConnections {
	readonly #connecting: BoxConnecting;
	readonly #kept = new Map<CubicleBoxId, Kept>();
	#closed = false;

	constructor(connecting: BoxConnecting) {
		this.#connecting = connecting;
	}

	async env(
		machine: CubicleBoxId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		context: Context,
	): Promise<ExecutionEnv> {
		const { connection } = await this.#connected(machine, workspace, context);
		return new this.#connecting.RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: location.folder });
	}

	async process(
		machine: CubicleBoxId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		options: MachineProcessOptions,
		context: Context,
	): Promise<MachineProcess> {
		const { connection } = await this.#connected(machine, workspace, context);
		return this.#connecting.openProcess(connection, { ...options, cwd: location.folder });
	}

	async fetch(
		machine: CubicleBoxId,
		workspace: WorkspaceId,
		input: string | URL | Request,
		init: RequestInit | undefined,
		context: Context,
	): Promise<Response> {
		const { http } = await this.#connected(machine, workspace, context);
		return http.fetch(input, init);
	}

	async info(machine: CubicleBoxId, workspace: WorkspaceId, context: Context): Promise<RemoteInfo> {
		const { connection } = await this.#connected(machine, workspace, context);
		return connection.info(context.abortSignal);
	}

	close(): void {
		this.#closed = true;
		for (const kept of this.#kept.values()) closeKept(kept);
		this.#kept.clear();
	}

	async #connected(machine: CubicleBoxId, workspace: WorkspaceId, context: Context): Promise<Kept> {
		const target = await this.#connecting.lookup(machine, workspace, context);
		if (this.#closed) throw new Error("cubicle: the worker's SSH connections closed");

		return this.#connectionFor(machine, workspace, target);
	}

	#connectionFor(machine: CubicleBoxId, workspace: WorkspaceId, target: CubicleTarget): Kept {
		const kept = this.#kept.get(machine);
		if (kept !== undefined && sameTarget(kept.target, target)) return kept;
		if (kept !== undefined) closeKept(kept);
		const admit = () => this.#connecting.lookup(machine, workspace, BACKGROUND_CONTEXT);
		const connection = new GatedConnection(connectToBox(target, this.#connecting).connection, admit);
		const next: Kept = { target, connection, http: this.#connecting.connectionFetch(connection) };
		this.#kept.set(machine, next);
		return next;
	}
}

type Json = Parameters<Connection["request"]>[1];

type RequestOptions = NonNullable<Parameters<Connection["request"]>[2]>;

type Reply = ReturnType<Connection["request"]>;

type Live = { readonly info: RemoteInfo; readonly session: number };

/**
 * A pi-env connection that starts again only after `admit` lets it. pi-env's own `Connection` starts again by itself on
 * the next request after it is lost, which would reach a paused Box past the wake gate, since the gateway starts it.
 */
class GatedConnection extends Connection {
	readonly #inner: Connection;
	readonly #admit: () => Promise<CubicleTarget>;
	#live: Promise<Live> | undefined;

	constructor(inner: Connection, admit: () => Promise<CubicleTarget>) {
		// The base never connects: every member goes to `inner`, on the session `admit` let start.
		super({ command: [] });
		this.#inner = inner;
		this.#admit = admit;
	}

	override async info(): Promise<RemoteInfo> {
		return (await this.#admitted()).info;
	}

	override async session(): Promise<number> {
		return (await this.#admitted()).session;
	}

	override request(op: string, json: Json, options: RequestOptions = {}): Reply {
		if (options.session !== undefined) {
			return this.#inner.request(op, json, options);
		}

		return this.#pinned(op, json, options, true);
	}

	override kill(id: number, session: number): void {
		this.#inner.kill(id, session);
	}

	override close(): Promise<void> {
		return this.#inner.close();
	}

	/** Sends on the session `admit` let start; if that session ended before the request left, asks `admit` once more. */
	async #pinned(op: string, json: Json, options: RequestOptions, again: boolean): Reply {
		const live = this.#admitted();
		const { session } = await live;
		let sent = false;

		const onStart = (id: number, started: number) => {
			sent = true;
			options.onStart?.(id, started);
		};

		try {
			return await this.#inner.request(op, json, { ...options, session, onStart });
		} catch (error) {
			if (sent || !again) {
				throw error;
			}

			if (this.#live === live) {
				this.#live = undefined;
			}

			return this.#pinned(op, json, options, false);
		}
	}

	#admitted(): Promise<Live> {
		if (this.#live !== undefined) {
			return this.#live;
		}

		const live = this.#admit().then(async () => ({
			info: await this.#inner.info(),
			session: await this.#inner.session(),
		}));

		this.#live = live;
		live.catch(() => {
			if (this.#live === live) {
				this.#live = undefined;
			}
		});

		return live;
	}
}

function closeKept({ connection, http }: Kept): void {
	http.close();
	connection.close();
}

function sameTarget(a: CubicleTarget, b: CubicleTarget): boolean {
	return (
		a.host === b.host &&
		a.user === b.user &&
		a.port === b.port &&
		a.identityFile === b.identityFile &&
		a.knownHostsFile === b.knownHostsFile &&
		a.hostKeyAlias === b.hostKeyAlias &&
		a.revision === b.revision
	);
}
