// A fake GitHub REST API for server tests: it answers every installation token request with `token`, and keeps each,
// and each branch head read with the commit `heads` holds for its path.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";

/** A token request as the fake saw it. */
type TokenRequest = { path: string; authorization: string; body: { repositories: string[]; permissions: object } };

type FakeGithubOptions = {
	token: string;
	/** The commit each branch points at, by path, such as `/repos/octocat/Hello-World/commits/master`. */
	heads?: Record<string, string>;
};

/** Starts the fake on a free local port; every token request gets `token`. */
export async function fakeGithub({ token, heads = {} }: FakeGithubOptions) {
	const requests: TokenRequest[] = [];

	const server = createServer(async (req, res) => {
		const head = heads[req.url ?? ""];

		if (req.method === "GET") {
			return res.writeHead(head ? 200 : 404).end(head ?? "No commit found");
		}

		const body = JSON.parse(await text(req));
		requests.push({ path: `${req.method} ${req.url}`, authorization: req.headers.authorization ?? "", body });
		res.writeHead(201, { "content-type": "application/json" });
		res.end(JSON.stringify({ token }));
	});

	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	// SAFETY: a server listening on a TCP port reports an AddressInfo.
	const { port } = server.address() as AddressInfo;

	return {
		url: `http://127.0.0.1:${port}`,
		requests,
		close: () => new Promise<void>((resolve) => server.close(() => resolve())),
	};
}
