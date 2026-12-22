import { CubicleConnectionError } from "./errors.js";
/**
 * A file call is answered once the Box has carried it out, or with `timeout` after 35 s, so
 * each attempt waits a little longer than that for the answer.
 */
const ATTEMPT_TIMEOUT_MS = 40_000;
/** The API ends an upload or download after an hour; a write may take that long to send. */
const TRANSFER_TIMEOUT_MS = 60 * 60 * 1000 + ATTEMPT_TIMEOUT_MS;
/**
 * Box filesystem operations (`box.files`). Requires a `running` Box; relative paths resolve
 * from guest home. Max 8 concurrent transfers per Box (`429 rate_limited`). Filesystem errors
 * carry `detail.errno`.
 */
export class Files {
    #transport;
    #ref;
    /** @internal */
    constructor(transport, ref) {
        this.#transport = transport;
        this.#ref = ref;
    }
    async read(path, options = {}) {
        const stream = await this.#transport.download(this.#path(), this.#options(path, options));
        if (options.format === "stream")
            return stream;
        let bytes;
        try {
            bytes = new Uint8Array(await new Response(stream).arrayBuffer());
        }
        catch (error) {
            options.signal?.throwIfAborted();
            throw new CubicleConnectionError("connection_failed", `GET ${this.#path()}: the download ended before the whole file arrived`, { cause: error });
        }
        return options.format === "bytes" ? bytes : new TextDecoder().decode(bytes);
    }
    /**
     * Atomically writes a file of any size with mode `0600` (creates missing parent directories;
     * replaces final symlinks). `ReadableStream` uploads are not auto-retried; pass a `Blob` for retries.
     */
    async write(path, data, options = {}) {
        const body = typeof data === "string"
            ? new TextEncoder().encode(data)
            : data instanceof ArrayBuffer
                ? new Uint8Array(data)
                : data;
        // Writing the same bytes again leaves the same file.
        return this.#transport.request("PUT", this.#path(), {
            ...this.#options(path, options),
            timeoutMs: TRANSFER_TIMEOUT_MS,
            body,
            repeatable: true,
        });
    }
    /** Lists immediate directory entries sorted by name (lazily paginated; non-recursive). */
    list(path, options = {}) {
        return this.#transport.list(this.#path("/list"), {
            ...this.#options(path, options),
            limit: options.limit,
        });
    }
    /** Returns metadata for a file or directory (does not follow a final symlink). */
    getInfo(path, options = {}) {
        return this.#transport.request("GET", this.#path("/info"), this.#options(path, options));
    }
    /** Removes a file, symlink, or empty directory (not recursive). */
    remove(path, options = {}) {
        return this.#transport.request("DELETE", this.#path(), this.#options(path, options));
    }
    #path(suffix = "") {
        return `/v1/boxes/${encodeURIComponent(this.#ref)}/files${suffix}`;
    }
    #options(path, options) {
        return { query: { path }, signal: options.signal, timeoutMs: ATTEMPT_TIMEOUT_MS };
    }
}
