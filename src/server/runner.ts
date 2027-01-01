// How the plugin's own jobs reach a Box (TDD D4): setup, the resume unit, services, the touch, the git token, variables
// and Try it all run through one `BoxRunner`. This one uses Cubicle's commands and files APIs, which never wake a paused
// Box: it refuses with 409.

import type { CubicleClient } from "./client.ts";

/** A program and its arguments, run with no shell, ended after `timeoutSeconds`; `root` runs it under sudo. */
export type Job = { argv: string[]; timeoutSeconds: number; root?: boolean };

export type JobResult = { exitCode: number; stdout: string; stderr: string };

/** Runs jobs on Boxes and writes files there, as `cubicle`. */
export type BoxRunner = {
	/** Runs `job` on Box `boxId` and waits for it to end; a non-zero exit answers, a timeout throws. */
	run(boxId: string, job: Job): Promise<JobResult>;
	/** Writes `bytes` to `path` on Box `boxId`, so they never appear in a command's argv. */
	write(boxId: string, path: string, bytes: string | Uint8Array): Promise<void>;
};

/** Runs jobs through Cubicle's commands API and writes through its files API; needs boxes:exec. */
export function commandsRunner(client: CubicleClient): BoxRunner {
	return {
		async run(boxId, { argv, timeoutSeconds, root = false }) {
			const command = root ? ["sudo", ...argv] : argv;
			const { exitCode, stdout, stderr } = await client.boxes.exec(boxId, command, { timeoutSeconds });

			return { exitCode, stdout, stderr };
		},
		async write(boxId, path, bytes) {
			await client.boxes.files(boxId).write(path, bytes);
		},
	};
}
