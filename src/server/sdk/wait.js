import { CubicleApiError, CubicleConnectionError, CubicleError, CubicleTimeoutError, } from "./errors.js";
import { MAX_TIMER_MS, sleep } from "./http.js";
/**
 * Spaces requests at least `intervalMs` apart across all callers. The Cubicle API allows each
 * caller 600 requests a minute and blocks a client address that is refused more than 30 times
 * in an hour, so concurrent waits must not each poll at full rate.
 */
export function pacer(intervalMs) {
    let next = 0;
    return async (signal) => {
        const now = Date.now();
        const at = Math.max(now, next);
        next = at + intervalMs;
        if (at > now)
            await sleep(at - now, signal);
    };
}
/**
 * Reads until `settled` returns true, or throws when `settled` does. Reads are paced, and a
 * read still running at the deadline is cut off. An unreachable API and rate limits only
 * delay the next read, so a brief outage does not end a long wait. A timeout carries the last
 * value read.
 */
export async function poll(what, read, settled, options) {
    if (!(options.timeoutMs >= 0)) {
        throw new CubicleError("invalid_option", `timeoutMs must be a non-negative number of ms`);
    }
    const timeoutMs = Math.min(options.timeoutMs, MAX_TIMER_MS);
    const deadline = Date.now() + timeoutMs;
    let last;
    let failures = 0;
    while (Date.now() < deadline) {
        const outcome = await readOnce(read, last, deadline, options);
        if (outcome.kind === "expired")
            break;
        if (outcome.kind === "read") {
            if (settled(outcome.value))
                return outcome.value;
            last = outcome.value;
            failures = 0;
        }
        else {
            failures++;
        }
        const delay = outcome.kind === "failed"
            ? failureDelay(outcome.error, failures, options.intervalMs)
            : options.intervalMs;
        await sleep(Math.min(delay, Math.max(0, deadline - Date.now())), options.signal);
    }
    throw new CubicleTimeoutError(`${what} did not finish within ${options.reportTimeoutMs ?? timeoutMs} ms`, last);
}
/** One paced read, cut off at the deadline. Transient failures are returned, others thrown. */
async function readOnce(read, last, deadline, options) {
    const expiry = AbortSignal.timeout(Math.max(0, Math.ceil(deadline - Date.now())));
    const signal = options.signal ? AbortSignal.any([options.signal, expiry]) : expiry;
    try {
        await options.pace(signal);
        return { kind: "read", value: await read(signal, last) };
    }
    catch (error) {
        options.signal?.throwIfAborted();
        if (expiry.aborted)
            return { kind: "expired" };
        if (transient(error))
            return { kind: "failed", error };
        throw error;
    }
}
/** Failures that may clear up while a wait lasts; the API answers 500 while PostgreSQL restarts. */
function transient(error) {
    if (error instanceof CubicleConnectionError)
        return error.code !== "invalid_response";
    return error instanceof CubicleApiError && [429, 500, 502, 503, 504].includes(error.status);
}
/** The API's Retry-After when it gave one, otherwise doubling from 1 s up to 30 s. */
function failureDelay(error, failures, intervalMs) {
    if (error instanceof CubicleApiError && error.retryAfterSeconds !== undefined) {
        return error.retryAfterSeconds * 1000;
    }
    return Math.min(30_000, Math.max(intervalMs, 1000) * 2 ** (failures - 1));
}
