// The plugin's own work on a Box, through Cubicle's commands API (TDD D4). It never wakes a Box: a paused one refuses.

import { CubicleApiError } from "@cubicle-hq/sdk";
import { invalid } from "@earendil-works/pi-roam/v1";
import type { ProjectVariable } from "../contract.ts";
import { messages } from "../messages.ts";
import type { CubicleClient } from "./client.ts";
import { quoted, type Service, serviceScript, servicesTarget, serviceUnit } from "./services.ts";

/** Runs `argv` on Box `boxId` as `cubicle` and waits for it to end; the log holds stdout, then stderr. */
export async function run(client: CubicleClient, boxId: string, argv: string[], timeoutSeconds: number) {
	const { exitCode, stdout, stderr } = await client.boxes.exec(boxId, argv, { timeoutSeconds });

	return { exitCode, log: stdout + stderr };
}

/** How long Try it lets a person's command run, and writing variables may take. */
const commandLimitSeconds = 30;

/** Runs `argv` as `run` does, but a connection not granted boxes:exec gets refused with message `needsExec`. */
async function runNamingExec(
	client: CubicleClient,
	boxId: string,
	argv: string[],
	needsExec: "tryItNeedsExec" | "variablesNeedExec",
) {
	try {
		return await run(client, boxId, argv, commandLimitSeconds);
	} catch (error) {
		if (error instanceof CubicleApiError && error.code === "insufficient_permission")
			throw invalid("args", `cubicle: ${error.message}`, { message: messages.message(needsExec) });

		throw error;
	}
}

/** Runs a person's `command` in a login shell on Box `boxId` for up to 30 seconds, naming boxes:exec if it's missing. */
export const tryIt = (client: CubicleClient, boxId: string, command: string) =>
	runNamingExec(client, boxId, ["bash", "-lc", command], "tryItNeedsExec");

// Run as root: the plain variables in shell syntax, a profile script that exports them to every login shell, and so to
// every service's script (`#!/bin/bash -l`), then a restart of the services, which started at boot before the Box got
// its variables and its Environment.
const installVariables = `mkdir -p /etc/cubicle-pi
printf %s "$1" > /etc/cubicle-pi/env
echo "set -a; . /etc/cubicle-pi/env; set +a" > /etc/profile.d/cubicle-pi.sh
[ ! -e /etc/systemd/system/cubicle-pi.target ] || systemctl restart cubicle-pi.target`;

/** Writes `variables` to Box `boxId` for every shell and service, and restarts its services so they read them. */
export async function writeVariables(client: CubicleClient, boxId: string, variables: ProjectVariable[]) {
	const file = variables.map(({ name, value }) => `${name}=${quoted(value)}\n`).join("");
	const argv = ["sudo", "sh", "-ec", installVariables, "sh", file];
	const { exitCode, log } = await runNamingExec(client, boxId, argv, "variablesNeedExec");

	if (exitCode !== 0) throw new Error(`Writing the project's variables failed: ${log}`);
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

// Runs the repo's .agents/resume as `cubicle` at every boot, so a Box made from the snapshot, or started after a Stop,
// resumes without the Pi (R1.13). A wake from a memory pause isn't a boot: its processes carry on as they were.
const resumeUnit = `[Unit]
Description=Runs the repo's .agents/resume
ConditionPathExists=/home/cubicle/repo/.agents/resume
Wants=network-online.target
After=network-online.target
[Service]
Type=oneshot
User=cubicle
WorkingDirectory=/home/cubicle/repo
ExecStartPre=/bin/chmod +x /home/cubicle/repo/.agents/resume
ExecStart=/home/cubicle/repo/.agents/resume
[Install]
WantedBy=multi-user.target
`;
const installResumeUnit = `printf %s "$1" > /etc/systemd/system/cubicle-pi-resume.service
systemctl daemon-reload
systemctl enable cubicle-pi-resume.service`;

/** Installs `cubicle-pi-resume.service` on Box `boxId`; it first runs at the next boot. */
export async function installResume(client: CubicleClient, boxId: string) {
	const { exitCode, log } = await run(client, boxId, ["sudo", "sh", "-ec", installResumeUnit, "sh", resumeUnit], 30);

	if (exitCode !== 0) throw new Error(`Installing the resume unit failed: ${log}`);
}

// Writes the target, then each service's script and unit from "name unit script" triples, and enables them all.
const installServiceUnits = `mkdir -p /etc/cubicle-pi/svc
printf %s "$1" > /etc/systemd/system/cubicle-pi.target
units=cubicle-pi.target; shift
while [ $# -gt 0 ]; do
	printf %s "$3" > "/etc/cubicle-pi/svc/$1.sh"
	chmod 0755 "/etc/cubicle-pi/svc/$1.sh"
	printf %s "$2" > "/etc/systemd/system/cubicle-svc-$1.service"
	units="$units cubicle-svc-$1.service"; shift 3
done
systemctl daemon-reload && systemctl enable $units`;

/** Installs `services` on Box `boxId` under `cubicle-pi.target`, enabled, so they start at the next boot. */
export async function installServices(client: CubicleClient, boxId: string, services: Service[]) {
	const files = services.flatMap((service) => [service.name, serviceUnit(service), serviceScript(service)]);
	const argv = ["sudo", "sh", "-ec", installServiceUnits, "sh", servicesTarget, ...files];
	const { exitCode, log } = await run(client, boxId, argv, 30);

	if (exitCode !== 0) throw new Error(`Installing the services failed: ${log}`);
}
