// The plugin's own work on a Box, through Cubicle's commands API (TDD D4). It never wakes a Box: a paused one refuses.

import type { CubicleClient } from "./client.ts";

/** Runs `argv` on Box `boxId` as `cubicle` and waits for it to end; the log holds stdout, then stderr. */
export async function run(client: CubicleClient, boxId: string, argv: string[], timeoutSeconds: number) {
	const { exitCode, stdout, stderr } = await client.boxes.exec(boxId, argv, { timeoutSeconds });

	return { exitCode, log: stdout + stderr };
}
