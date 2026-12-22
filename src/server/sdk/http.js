import { CubicleApiError, CubicleConnectionError } from "./errors.js";
import { RateGate } from "./rate-gate.js";
/** The longest delay timers accept. */
export const MAX_TIMER_MS = 2 ** 31 - 1;
/** Retry-After values longer than this are returned to the caller instead of slept. */
const MAX_RETRY_AFTER_MS = 60_000;
const RETRY_STATUSES = new Set([429, 502, 503, 504]);
/**
 * API answers with a retryable status that a retry would not change: `unavailable` reports
 * a feature this installation does not have, such as previews, and `guest_error` and
 * `timeout` a file action the Box could not carry out.
 */
const FINAL_CODES = new Set(["unavailable", "guest_error", "timeout"]);
/**
 * The API does not count Box lifecycle, command, or file requests against its per-caller rate
 * limits, so the client does not pace them.
 */
const UNCOUNTED = /^\/v1\/boxes(?:\/|$)/;
/** Sends authenticated requests, retrying refusals and transient failures. */
export class Transport {
    #options;
    #base;
    #gate = new RateGate();
    constructor(options) {
        this.#options = options;
        this.#base = options.apiUrl.replace(/\/+$/, "");
    }
    /** How often a failed request is retried, for callers that retry on their own. */
    get maxRetries() {
        return this.#options.maxRetries;
    }
    /** A request whose response is JSON, or empty. */
    async request(method, path, options = {}) {
        const text = decode(await this.#exchange(method, path, "application/json", options));
        try {
            return (text ? JSON.parse(text) : undefined);
        }
        catch (error) {
            throw new CubicleConnectionError("invalid_response", `${method} ${path}: the response is not JSON`, { cause: error });
        }
    }
    /**
     * Every item of a list, read a page at a time as iteration reaches it. A page's `next`
     * cursor holds the list's filters, so `query` goes with the first request only, and each
     * later one sends the cursor and the page size.
     */
    async *list(path, options = {}) {
        const { limit, query: filters, ...rest } = options;
        const size = limit === undefined ? undefined : String(limit);
        let query = filters;
        for (;;) {
            const page = await this.request("GET", path, {
                ...rest,
                query: { ...query, limit: size },
            });
            yield* page.items;
            if (page.next === null)
                return;
            query = { cursor: page.next };
        }
    }
    /**
     * A `GET` whose response is a file, handed over as it arrives. Only the wait for it to
     * start is timed; `signal` still ends it at any point.
     */
    async download(path, options = {}) {
        const request = this.#prepare("GET", path, "application/octet-stream", options);
        const { response } = await this.#answer(request, options, true);
        return response.body ?? new Blob([]).stream();
    }
    /** Sends the request until it is answered with a success status, and returns the body. */
    async #exchange(method, path, accept, options) {
        return (await this.#answer(this.#prepare(method, path, accept, options), options, false)).body;
    }
    async #answer(request, options, streamed) {
        const { method, path } = request;
        const sendsStream = options.body instanceof ReadableStream;
        const retries = sendsStream ? 0 : (options.retries ?? this.#options.maxRetries);
        const paced = !UNCOUNTED.test(path);
        for (let attempt = 0;; attempt++) {
            options.signal?.throwIfAborted();
            if (paced)
                await this.#gate.enter(method, options.signal);
            const outcome = await this.#send(request, options.signal, streamed);
            if (outcome.kind === "answered" && outcome.response.ok)
                return outcome;
            if (paced)
                recordRefusal(this.#gate, method, outcome);
            const delay = attempt < retries ? retryDelay(outcome, request.repeatable, attempt) : undefined;
            if (delay === undefined)
                throw this.#failure(request, outcome);
            await sleep(delay, options.signal);
        }
    }
    #prepare(method, path, accept, options) {
        const { body } = options;
        const stream = body instanceof ReadableStream;
        const bytes = body instanceof Uint8Array || body instanceof Blob || stream;
        const query = new URLSearchParams(Object.entries(options.query ?? {}).flatMap(([name, value]) => [value ?? []].flat().map((one) => [name, one]))).toString();
        const headers = {
            accept,
            authorization: `Bearer ${this.#options.apiKey}`,
            ...(body === undefined
                ? {}
                : { "content-type": bytes ? "application/octet-stream" : "application/json" }),
            ...(options.idempotencyKey === undefined
                ? {}
                : { "idempotency-key": options.idempotencyKey }),
        };
        return {
            method,
            path,
            url: `${this.#base}${path}${query ? `?${query}` : ""}`,
            init: {
                method,
                headers,
                // A cast: `instanceof` leaves open that the bytes are in a SharedArrayBuffer.
                body: body === undefined ? undefined : bytes ? body : JSON.stringify(body),
                // Required to send a stream; not in every `RequestInit` type yet.
                ...(stream ? { duplex: "half" } : {}),
            },
            timeoutMs: Math.max(this.#options.requestTimeoutMs, options.timeoutMs ?? 0),
            // A request the server may already have carried out is repeated only when that is safe.
            repeatable: method === "GET" ||
                method === "DELETE" ||
                options.idempotencyKey !== undefined ||
                options.repeatable === true,
        };
    }
    /**
     * One request, cut off after its timeout. Rejects only when `signal` aborts. A `streamed`
     * success is returned with its body unread, and is no longer timed.
     */
    async #send(request, signal, streamed) {
        const timeout = new AbortController();
        const timer = setTimeout(() => timeout.abort(), request.timeoutMs);
        try {
            const response = await this.#options.fetch(request.url, {
                ...request.init,
                signal: signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
            });
            if (streamed && response.ok)
                return { kind: "answered", response, body: new Uint8Array() };
            return { kind: "answered", response, body: new Uint8Array(await response.arrayBuffer()) };
        }
        catch (error) {
            signal?.throwIfAborted();
            return { kind: "unreachable", error, timedOut: timeout.signal.aborted };
        }
        finally {
            clearTimeout(timer);
        }
    }
    #failure(request, outcome) {
        const where = `${request.method} ${request.path}`;
        if (outcome.kind === "answered")
            return apiError(outcome.response, decode(outcome.body));
        return outcome.timedOut
            ? new CubicleConnectionError("request_timeout", `${where}: no response within ${request.timeoutMs} ms`, { cause: outcome.error })
            : new CubicleConnectionError("connection_failed", `${where}: ${outcome.error.message}`, { cause: outcome.error });
    }
}
/** After a 429, nothing more is sent until the API has room, not only the refused request. */
function recordRefusal(gate, method, outcome) {
    if (outcome.kind !== "answered" || outcome.response.status !== 429)
        return;
    const retryAfterMs = parseRetryAfter(outcome.response.headers.get("retry-after")) ?? 0;
    // A longer Retry-After goes to the caller, who decides whether to keep sending.
    if (retryAfterMs <= MAX_RETRY_AFTER_MS)
        gate.refused(method, retryAfterMs);
}
/**
 * How long to wait before retrying a failed attempt, or undefined when its failure goes to
 * the caller. A rate-limited request was refused before it did anything, so it is always
 * safe to retry; anything else is retried only when repeating it is safe.
 */
