import { DISK_COPY_TIMEOUT_MS, SERVER_WAIT_MS, WAITED_ATTEMPT_MARGIN_MS, idempotencyKey, inlineWait, qualify, settles, waitForSnapshot, } from "./boxes.js";
import { poll } from "./wait.js";
/** Snapshot operations (`cubicle.snapshots`). Take snapshots with {@link Boxes.snapshot}. */
export class Snapshots {
    #context;
    /** @internal */
    constructor(context) {
        this.#context = context;
    }
    /** Lists snapshots newest first (lazily paginated). Filter by `org` or `box`. */
    list(options = {}) {
        const { org } = this.#context;
        return this.#context.transport.list("/v1/snapshots", {
            query: {
                org: options.org ?? org,
                box: options.box === undefined ? undefined : qualify(org, options.box),
            },
            limit: options.limit,
            signal: options.signal,
        });
    }
    /** Returns one snapshot by ID. */
    get(snapshotId, options = {}) {
        return this.#context.transport.request("GET", path(snapshotId), options);
    }
    /** Polls until the snapshot is `complete` (default timeout 15 min); throws `snapshot_failed` on failure. */
    wait(snapshotId, options = {}) {
        return waitForSnapshot(this.#context, snapshotId, options);
    }
    /**
     * Restores a `complete` snapshot onto its source Box in place (replaces disk and resumes saved
     * memory when present unless `includeMemory: false`). Waits up to 15 min unless `wait: false`.
     */
    async restore(snapshotId, options = {}) {
        const { transport, pollIntervalMs, pace } = this.#context;
        const timeoutMs = options.timeoutMs ?? DISK_COPY_TIMEOUT_MS;
        const wait = inlineWait(options.wait, timeoutMs);
        const startedAt = Date.now();
        const body = {
            ...(options.includeMemory !== undefined ? { includeMemory: options.includeMemory } : {}),
            ...(wait ? { wait: true } : {}),
        };
        const accepted = await transport.request("POST", `${path(snapshotId)}/restore`, {
            body: Object.keys(body).length ? body : undefined,
            idempotencyKey: idempotencyKey(options),
            signal: options.signal,
            timeoutMs: wait ? SERVER_WAIT_MS + WAITED_ATTEMPT_MARGIN_MS : undefined,
        });
        if (options.wait === false || settles("restored")(accepted))
            return accepted;
        const remaining = Math.max(0, timeoutMs - (Date.now() - startedAt));
        return poll(`restoring box ${accepted.name}`, (signal) => transport.request("GET", `/v1/boxes/${encodeURIComponent(accepted.id)}`, {
            signal,
            retries: 0,
        }), settles("restored"), {
            timeoutMs: remaining,
            intervalMs: pollIntervalMs,
            pace,
            signal: options.signal,
        });
    }
    /** Permanently deletes a snapshot (existing Boxes created from it are unaffected). */
    delete(snapshotId, options = {}) {
        return this.#context.transport.request("DELETE", path(snapshotId), options);
    }
}
const path = (snapshotId) => `/v1/snapshots/${encodeURIComponent(snapshotId)}`;
