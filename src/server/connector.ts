// Server-side `MachineConnector` for `CubicleBox` (`MachineHosts`):
// connects over Cubicle's SSH Gateway (`ssh <box-id>@<sshHost>`) via `pi-env`,
// automatically waking paused Boxes and providing Files, keptTerminals, and `pi-env http` fetch. Kept terminals are
// scoped to the Cubicle Box, so a copy, which keeps its source's terminal holders, lists none of its source's (PRD D18).

import type { Context, FolderPath } from "@earendil-works/pi-roam/v1";
import {
	connectionFetch,
	piEnvDaemons,
	placedFolder,
	RemoteExecutionEnv,
	remoteUploadsDir,
	sshConnection,
} from "@earendil-works/pi-roam/v1/server";
import {
	keptTerminals,
	type MachineConnection,
	type MachineConnector,
} from "@earendil-works/pi-roam/v1/server/environments";
import { CubicleBox, type CubicleBoxId } from "../contract.ts";
import { connectToBox, filesOf } from "../shared/ssh-connection.ts";
import type { CubicleAccessRef } from "./access.ts";
import { problemOf } from "./problems.ts";

/** The `CubicleBox` kind's connector for `MachineHosts`. */
export function cubicleConnector(access: CubicleAccessRef): MachineConnector {
	return {
		kind: CubicleBox.name,
		connect: (machine, context) => connectBox(access, machine as CubicleBoxId, context),
	};
}

const ROOT = "/";

async function connectBox(
	access: CubicleAccessRef,
	machine: CubicleBoxId,
	context: Context,
): Promise<MachineConnection> {
	const target = await access.prepareTarget({ machine }, context);
	const { revision } = target;
	let opened: ReturnType<typeof connectToBox> | undefined;
	let home: FolderPath;
	let uploads: string;
	let env: RemoteExecutionEnv;
	try {
		opened = connectToBox(target, { sshConnection, piEnvDaemons });
		const info = await opened.connection.info(context.abortSignal);
		uploads = remoteUploadsDir(info);
		env = new RemoteExecutionEnv({ connection: opened.connection, id: filesOf(machine), cwd: ROOT });
		const placed = await placedFolder(env, info.home, context);
		if (!placed.ok) throw placed.error;
		home = placed.value;
	} catch (error) {
		opened?.connection.close();
		await access.reportBoxProblem({ machine, revision, problem: problemOf(error) }, context);
		throw error;
	}
	await access.reportBoxProblem({ machine, revision, problem: null }, context);
	const { connection } = opened;
	const terminals = boxTerminals(keptTerminals(connection), target.user);
	const http = connectionFetch(connection);
	return {
		host: { env, hidden: [], platform: "posix", home, uploads, terminals, fetch: http.fetch },
		close: () => {
			http.close();
			connection.close();
		},
	};
}

type KeptTerminals = ReturnType<typeof keptTerminals>;

/** `terminals` with each scope suffixed with Cubicle Box `boxId`, the SSH user of its target. */
export function boxTerminals(terminals: KeptTerminals, boxId: string): KeptTerminals {
	const scoped = (scope: string) => `${scope}@${boxId}`;

	return {
		open: ({ keep, ...options }) =>
			terminals.open(keep ? { ...options, keep: { ...keep, scope: scoped(keep.scope) } } : options),
		attach: (options) => terminals.attach({ ...options, scope: scoped(options.scope) }),
		list: (scope) => terminals.list(scoped(scope)),
		close: (scope, id) => terminals.close(scoped(scope), id),
	};
}
