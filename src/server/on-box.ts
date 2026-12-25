// The plugin's own work on a Box, through Cubicle's commands API (TDD D4). It never wakes a Box: a paused one refuses.

import { CubicleApiError } from "@cubicle-hq/sdk";
import { invalid } from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";
import type { CubicleClient } from "./client.ts";
import { type Service, serviceScript, servicesTarget, serviceUnit } from "./services.ts";

/** Runs `argv` on Box `boxId` as `cubicle` and waits for it to end; the log holds stdout, then stderr. */
export async function run(client: CubicleClient, boxId: string, argv: string[], timeoutSeconds: number) {
	const { exitCode, stdout, stderr } = await client.boxes.exec(boxId, argv, { timeoutSeconds });

	return { exitCode, log: stdout + stderr };
}

/** How long Try it lets a person's command run. */
const tryItSeconds = 30;

/** Runs a person's `command` in a login shell on Box `boxId` for up to 30 seconds, naming boxes:exec if it's missing. */
export async function tryIt(client: CubicleClient, boxId: string, command: string) {
	try {
		return await run(client, boxId, ["bash", "-lc", command], tryItSeconds);
	} catch (error) {
		if (error instanceof CubicleApiError && error.code === "insufficient_permission")
			throw invalid("args", `cubicle: ${error.message}`, { message: messages.message("tryItNeedsExec") });

		throw error;
	}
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
