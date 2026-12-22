// Maps Cubicle SDK errors and SSH / pi-env errors into user-readable `Problem` values.

import { CubicleApiError, CubicleConnectionError, CubicleError, CubicleTimeoutError } from "@cubicle-hq/sdk";
import { isChordError, type MessageData, type Problem } from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";

/** Converts an error from Cubicle API or SSH into a `Problem` with plain text and details. */
export function problemOf(error: unknown): Problem {
	const text = error instanceof Error ? error.message : String(error);
	return { message: messageOf(error, text), details: text.trim() };
}

function messageOf(error: unknown, text: string): MessageData {
	const own = isChordError(error)
		? (error.details as { readonly message?: MessageData } | undefined)?.message
		: undefined;
	if (own !== undefined) return own;

	if (error instanceof CubicleApiError) {
		if (error.status === 401 || error.code === "unauthenticated") return messages.message("authFailed");
		if (error.status === 402 || error.code === "billing_required") return messages.message("billingRequired");
		if (error.status === 503 || error.code === "capacity") return messages.message("capacityFull");
		return messages.message("apiFailed");
	}
	if (error instanceof CubicleTimeoutError) return messages.message("timedOut");
	if (error instanceof CubicleConnectionError || error instanceof CubicleError) return messages.message("apiFailed");

	if (/Permission denied/i.test(text)) return messages.message("signInRefused");
	if (/IDENTIFICATION HAS CHANGED|host key of .* changed/i.test(text)) return messages.message("hostKeyChanged");
	if (/Host key verification failed|not trusted yet|No .* host key is known/i.test(text))
		return messages.message("hostKeyUnknown");
	if (/timed out/i.test(text)) return messages.message("timedOut");
	const daemon = /no pi-env daemon for (\S+)/.exec(text);
	if (daemon !== null) return messages.message("noDaemon", daemon[1]!);

	return messages.message("connectFailed");
}
