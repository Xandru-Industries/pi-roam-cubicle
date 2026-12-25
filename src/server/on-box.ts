// The plugin's own work on a Box, through a `BoxRunner` (TDD D4). It never wakes a Box: a paused one refuses.

import { CubicleApiError } from "@cubicle-hq/sdk";
import { invalid } from "@earendil-works/pi-roam/v1";
import type { ProjectVariable } from "../contract.ts";
import { messages } from "../messages.ts";
import type { BoxRunner } from "./runner.ts";
import { quoted, type Service, serviceScript, servicesTarget, serviceUnit } from "./services.ts";

/** Runs `argv` on Box `boxId` as `cubicle` and waits for it to end; the log holds stdout, then stderr. */
export async function run(runner: BoxRunner, boxId: string, argv: string[], timeoutSeconds: number) {
	const { exitCode, stdout, stderr } = await runner.run(boxId, { argv, timeoutSeconds });

	return { exitCode, log: stdout + stderr };
}

/** How long Try it lets a person's command run, and writing variables may take. */
const commandLimitSeconds = 30;

/** Runs `argv` as `run` does, but a connection not granted boxes:exec gets refused with message `needsExec`. */
async function runNamingExec(
	runner: BoxRunner,
	boxId: string,
	argv: string[],
	needsExec: "tryItNeedsExec" | "variablesNeedExec",
) {
	try {
		return await run(runner, boxId, argv, commandLimitSeconds);
	} catch (error) {
		if (error instanceof CubicleApiError && error.code === "insufficient_permission")
			throw invalid("args", `cubicle: ${error.message}`, { message: messages.message(needsExec) });

		throw error;
	}
}

/** Runs a person's `command` in a login shell on Box `boxId` for up to 30 seconds, naming boxes:exec if it's missing. */
export const tryIt = (runner: BoxRunner, boxId: string, command: string) =>
	runNamingExec(runner, boxId, ["bash", "-lc", command], "tryItNeedsExec");

// Run as root: the plain variables in shell syntax, a profile script that exports them to every login shell, and so to
// every service's script (`#!/bin/bash -l`), then a restart of the services, which started at boot before the Box got
// its variables and its Environment.
const installVariables = `mkdir -p /etc/cubicle-pi
printf %s "$1" > /etc/cubicle-pi/env
echo "set -a; . /etc/cubicle-pi/env; set +a" > /etc/profile.d/cubicle-pi.sh
[ ! -e /etc/systemd/system/cubicle-pi.target ] || systemctl restart cubicle-pi.target`;

/** Writes `variables` to Box `boxId` for every shell and service, and restarts its services so they read them. */
export async function writeVariables(runner: BoxRunner, boxId: string, variables: ProjectVariable[]) {
	const file = variables.map(({ name, value }) => `${name}=${quoted(value)}\n`).join("");
	const argv = ["sudo", "sh", "-ec", installVariables, "sh", file];
	const { exitCode, log } = await runNamingExec(runner, boxId, argv, "variablesNeedExec");

	if (exitCode !== 0) throw new Error(`Writing the project's variables failed: ${log}`);
}

/** Where a Box keeps its git token: `/run` is tmpfs, so the token never reaches the disk or a disk snapshot. */
export const gitTokenPath = "/run/cubicle-pi/git-token";

// What git runs for github.com credentials: it answers with GitHub's App user and the token in `gitTokenPath`.
const credentialHelper = `!f() { test "$1" = get && echo username=x-access-token && echo "password=$(cat ${gitTokenPath})"; }; f`;
// Run as root: the token folder, owned by `cubicle`, who the files API writes as; the helper in /etc/gitconfig.
const installHelper = `install -d -o cubicle -g cubicle -m 0700 /run/cubicle-pi
git config --system --replace-all credential.https://github.com.helper "$1"`;

/** Hands `token` to Box `boxId` for git. It goes as a file, since a command's argv is listed with it. */
export async function handToken(runner: BoxRunner, boxId: string, token: string) {
	const { exitCode, log } = await run(runner, boxId, ["sudo", "sh", "-ec", installHelper, "sh", credentialHelper], 30);
	if (exitCode !== 0) throw new Error(`Setting up git's credential helper failed: ${log}`);
	await runner.write(boxId, gitTokenPath, token);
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
export async function installResume(runner: BoxRunner, boxId: string) {
	const { exitCode, log } = await run(runner, boxId, ["sudo", "sh", "-ec", installResumeUnit, "sh", resumeUnit], 30);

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
export async function installServices(runner: BoxRunner, boxId: string, services: Service[]) {
	const files = services.flatMap((service) => [service.name, serviceUnit(service), serviceScript(service)]);
	const argv = ["sudo", "sh", "-ec", installServiceUnits, "sh", servicesTarget, ...files];
	const { exitCode, log } = await run(runner, boxId, argv, 30);

	if (exitCode !== 0) throw new Error(`Installing the services failed: ${log}`);
}

// Run as root: the setup script goes in /run, which no disk snapshot keeps, and runs as `cubicle` in its own unit. The
// unit outlives this command and any SSH connection, and stays once it ends, so its result can still be read (TDD D10).
const startSetupUnit = `printf %s "$2" > "/run/$1.sh"
systemd-run --quiet --unit "$1" --uid cubicle -p Type=exec -p RemainAfterExit=yes -p RuntimeMaxSec="$3" /bin/sh "/run/$1.sh"`;

/** Starts `script` in unit `unit` on Box `boxId` and returns once it runs; the unit stops it after `limitSeconds`. */
export async function startSetup(runner: BoxRunner, boxId: string, unit: string, script: string, limitSeconds: number) {
	const argv = ["sudo", "sh", "-ec", startSetupUnit, "sh", unit, script, String(limitSeconds)];
	const { exitCode, log } = await run(runner, boxId, argv, 30);

	if (exitCode !== 0) throw new Error(`Starting the setup failed: ${log}`);
}

// Run as root, for the journal: five name=value lines of the unit's state, in systemd's order, then the commit the
// clone printed as a sixth, then the end of the unit's journal.
const readSetupUnit = `systemctl show -p LoadState -p ActiveState -p SubState -p Result -p ExecMainStatus "$1"
echo "Head=$(journalctl -q -u "$1" -o cat --no-pager | sed -n 's/^Head: //p' | head -n 1)"
journalctl -q -u "$1" -o cat --no-pager -n 200`;
const stateLines = 6;

/** Whether the setup in unit `unit` on Box `boxId` started, runs or passed, and what it printed. */
export async function setupState(runner: BoxRunner, boxId: string, unit: string) {
	const { exitCode, log } = await run(runner, boxId, ["sudo", "sh", "-ec", readSetupUnit, "sh", unit], 30);

	if (exitCode !== 0) throw new Error(`Reading the setup's state failed: ${log}`);

	const lines = log.split("\n");
	const nameAndValue = (line: string): [string, string] => [
		line.slice(0, line.indexOf("=")),
		line.slice(line.indexOf("=") + 1),
	];

	const state = new Map(lines.slice(0, stateLines).map(nameAndValue));

	return {
		started: state.get("LoadState") === "loaded",
		running: state.get("ActiveState") === "activating" || state.get("SubState") === "running",
		/** With RemainAfterExit, a setup that exited 0 stays active; any other end leaves it failed. */
		passed: state.get("ActiveState") === "active",
		exitCode: Number(state.get("ExecMainStatus")),
		timedOut: state.get("Result") === "timeout",
		head: state.get("Head") ?? "",
		log: lines.slice(stateLines).join("\n"),
	};
}
