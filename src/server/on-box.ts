// The plugin's own work on a Box, through Cubicle's commands API (TDD D4). It never wakes a Box: a paused one refuses.

import type { CubicleClient } from "./client.ts";

/** Runs `argv` on Box `boxId` as `cubicle` and waits for it to end; the log holds stdout, then stderr. */
export async function run(client: CubicleClient, boxId: string, argv: string[], timeoutSeconds: number) {
	const { exitCode, stdout, stderr } = await client.boxes.exec(boxId, argv, { timeoutSeconds });

	return { exitCode, log: stdout + stderr };
}

/** Where a Box keeps its git token: `/run` is tmpfs, so the token never reaches the disk or a disk snapshot. */
export const gitTokenPath = "/run/cubicle-pi/git-token";

// What git runs for github.com credentials: it answers with GitHub's App user and the token in `gitTokenPath`.
const credentialHelper = `!f() { test "$1" = get && echo username=x-access-token && echo "password=$(cat ${gitTokenPath})"; }; f`;
// Run as root: the token folder, owned by `cubicle`, who the files API writes as; the helper in /etc/gitconfig.
const installHelper = `install -d -o cubicle -g cubicle -m 0700 /run/cubicle-pi
git config --system --replace-all credential.https://github.com.helper "$1"`;

/** Hands `token` to Box `boxId` for git. It goes through the files API, since a command's argv is listed with it. */
export async function handToken(client: CubicleClient, boxId: string, token: string) {
	const { exitCode, log } = await run(client, boxId, ["sudo", "sh", "-ec", installHelper, "sh", credentialHelper], 30);
	if (exitCode !== 0) throw new Error(`Setting up git's credential helper failed: ${log}`);
	await client.boxes.files(boxId).write(gitTokenPath, token);
}