function retryDelay(outcome, repeatable, attempt) {
    if (outcome.kind === "unreachable")
        return repeatable ? backoff(attempt) : undefined;
    const { status } = outcome.response;
    if (!RETRY_STATUSES.has(status) || !(repeatable || status === 429))
        return undefined;
    if (FINAL_CODES.has(errorFields(decode(outcome.body)).code))
        return undefined;
    const retryAfterMs = parseRetryAfter(outcome.response.headers.get("retry-after"));
    if (retryAfterMs === undefined)
        return backoff(attempt);
    return retryAfterMs <= MAX_RETRY_AFTER_MS ? retryAfterMs : undefined;
}
const decode = (body) => new TextDecoder().decode(body);
function apiError(response, text) {
    const { code, message, reason, ...detail } = errorFields(text);
    const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
    return new CubicleApiError(response.status, typeof code === "string" ? code : `http_${response.status}`, typeof message === "string" ? message : response.statusText || `HTTP ${response.status}`, typeof reason === "string" ? reason : undefined, detail, retryAfterMs === undefined ? undefined : Math.ceil(retryAfterMs / 1000));
}
/** The fields of the API's `{ error: { code, message, … } }` body, if it is one. */
function errorFields(text) {
    try {
        const error = JSON.parse(text)?.error;
        return typeof error === "object" && error !== null ? error : {};
    }
    catch {
        // Proxies in front of the API may answer with HTML or plain text.
        return {};
    }
}
function parseRetryAfter(value) {
    if (value === null)
        return undefined;
    if (/^\d+$/.test(value.trim()))
        return Number(value) * 1000;
    const at = Date.parse(value);
    return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}
/** Every item of a list, for the lists the API answers in one page. */
export async function collect(items) {
    const all = [];
    for await (const item of items)
        all.push(item);
    return all;
}
/** Exponential backoff from 0.5 s up to 8 s, with jitter so clients spread out. */
export function backoff(attempt) {
    const base = Math.min(8000, 500 * 2 ** attempt);
    return base / 2 + Math.random() * (base / 2);
}
/** Resolves after `ms`, or rejects with the signal's reason when it aborts first. */
export function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted)
            return reject(signal.reason);
        const onAbort = () => {
            clearTimeout(timer);
            reject(signal.reason);
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}
