import { Boxes } from "./boxes.js";
import { CubicleError } from "./errors.js";
import { MAX_TIMER_MS, Transport } from "./http.js";
import { Environments } from "./environments.js";
import { Snapshots } from "./snapshots.js";
import { SshKeys } from "./ssh-keys.js";
import { pacer } from "./wait.js";
/** The Cubicle API, used when neither `apiUrl` nor `CB_SDK_API_URL` is set. */
const DEFAULT_API_URL = "https://api.cubicle.sh";
/**
 * Cubicle API client. Share one instance per process to coordinate rate-limit pacing.
 *
 * @see {@link https://cubicle.sh/docs/sdk/ | Using the SDK}
 */
export class Cubicle {
    /** Box management. */
    boxes;
    /** Snapshot management. */
    snapshots;
    /** Organization environments. */
    environments;
    /** SSH keys (application keys with `boxes:connect`, or sessions). */
    sshKeys;
    #transport;
    #org;
    #defaultOrg;
    /**
     * Creates a client without sending a request. Throws `missing_api_key` or `invalid_option` on invalid config.
     */
    constructor(options = {}) {
        const env = environment();
        // An empty value counts as unset, as it does for the key.
        const apiUrl = (options.apiUrl ?? env.CB_SDK_API_URL) || DEFAULT_API_URL;
        const apiKey = options.apiKey ?? env.CB_SDK_API_KEY;
        if (!apiKey)
            throw new CubicleError("missing_api_key", "pass apiKey or set CB_SDK_API_KEY");
        if (!httpUrl(apiUrl)) {
            throw new CubicleError("invalid_option", `apiUrl must be an http or https URL: ${apiUrl}`);
        }
        const pollIntervalMs = Math.ceil(number("pollIntervalMs", options.pollIntervalMs ?? 250, 1, MAX_TIMER_MS));
        const pollsPerSecond = number("maxPollsPerSecond", options.maxPollsPerSecond ?? 30, 0.001, 1000);
        const pace = pacer(1000 / pollsPerSecond);
        this.#org = options.org;
        this.#transport = new Transport({
            apiUrl,
            apiKey,
            fetch: options.fetch ?? ((input, init) => globalThis.fetch(input, init)),
            requestTimeoutMs: Math.ceil(number("requestTimeoutMs", options.requestTimeoutMs ?? 30_000, 1, MAX_TIMER_MS)),
            maxRetries: Math.floor(number("maxRetries", options.maxRetries ?? 3, 0, 100)),
        });
        // Box and snapshot waits share one poll budget.
        const context = { transport: this.#transport, pollIntervalMs, pace, org: options.org };
        this.boxes = new Boxes(context);
        this.snapshots = new Snapshots(context);
        this.environments = new Environments(this.#transport, (options) => this.#orgFor(options));
        this.sshKeys = new SshKeys(this.#transport);
    }
    /** Returns the caller's identity and organizations (`GET /v1/me`). */
    me(options = {}) {
        return this.#transport.request("GET", "/v1/me", { signal: options.signal });
    }
    /** The organization of an environments call. */
    #orgFor(options) {
        return options.org
            ? Promise.resolve(options.org)
            : abortable(() => this.#resolveDefaultOrg(), options.signal);
    }
    /**
     * The configured organization, else the API key's, else the caller's only one. Concurrent
     * callers share one lookup, so each races it against its own signal.
     */
    #resolveDefaultOrg() {
        if (this.#org)
            return Promise.resolve(this.#org);
        this.#defaultOrg ??= this.me().then((me) => {
            const org = me.apiKey?.orgId ?? (me.orgs.length === 1 ? me.orgs[0].id : undefined);
            if (!org) {
                throw new CubicleError("org_required", `pass org: ${me.identity} belongs to ${me.orgs.length} organizations`);
            }
            return org;
        }, (error) => {
            // A failed lookup is retried by the next call instead of being cached.
            this.#defaultOrg = undefined;
            throw error;
        });
        return this.#defaultOrg;
    }
}
/**
 * Runs `start`, rejecting with the signal's reason when it aborts first. An aborted signal
 * starts nothing: nobody would be left to handle the failure of what it started.
 */
function abortable(start, signal) {
    if (!signal)
        return start();
    if (signal.aborted)
        return Promise.reject(signal.reason);
    const promise = start();
    return new Promise((resolve, reject) => {
        const onAbort = () => reject(signal.reason);
        signal.addEventListener("abort", onAbort, { once: true });
        promise.then((value) => {
            signal.removeEventListener("abort", onAbort);
            resolve(value);
        }, (error) => {
            signal.removeEventListener("abort", onAbort);
            reject(error);
        });
    });
}
function number(name, value, min, max) {
    if (!Number.isFinite(value) || value < min || value > max) {
        throw new CubicleError("invalid_option", `${name} must be between ${min} and ${max}`);
    }
    return value;
}
function httpUrl(value) {
    try {
        return ["http:", "https:"].includes(new URL(value).protocol);
    }
    catch {
        return false;
    }
}
/** Environment variables where the runtime has them (Node, Bun, Deno); empty elsewhere. */
function environment() {
    const process = globalThis.process;
    return process?.env ?? {};
}
