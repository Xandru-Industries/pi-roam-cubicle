import { Commands, execute } from "./commands.js";
import { CubicleApiError, CubicleBoxError, CubicleError } from "./errors.js";
import { Files } from "./files.js";
import { collect } from "./http.js";
import { BoxPreviews } from "./previews.js";
import { poll } from "./wait.js";
/** Boots, saves and shutdowns take seconds to minutes; lifecycle waits default to 5 minutes. */
const LIFECYCLE_TIMEOUT_MS = 5 * 60_000;
/**
 * Snapshots and restores copy whole disks, so their waits default to 15 minutes, as does the
 * wait of a create from a snapshot.
 *
 * @internal
 */
export const DISK_COPY_TIMEOUT_MS = 15 * 60_000;
/**
 * Maximum time the API holds a waited lifecycle mutation (`wait: true`) before answering `202`.
 *
 * @internal
 */
export const SERVER_WAIT_MS = 60_000;
/**
 * Extra time per waited HTTP attempt so the server's 60 s answer arrives before the client cuts off.
 *
 * @internal
 */
export const WAITED_ATTEMPT_MARGIN_MS = 15_000;
/**
 * Whether a lifecycle mutation should ask the API to wait inline (`wait: true`), leaving short
 * caller timeouts (`< 60 s`) to polling so `CubicleTimeoutError` fires on time.
 *
 * @internal
 */
export const inlineWait = (wait, timeoutMs) => wait !== false && timeoutMs >= SERVER_WAIT_MS;
/**
 * Box management (`cubicle.boxes`). `ref` accepts a UUID, `ORG/NAME`, or unique bare `NAME`.
 *
 * @see {@link https://cubicle.sh/docs/sdk/ | Using the SDK}
 */
