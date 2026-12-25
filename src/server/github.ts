// Git credentials for a project's Boxes (TDD D12): the Pi signs a JWT with the project's GitHub App key and trades it
// for a one-hour installation token that reaches only the project's repo; `on-box.ts` hands it to the Box's git.

import { createPrivateKey, createSign } from "node:crypto";
import { type Ctx, invalid, type Reference } from "@earendil-works/pi-roam/v1";
import { type Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import type { CubicleProjectId, ProjectSettings } from "../contract.ts";
import type { CubicleClient } from "./client.ts";
import { handToken } from "./on-box.ts";

type GithubApp = { appId: string; installationId: string; privateKey: string };

/** GitHub's REST API; tests point `GITHUB_API_URL` at a fake. */
const githubApi = () => process.env.GITHUB_API_URL ?? "https://api.github.com";

/** `privateKey` as a PEM with its line breaks, which a pasted one-line field drops. Throws if it isn't a key. */
export function pemOf(privateKey: string) {
	const [, label = "", body = ""] = /-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END/.exec(privateKey) ?? [];
	const lines = body.replace(/\s/g, "").match(/.{1,64}/g) ?? [];
	const pem = [`-----BEGIN ${label}-----`, ...lines, `-----END ${label}-----`, ""].join("\n");
	try {
		createPrivateKey(pem);
	} catch {
		throw invalid("args", "cubicle: paste the GitHub App's private key, from -----BEGIN to -----END");
	}
	return pem;
}

/** The App's JWT: issued a minute back against clock drift, it lasts the 10 minutes GitHub allows. */
export function appJwt({ appId, privateKey }: Omit<GithubApp, "installationId">, now = Date.now()) {
	const issuedAt = Math.floor(now / 1000) - 60;
	const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
	const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iat: issuedAt, exp: issuedAt + 600, iss: appId })}`;
	return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url")}`;
}

/** A one-hour installation token that may read and push `repo` (`owner/name`) and no other repo of the installation. */
export async function repoToken(app: GithubApp, repo: string) {
	const path = `/app/installations/${encodeURIComponent(app.installationId)}/access_tokens`;
	const response = await fetch(`${githubApi()}${path}`, {
		method: "POST",
		redirect: "error",
		headers: { authorization: `Bearer ${appJwt(app)}`, accept: "application/vnd.github+json" },
		body: JSON.stringify({ repositories: [repo.split("/").at(-1)], permissions: { contents: "write" } }),
	});
	// SAFETY: GitHub answers in JSON, with a created token's `token` or a refusal's `message`.
	const answer = (await response.json().catch(() => ({}))) as { token?: string; message?: string };
	if (!answer.token) throw new Error(`GitHub gave no token for ${repo}: ${answer.message ?? response.statusText}`);
	return answer.token;
}

type HandProject = {
	client: CubicleClient;
	secrets: Reference<typeof Secrets>;
	thing: CubicleProjectId;
	project: ProjectSettings;
};

/** Hands Box `boxId` a token for the project's repo, when the project has a GitHub App; otherwise does nothing. */
export async function handProjectToken(
	{ client, secrets, thing, project }: HandProject,
	boxId: string,
	ctx: Ctx,
): Promise<void> {
	const { githubAppId: appId, githubInstallation: installationId, githubKey, repo } = project;
	if (githubKey === "") return;
	const token = await withSecret(
		secrets,
		{ thing, token: githubKey },
		(key) => repoToken({ appId, installationId, privateKey: new TextDecoder().decode(key) }, repo),
		ctx,
	);
	await handToken(client, boxId, token);
}
