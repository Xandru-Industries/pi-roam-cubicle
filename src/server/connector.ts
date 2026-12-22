// Server-side `MachineConnector` for `CubicleBox` (`MachineHosts`):
// connects over Cubicle's SSH Gateway (`ssh <box-id>@<sshHost>`) via `pi-env`,
// automatically waking paused Boxes and providing Files, keptTerminals, and `pi-env http` fetch.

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
	const terminals = keptTerminals(connection);
	const http = connectionFetch(connection);
	return {
		host: { env, hidden: [], platform: "posix", home, uploads, terminals, fetch: http.fetch },
		close: () => {
			http.close();
			connection.close();
		},
	};
}
