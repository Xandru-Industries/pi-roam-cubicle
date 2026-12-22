import { collect } from "./http.js";
/**
 * Box HTTP/WebSocket previews (`box.previews`).
 *
 * @see {@link https://cubicle.sh/docs/guides/previews/ | Previews}
 */
export class BoxPreviews {
    #transport;
    #ref;
    /** @internal */
    constructor(transport, ref) {
        this.#transport = transport;
        this.#ref = ref;
    }
    /** Lists active previews for the Box (without tokens). */
    list(options = {}) {
        return collect(this.#transport.list(this.#path(), { signal: options.signal }));
    }
    /**
     * Creates a preview for `port` (or keeps the URL and rotates the token if one already exists).
     * Service must bind `0.0.0.0`. Valid traffic auto-starts paused Boxes.
     */
    create(port, options = {}) {
        return this.#call("POST", "", {
            body: { port, expiresAt: options.expiresAt },
            signal: options.signal,
            // A repeat replaces the token of an attempt whose answer was lost.
            repeatable: true,
        });
    }
    /** Deletes the preview for `port`, ending its URL, token, and browser sessions. */
    delete(port, options = {}) {
        return this.#call("DELETE", `/${port}`, options);
    }
    #call(method, suffix, options) {
        return this.#transport.request(method, this.#path(suffix), options);
    }
    #path(suffix = "") {
        return `/v1/boxes/${encodeURIComponent(this.#ref)}/previews${suffix}`;
    }
}