export class Boxes {
    #context;
    /** @internal */
    constructor(context) {
        this.#context = context;
    }
    /** Lists base images and whether each is currently available. */
    baseImages(options = {}) {
        return collect(this.#context.transport.list("/v1/base-images", { signal: options.signal }));
    }
    /** Lists available Box sizes and their vCPU, memory, and disk specs. */
    sizes(options = {}) {
        return collect(this.#context.transport.list("/v1/box-sizes", { signal: options.signal }));
    }
    /**
     * Creates a Box and waits until `running` (5 min default; 15 min with `snapshotId`) unless
     * `wait: false`.
     */
    async create(params = {}, options = {}) {
        // A Node seeding a clone from shared storage downloads the snapshot before it boots.
        const timeoutMs = options.timeoutMs ?? (params.snapshotId ? DISK_COPY_TIMEOUT_MS : LIFECYCLE_TIMEOUT_MS);
        const wait = inlineWait(options.wait, timeoutMs);
        const startedAt = Date.now();
        const info = await this.#context.transport.request("POST", "/v1/boxes", {
            body: {
                ...params,
                org: params.org ?? this.#context.org,
                ...(wait ? { wait: true } : {}),
            },
            idempotencyKey: idempotencyKey(options),
            signal: options.signal,
            timeoutMs: wait ? SERVER_WAIT_MS + WAITED_ATTEMPT_MARGIN_MS : undefined,
        });
        if (options.wait !== false && !settles("ready")(info)) {
            const remaining = Math.max(0, timeoutMs - (Date.now() - startedAt));
            await this.#waitFor(info.id, "ready", { ...options, timeoutMs: remaining }, info, timeoutMs);
        }
        return new Box(info, this);
    }
    /** Forks a Box at the same size (inherits env, labels, and auto-pause unless overridden). */
    async fork(ref, params = {}, options = {}) {
        const timeoutMs = options.timeoutMs ?? LIFECYCLE_TIMEOUT_MS;
        const wait = inlineWait(options.wait, timeoutMs);
        const startedAt = Date.now();
        const info = await this.#call("POST", ref, "/fork", {
            body: { ...params, ...(wait ? { wait: true } : {}) },
            idempotencyKey: idempotencyKey(options),
            signal: options.signal,
            timeoutMs: wait ? SERVER_WAIT_MS + WAITED_ATTEMPT_MARGIN_MS : undefined,
        });
        if (options.wait !== false && !settles("ready")(info)) {
            const remaining = Math.max(0, timeoutMs - (Date.now() - startedAt));
            await this.#waitFor(info.id, "ready", { ...options, timeoutMs: remaining }, info, timeoutMs);
        }
        return new Box(info, this);
    }
    /** Lists live Boxes forked directly from `ref`, newest first. */
    listForks(ref, options = {}) {
        return this.#context.transport.list(`${path(this.#qualify(ref))}/forks`, {
            limit: options.limit,
            signal: options.signal,
        });
    }
    /** Returns the current Box record. */
    get(ref, options = {}) {
        return this.#call("GET", ref, "", { signal: options.signal });
    }
    /** Lists Boxes newest first (lazily paginated). Filter by `org`, `labels` (AND), or `state` (OR). */
    list(options = {}) {
        const labels = Object.entries(options.labels ?? {});
        const state = options.state === undefined ? undefined : [options.state].flat();
        return this.#context.transport.list("/v1/boxes", {
            query: {
                org: options.org ?? this.#context.org,
                // The key ends at the first `:`, so a value may hold one.
                label: labels.map(([key, value]) => `${key}:${value}`),
                state,
            },
            limit: options.limit,
            signal: options.signal,
        });
    }
    ref(ref) {
        return typeof ref === "string" ? new BoxRef(ref, this) : new Box(ref, this);
    }
    /** Starts or resumes the Box and waits until `running` (5 min default) unless `wait: false`. */
    start(ref, options = {}) {
        return this.#lifecycle(ref, "start", undefined, "ready", options);
    }
    /** Pauses the Box (saving memory unless `includeMemory: false`) and waits until `paused`. */
    pause(ref, options = {}) {
        const includeMemory = options.includeMemory ?? true;
        return this.#lifecycle(ref, "pause", { includeMemory }, includeMemory ? "paused" : "shut down", options);
    }
    /** Updates a Box's `name`, `labels`, `pauseOnIdleSeconds`, or `environment`. */
    update(ref, params, options = {}) {
        // Setting the same values again changes nothing more.
        return this.#call("PATCH", ref, "", { body: params, repeatable: true, signal: options.signal });
    }
    /** Permanently deletes the Box and its disk (published snapshots are kept), waiting until removed unless `wait: false`. */
    async delete(ref, options = {}) {
        const timeoutMs = options.timeoutMs ?? LIFECYCLE_TIMEOUT_MS;
        const wait = inlineWait(options.wait, timeoutMs);
        const startedAt = Date.now();
        // Delete by ID, so a retry after a lost response cannot reach a newer Box of that name.
        const box = await this.get(ref, options);
        // A 204 means deletion already completed; a 404 means a retried attempt found it already
        // marked deleting (or gone), so we still confirm removal via GET unless 204 was returned.
        let deleted = false;
        await this.#context.transport
            .request("DELETE", path(box.id), {
            query: wait ? { wait: "true" } : undefined,
            signal: options.signal,
            timeoutMs: wait ? SERVER_WAIT_MS + WAITED_ATTEMPT_MARGIN_MS : undefined,
        })
            .then((res) => {
            if (res === undefined)
                deleted = true;
        })
            .catch(unlessNotFound);
        if (options.wait === false || deleted)
            return;
        const left = Math.max(0, timeoutMs - (Date.now() - startedAt));
        // By its ID the Box reads `deleting` until its Node has removed it; then it is not found.
        await poll(`deleting box ${box.name}`, (signal) => this.#context.transport
            .request("GET", path(box.id), { signal, retries: 0 })
            .catch((error) => {
            if (!isNotFound(error))
                throw error;
            return undefined;
        }), (current) => current === undefined, this.#pollOptions({ ...options, timeoutMs: left }, LIFECYCLE_TIMEOUT_MS));
    }
    /**
     * Runs `argv` without a shell (wrap shell syntax in `["sh", "-c", "…"]`) and waits for
     * completion. Non-zero exit codes resolve normally; timeout/cancel/failure throws
     * {@link CubicleCommandError}.
     */
    async exec(ref, argv, options = {}) {
        if (options.wake)
            await this.#wake(ref, options.signal);
        return execute(this.#commandsContext(ref), this.#qualify(ref), argv, options);
    }
    /** Returns a {@link Commands} client for `ref`. */
    commands(ref) {
        return new Commands(this.#commandsContext(ref), this.#qualify(ref));
    }
    /** Returns a {@link Files} client for `ref`. */
    files(ref) {
        return new Files(this.#context.transport, this.#qualify(ref));
    }
    /** Returns a {@link BoxPreviews} client for `ref`. */
    previews(ref) {
        return new BoxPreviews(this.#context.transport, this.#qualify(ref));
    }
    /** Waits until the Box reaches `target` (`ready`, `paused`, or `restored`; 5 min default). */
    waitUntil(ref, target, options = {}) {
        return this.#waitFor(ref, target, options);
    }
    /** Waits until the Box is `running` (alias for `waitUntil(ref, "ready", options)`). */
    waitUntilReady(ref, options = {}) {
        return this.waitUntil(ref, "ready", options);
    }
    /** Takes a snapshot of the Box in any state without stopping it; waits up to 15 min unless `wait: false`. */
    async snapshot(ref, name, options = {}) {
        const timeoutMs = options.timeoutMs ?? DISK_COPY_TIMEOUT_MS;
        const wait = inlineWait(options.wait, timeoutMs);
        const startedAt = Date.now();
        const accepted = await this.#call("POST", ref, "/snapshots", {
            body: {
                name,
                ...(options.includeMemory !== undefined ? { includeMemory: options.includeMemory } : {}),
                ...(wait ? { wait: true } : {}),
            },
            idempotencyKey: idempotencyKey(options),
            signal: options.signal,
            timeoutMs: wait ? SERVER_WAIT_MS + WAITED_ATTEMPT_MARGIN_MS : undefined,
        });
        if (options.wait === false)
            return accepted;
        if (accepted.state === "complete")
            return accepted;
        if (accepted.state === "failed")
            throw snapshotFailed(accepted);
        const remaining = Math.max(0, timeoutMs - (Date.now() - startedAt));
        return waitForSnapshot(this.#context, accepted.id, { ...options, timeoutMs: remaining }, accepted);
    }
    /** A request to `/v1/boxes/{ref}{suffix}`. */
    #call(method, ref, suffix, options) {
        return this.#context.transport.request(method, `${path(this.#qualify(ref))}${suffix}`, options);
    }
    #qualify(ref) {
        return qualify(this.#context.org, ref);
    }
    #commandsContext(ref) {
        return {
            transport: this.#context.transport,
            pollIntervalMs: this.#context.pollIntervalMs,
            wake: (signal) => this.#wake(ref, signal),
        };
    }
    async #lifecycle(ref, action, body, target, options) {
        const timeoutMs = options.timeoutMs ?? LIFECYCLE_TIMEOUT_MS;
        const wait = inlineWait(options.wait, timeoutMs);
        const startedAt = Date.now();
        // Repeating a start or pause after a lost response asks for the same thing again. Starting
        // a Box that is already running and healthy is a no-op.
        const info = await this.#call("POST", ref, `/${action}`, {
            body: wait ? { ...body, wait: true } : body,
            repeatable: true,
            signal: options.signal,
            timeoutMs: wait ? SERVER_WAIT_MS + WAITED_ATTEMPT_MARGIN_MS : undefined,
        });
        if (options.wait === false || settles(target)(info))
            return info;
        const remaining = Math.max(0, timeoutMs - (Date.now() - startedAt));
        return this.#waitFor(info.id, target, { ...options, timeoutMs: remaining }, info, timeoutMs);
    }
    /** Follows the Box until `target`; `seen` is a record already read, for errors. */
    #waitFor(ref, target, options, seen, reportTimeoutMs) {
        return poll(`box ${ref} becoming ${target === "shut down" ? "paused" : target}`, (signal, last) => this.#call("GET", ref, "", { signal, retries: 0 }).catch((error) => {
            const known = last ?? seen;
            // The Box was there, so a 404 means it has been deleted since.
            if (known && isNotFound(error)) {
                throw new CubicleBoxError("box_superseded", `box ${known.name} was deleted`, known);
            }
            throw error;
        }), settles(target), {
            ...this.#pollOptions(options, LIFECYCLE_TIMEOUT_MS),
            ...(reportTimeoutMs !== undefined ? { reportTimeoutMs } : {}),
        });
    }
    async #wake(ref, signal) {
        const box = await this.get(ref, { signal });
        if (box.state === "running")
            return;
        // A Box that is already creating or starting is only waited for; one whose Node is not
        // reporting may be running too.
        if (box.state === "creating" || box.state === "starting" || box.state === "unknown") {
            await this.#waitFor(box.id, "ready", { signal }, box);
        }
        else {
            await this.start(box.id, { signal });
        }
    }
    #pollOptions(options, timeoutMs) {
        return {
            timeoutMs: options.timeoutMs ?? timeoutMs,
            intervalMs: this.#context.pollIntervalMs,
            pace: this.#context.pace,
            signal: options.signal,
        };
    }
}
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/**
 * A Box reference as it is sent: a bare name gets the client's organization, as `ORG/NAME`,
 * when the client has one. An ID or `ORG/NAME` is sent as it is.
 *
 * @internal
 */
