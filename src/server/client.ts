// Cubicle SDK client factory (injectable for tests).

import { Cubicle, type CubicleOptions } from "@cubicle-hq/sdk";

/** Minimal subset of the Cubicle SDK used by this plugin (makes unit testing straightforward). */
export type CubicleClient = Pick<Cubicle, "me" | "boxes" | "sshKeys">;

/** Factory creating a Cubicle client for a single operation. */
export type CubicleClientFactory = (options: CubicleOptions) => CubicleClient;

/** Production Cubicle API base URL. */
export const PROD_API_URL = "https://api.cubicle.sh";

export function apiEndpoint() {
	const url = new URL(process.env.CUBICLE_API_URL ?? PROD_API_URL);
	if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))
		throw new Error("Cubicle requires an HTTPS API endpoint.");
	return url.href.replace(/\/+$/, "");
}

/** Default production factory backed by `@cubicle-hq/sdk` (allows `CUBICLE_API_URL` override for tests). */
export const defaultClientFactory: CubicleClientFactory = (options) =>
	new Cubicle({
		...options,
		apiUrl: options.apiUrl ?? apiEndpoint(),
	});
