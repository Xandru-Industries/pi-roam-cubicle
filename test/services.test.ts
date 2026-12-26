// Services from .amp/services.yaml: what the plugin reads and skips, and the script and unit each service runs as.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseServices, type Service, serviceScript, serviceUnit } from "../src/server/services.ts";

const webService = { name: "web", command: "npm run dev", cwd: "app", port: undefined, env: {} };

/** Writes `service`'s script into a temp folder standing in for the Box's repo and runtime folder; `start` runs it. */
function scriptOnDisk(service: Service) {
	const folder = mkdtempSync(join(tmpdir(), "service-"));
	writeFileSync(join(folder, "web.sh"), serviceScript(service).replace("/home/cubicle/repo/", `${folder}/`));

	return () => {
		const output = execFileSync("bash", [join(folder, "web.sh")], { env: { RUNTIME_DIRECTORY: folder } });
		const delay = readFileSync(join(folder, "last-start"), "utf8").split(/\s/)[1];

		return { output: output.toString(), delay };
	};
}

test("given a command with %T, a ; and env with a quote, its script runs both statements as a shell would", () => {
	const command = `printf '%s\\n' '%T' "$MODE on $PORT"; echo second`;
	const start = scriptOnDisk({ ...webService, command, cwd: "", port: 3000, env: { MODE: "it's dev" } });

	assert.equal(start().output, "%T\nit's dev on 3000\nsecond\n");
});

test("given a service that keeps exiting at once, each start waits twice as long as the one before", () => {
	const start = scriptOnDisk({ ...webService, command: "true", cwd: "" });
	const delaysInSeconds = [start().delay, start().delay, start().delay];

	assert.deepEqual(delaysInSeconds, ["0", "1", "2"]);
});

test("given a service, its unit runs the script, not the command, again a second after any exit", () => {
	for (const line of ["ExecStart=/etc/cubicle-pi/svc/web.sh", "Restart=always", "RestartSec=1"]) {
		assert.match(serviceUnit(webService), new RegExp(`^${line}$`, "m"));
	}

	assert.doesNotMatch(serviceUnit(webService), /npm run dev/);
});

test("given fields the plugin can't honour, it runs what it can and names each skipped field", () => {
	const file = `services:
  web:
    command: npm run dev
    portal: true
    review: false
    env:
      API_URL: \${services.api.publicURL}
      MODE: development
  simulator:
    command: ./serve-ios
    platforms: [darwin]
`;

	const { services, skipped } = parseServices(file);

	assert.deepEqual(services, [
		{ name: "web", command: "npm run dev", cwd: "", port: undefined, env: { MODE: "development" } },
	]);
	assert.deepEqual(skipped, [
		"web: env API_URL, which names another service's URL",
		"web: a port Amp would pick; give it a port",
		"web: review",
		"simulator: runs only on darwin",
	]);
});

const invalidFiles = [
	{ problem: "a service without a command", file: "services:\n  web:\n    cwd: app\n" },
	{ problem: "a cwd outside the repo", file: "services:\n  web:\n    command: run\n    cwd: ../up\n" },
	{ problem: "env setting PORT", file: "services:\n  web:\n    command: run\n    env:\n      PORT: '1'\n" },
];

for (const { problem, file } of invalidFiles) {
	test(`given a file with ${problem}, parsing refuses it`, () => {
		assert.throws(() => parseServices(file), /^Error: \.amp\/services\.yaml: /);
	});
}
