// The server's own SSH onto a Box through Cubicle's gateway, as `cubicle`, with the sign-in's key (TDD D4). The gateway
// starts any paused Box it reaches, so callers ask the wake gate first.

import { spawn } from "node:child_process";
import type { JobResult } from "./runner.ts";

/** The gateway, the Box's ID as the user, the server's key, and the known-hosts file pinning the gateway's host key. */
export type SshTarget = Record<"host" | "user" | "identityFile" | "knownHostsFile" | "hostKeyAlias", string>;

/** Runs shell `command` on `target` with `stdin` piped in, stopped after `limitMs`. Tests swap in a local `sh`. */
export type SshLaunch = (
	target: SshTarget,
	command: string,
	stdin: string | Uint8Array,
	limitMs: number,
) => Promise<JobResult>;

/** What ssh exits with when it can't connect, as opposed to the remote command's own exit code. */
const sshFailed = 255;

export const sshLaunch: SshLaunch = async (target, command, stdin, limitMs) => {
	const { host, user, identityFile, knownHostsFile, hostKeyAlias } = target;
	const known = [`UserKnownHostsFile=${knownHostsFile}`, `HostKeyAlias=${hostKeyAlias}`, "StrictHostKeyChecking=yes"];
	const options = [...known, "BatchMode=yes", "IdentitiesOnly=yes", "IdentityAgent=none", "ConnectTimeout=20"];
	const args = ["-F", "none", "-i", identityFile, ...options.flatMap((option) => ["-o", option])];
	const result = await collect("ssh", [...args, "--", `${user}@${host}`, command], stdin, limitMs);

	if (result.exitCode === sshFailed) {
		throw new Error(`cubicle: ssh to box ${user} failed: ${result.stderr.trim()}`);
	}

	return result;
};

const textOf = (chunks: Buffer[]) => Buffer.concat(chunks).toString();

/** Runs `program` with `stdin` and waits for its exit; throws if it can't start or outlasts `limitMs`. */
export function collect(program: string, args: string[], stdin: string | Uint8Array, limitMs: number) {
	return new Promise<JobResult>((resolve, reject) => {
		const child = spawn(program, args, { stdio: "pipe", timeout: limitMs });
		const stdout: Buffer[] = [];
		const stderr: Buffer[] = [];

		child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
		child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
		// A program that never reads its stdin closes the pipe early, which is no failure.
		child.stdin.on("error", () => undefined);
		child.stdin.end(stdin);
		child.on("error", reject);
		child.on("close", (code, signal) => {
			if (code === null) {
				reject(new Error(`cubicle: ${program} stopped by ${signal} after ${limitMs} ms`));
			} else {
				resolve({ exitCode: code, stdout: textOf(stdout), stderr: textOf(stderr) });
			}
		});
	});
}
