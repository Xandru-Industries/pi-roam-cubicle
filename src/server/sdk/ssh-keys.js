import { collect } from "./http.js";
/**
 * Caller SSH keys (`cubicle.sshKeys`; requires a session or application key with `boxes:connect`).
 *
 * @see {@link https://cubicle.sh/docs/guides/ssh/ | SSH into a Box}
 */
export class SshKeys {
    #transport;
    /** @internal */
    constructor(transport) {
        this.#transport = transport;
    }
    /** Lists registered SSH keys oldest first. */
    list(options = {}) {
        return collect(this.#transport.list("/v1/ssh-keys", { signal: options.signal }));
    }
    /** Registers an `ssh-ed25519` public key across all Boxes in your organizations. */
    add(publicKey, options = {}) {
        return this.#transport.request("POST", "/v1/ssh-keys", {
            body: { publicKey },
            signal: options.signal,
            retries: 0,
        });
    }
    /** Removes an SSH key by ID. */
    remove(keyId, options = {}) {
        return this.#transport.request("DELETE", `/v1/ssh-keys/${encodeURIComponent(keyId)}`, {
            signal: options.signal,
        });
    }
}