export function qualify(org, ref) {
    return org && !ref.includes("/") && !UUID.test(ref) ? `${org}/${ref}` : ref;
}
const path = (ref) => `/v1/boxes/${encodeURIComponent(ref)}`;
/** @internal */
export const idempotencyKey = (options) => options.idempotencyKey ?? crypto.randomUUID();
const isNotFound = (error) => error instanceof CubicleApiError && error.status === 404;
const unlessNotFound = (error) => {
    if (!isNotFound(error))
        throw error;
};
const reason = (box) => (box.failure ? `: ${box.failure}` : "");
const snapshotFailed = (snapshot) => new CubicleError("snapshot_failed", `snapshot ${snapshot.name} of box ${snapshot.box.name} failed` +
    (snapshot.failure ? `: ${snapshot.failure}` : ""));
/**
 * Polls a snapshot until it ends `complete`, or rejects with `snapshot_failed` if it ends `failed`.
 *
 * @internal
 */
export async function waitForSnapshot(context, snapshotId, options = {}, accepted) {
    const label = accepted
        ? `snapshot ${accepted.name} of box ${accepted.box.name}`
        : `snapshot ${snapshotId}`;
    const snapshot = await poll(label, (signal) => context.transport.request("GET", `/v1/snapshots/${encodeURIComponent(snapshotId)}`, {
        signal,
        retries: 0,
    }), (current) => current.state !== "pending", {
        timeoutMs: options.timeoutMs ?? DISK_COPY_TIMEOUT_MS,
        intervalMs: context.pollIntervalMs,
        pace: context.pace,
        signal: options.signal,
    });
    if (snapshot.state === "failed") {
        throw snapshotFailed(snapshot);
    }
    return snapshot;
}
/**
 * Decides each poll of a wait for `goal`: true once reached, false to keep polling. Throws
 * when the Box cannot get there on its own. `state` already accounts for the latest request,
 * so a Box heading the other way was asked to by something else: another request, or Cubicle
 * itself (an automatic pause, billing, maintenance), which is why no message names a cause.
 *
 * @internal
 */
