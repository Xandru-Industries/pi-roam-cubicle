// Git credentials for a project's Boxes (TDD D12): the Pi signs a JWT with the project's GitHub App key and trades it
// for a one-hour installation token that reaches only the project's repo; `on-box.ts` hands it to the Box's git.

import { createPrivateKey, createSign } from "node:crypto";
import { invalid, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { fits } from "../shared/fits.ts";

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
	const part = <T>(value: T) => Buffer.from(JSON.stringify(value)).toString("base64url");
	const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iat: issuedAt, exp: issuedAt + 600, iss: appId })}`;

	return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url")}`;
}

/** GitHub's answer to a token request: a created token's `token`, or a refusal's `message`. */
const TokenAnswer = obj({ token: opt(str()), message: opt(str()) }, { open: true });

/** A one-hour installation token that may read and push `repo` (`owner/name`) and no other repo of the installation. */
export async function repoToken(app: GithubApp, repo: string) {
	const path = `/app/installations/${encodeURIComponent(app.installationId)}/access_tokens`;

	const response = await fetch(`${githubApi()}${path}`, {
		method: "POST",
		redirect: "error",
		headers: { authorization: `Bearer ${appJwt(app)}`, accept: "application/vnd.github+json" },
		body: JSON.stringify({ repositories: [repo.split("/").at(-1)], permissions: { contents: "write" } }),
	});

	const data: unknown = await response.json().catch(() => ({}));
	const answer = fits(TokenAnswer, data) ? data : undefined;

	if (!answer?.token) {
		throw new Error(`GitHub gave no token for ${repo}: ${answer?.message ?? response.statusText}`);
	}

	return answer.token;
}
