// Pi Roam installs the extracted package as a project. npm resolves even omitted
// dev dependencies there, so exclude the local Pi Roam release from the archive.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pkg from "../package.json" with { type: "json" };
import manifest from "../plugin.json" with { type: "json" };

if (pkg.version !== manifest.version) throw new Error("Plugin and npm versions must match");
const dir = mkdtempSync(join(tmpdir(), "cubicle-release-"));
try {
	const release = { ...pkg };
	delete release.devDependencies;
	delete release.overrides;
	delete release.scripts;
	writeFileSync(join(dir, "package.json"), JSON.stringify(release, null, 2));
	for (const file of readdirSync(".")) {
		if (/\.(tsx?|css)$/.test(file) || ["plugin.json", "README.md", "CHANGELOG.md", "LICENSE"].includes(file)) {
			copyFileSync(file, join(dir, file));
		}
	}
	execFileSync("npm", ["pack", "--ignore-scripts", "--pack-destination", process.cwd()], {
		cwd: dir,
		stdio: "inherit",
	});
} finally {
	rmSync(dir, { recursive: true, force: true });
}