export function settles(goal) {
    const superseded = (box) => new CubicleBoxError("box_superseded", `box ${box.name} is ${box.state}${reason(box)}`, box);
    return (box) => {
        if (box.state === "failed") {
            throw new CubicleBoxError("box_failed", `box ${box.name} failed${reason(box)}`, box);
        }
        if (box.state === "deleting")
            throw superseded(box);
        // A restore stops the Box, and then starts it again if it was running, or leaves it paused.
        if (box.state === "restoring")
            return false;
        if (goal === "restored") {
            // A restore that failed leaves the Box paused, with the reason, and does not start it.
            if (box.state === "paused" && box.failure) {
                throw new CubicleBoxError("restore_failed", `box ${box.name}: ${box.failure}`, box);
            }
            return box.state === "running" || box.state === "paused";
        }
        if (goal === "ready") {
            if (box.state === "pausing" || box.state === "paused")
                throw superseded(box);
            return box.state === "running";
        }
        if (box.state === "paused")
            return goal === "paused" || !box.memorySaved;
        if (box.state === "running" || box.state === "starting") {
            // A pause that could not save the memory leaves the Box on, with the reason: it reads
            // `starting` until it can be used again, and `running` from then on.
            if (box.failure) {
                throw new CubicleBoxError("pause_failed", `box ${box.name} could not be paused${reason(box)}; Cubicle tries again`, box);
            }
            throw superseded(box);
        }
        return false;
    };
}
/** Handle bound to a Box reference (`cubicle.boxes.ref(ref)`). Delegates to {@link Boxes}. */
export class BoxRef {
    /** Box ID, `ORG/NAME`, or bare `NAME`. */
    ref;
    #boxes;
    /** Command operations. */
    commands;
    /** File operations. */
    files;
    /** Preview operations. */
    previews;
    /** @internal */
    constructor(ref, boxes) {
        this.ref = ref;
        this.#boxes = boxes;
        this.commands = boxes.commands(ref);
        this.files = boxes.files(ref);
        this.previews = boxes.previews(ref);
    }
    /** See {@link Boxes.get}. */
    info(options = {}) {
        return this.#boxes.get(this.ref, options);
    }
    /** See {@link Boxes.start}. */
    start(options = {}) {
        return this.#boxes.start(this.ref, options);
    }
    /** See {@link Boxes.pause}. */
    pause(options = {}) {
        return this.#boxes.pause(this.ref, options);
    }
    /** See {@link Boxes.update}. */
    update(params, options = {}) {
        return this.#boxes.update(this.ref, params, options);
    }
    /** See {@link Boxes.delete}. */
    delete(options = {}) {
        return this.#boxes.delete(this.ref, options);
    }
    /** See {@link Boxes.exec}. */
    exec(argv, options = {}) {
        return this.#boxes.exec(this.ref, argv, options);
    }
    /** See {@link Boxes.waitUntil}. */
    waitUntil(target, options = {}) {
        return this.#boxes.waitUntil(this.ref, target, options);
    }
    /** See {@link Boxes.waitUntilReady}. */
    waitUntilReady(options = {}) {
        return this.#boxes.waitUntilReady(this.ref, options);
    }
    /** See {@link Boxes.snapshot}. */
    snapshot(name, options = {}) {
        return this.#boxes.snapshot(this.ref, name, options);
    }
    /** See {@link Boxes.fork}. */
    fork(params = {}, options = {}) {
        return this.#boxes.fork(this.ref, params, options);
    }
    /** See {@link Boxes.listForks}. */
    listForks(options = {}) {
        return this.#boxes.listForks(this.ref, options);
    }
}
/** Box handle addressed by UUID (safe across renames), returned by `create` or `ref(info)`. */
export class Box extends BoxRef {
    /** Immutable Box UUID. */
    id;
    /** Name at creation time. */
    name;
    /** Creator. */
    createdBy;
    /** Owning organization. */
    org;
    /** @internal */
    constructor(info, boxes) {
        super(info.id, boxes);
        this.id = info.id;
        this.name = info.name;
        this.createdBy = info.createdBy;
        this.org = { id: info.org.id, name: info.org.name };
    }
}
