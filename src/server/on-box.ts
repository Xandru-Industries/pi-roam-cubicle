// The plugin's own work on a Box, through a `BoxRunner` (TDD D4). It never wakes a Box: a paused one refuses.

import type { BoxRunner } from "./runner.ts";

/** Runs `argv` on Box `boxId` as `cubicle` and waits for it to end; the log holds stdout, then stderr. */
export async function run(runner: BoxRunner, boxId: string, argv: string[], timeoutSeconds: number) {
	const { exitCode, stdout, stderr } = await runner.run(boxId, { argv, timeoutSeconds });

	return { exitCode, log: stdout + stderr };
}
