// Services from the repo's .amp/services.yaml (PRD D10, TDD D11). Each runs as a systemd unit that runs a generated
// script, so `%` and `;` mean what a shell means (R2.14); the unit restarts it within a second of any exit (R2.13).

import { map, str, unknown } from "@earendil-works/pi-roam/v1";
import { parse } from "yaml";
import { fits } from "../shared/fits.ts";

type Env = Record<string, string>;

/** A service as a Box runs it. */
export type Service = { name: string; command: string; cwd: string; port: number | undefined; env: Env };

// Amp's fields this plugin reads; service previews will read health and portals. It names any other field as skipped.
const readFields = new Set(["command", "cwd", "port", "env", "platforms", "health", "portal", "portals"]);

/** A YAML mapping, and a YAML string. */
const Mapping = map(unknown());

const Text = str();

const isPort = (value: unknown): value is number =>
	Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 65535;

const isPlatforms = (value: unknown): value is ("linux" | "darwin")[] =>
	Array.isArray(value) && value.length > 0 && value.every((each) => each === "linux" || each === "darwin");

const invalid = (reason: string) => new Error(`.amp/services.yaml: ${reason}.`);

/** The Linux services in `text`, and what of the file they leave out, one line each. Throws if the file is invalid. */
export function parseServices(text: string) {
	const file: unknown = parse(text);

	if (!fits(Mapping, file) || !fits(Mapping, file.services) || Object.keys(file.services).length === 0) {
		throw invalid("it needs a nonempty services mapping");
	}

	const services: Service[] = [];
	const skipped: string[] = [];

	for (const [name, fields] of Object.entries(file.services)) {
		if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(name)) {
			throw invalid(`"${name}" isn't a service name: lowercase letters, numbers and hyphens, up to 32`);
		}

		if (!fits(Mapping, fields) || !fits(Text, fields.command) || fields.command.trim() === "") {
			throw invalid(`${name} needs a command`);
		}

		const { command, cwd = "", port, env = {}, platforms = ["linux"] } = fields;

		if (!isPlatforms(platforms)) {
			throw invalid(`${name}'s platforms must list linux, darwin or both`);
		}

		if (!platforms.includes("linux")) {
			skipped.push(`${name}: runs only on ${platforms.join(", ")}`);
			continue;
		}

		if (!fits(Text, cwd) || cwd.startsWith("/") || cwd.split("/").includes("..")) {
			throw invalid(`${name}'s cwd must be a folder inside the repo`);
		}

		if (port !== undefined && !isPort(port)) {
			throw invalid(`${name}'s port must be a number from 1 to 65535`);
		}

		if (!fits(Mapping, env)) {
			throw invalid(`${name}'s env must be a mapping`);
		}

		const kept: Env = {};

		for (const [key, value] of Object.entries(env)) {
			if (!/^[A-Za-z_]\w*$/.test(key) || /^(PORT|PUBLIC_URL|AMP_THREAD_ID)$/.test(key) || !fits(Text, value)) {
				throw invalid(`${name}'s env ${key} must be a string, and not PORT, PUBLIC_URL or AMP_THREAD_ID`);
			}

			if (value.includes("${services.")) {
				skipped.push(`${name}: env ${key}, which names another service's URL`);
			} else {
				kept[key] = value;
			}
		}

		if (port === undefined && (fields.portal !== undefined || fields.health !== undefined)) {
			skipped.push(`${name}: a port Amp would pick; give it a port`);
		}

		for (const field of Object.keys(fields)) {
			if (!readFields.has(field)) {
				skipped.push(`${name}: ${field}`);
			}
		}

		services.push({ name, command, cwd, port, env: kept });
	}

	return { services, skipped };
}

/** `text` as one word in a shell. */
export const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** Starts every service at boot. */
export const servicesTarget = `[Unit]
Description=Services from the repo's .amp/services.yaml
[Install]
WantedBy=multi-user.target
`;

// A service's script: a login shell, so it reads the Box's Environment from /etc/profile.d as Amp's services do; a delay
// that doubles, up to a minute, while it keeps exiting within 30 s (systemd 252 has no RestartSteps); the command.
export function serviceScript({ command, cwd, port, env }: Service) {
	const exports = Object.entries(env);

	if (port !== undefined) {
		exports.push(["PORT", String(port)]);
	}

	return `#!/bin/bash -l
${exports.map(([key, value]) => `export ${key}=${quoted(value)}\n`).join("")}state="$RUNTIME_DIRECTORY/last-start"
read -r last delay 2>/dev/null < "$state" || last=0 delay=0
if [ $(($(date +%s) - last)) -lt 30 ]; then delay=$((delay > 30 ? 60 : delay ? delay * 2 : 1)); else delay=0; fi
sleep "$delay"
echo "$(date +%s) $delay" > "$state"
cd /home/cubicle/repo/${quoted(cwd)} || exit 1
${command}
`;
}

/** A service's unit: it runs the script as `cubicle`, again a second after any exit, however often. */
export const serviceUnit = ({ name }: Service) => `[Unit]
Description=${name}, from the repo's .amp/services.yaml
PartOf=cubicle-pi.target
StartLimitIntervalSec=0
[Service]
User=cubicle
ExecStart=/etc/cubicle-pi/svc/${name}.sh
Restart=always
RestartSec=1
RuntimeDirectory=cubicle-svc-${name}
RuntimeDirectoryPreserve=yes
[Install]
WantedBy=cubicle-pi.target
`;
