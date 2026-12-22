import { collect } from "./http.js";
/**
 * Organization environments (`cubicle.environments`). Variables are secret by default.
 *
 * @see {@link https://cubicle.sh/docs/guides/environments/ | Environments}
 */
export class Environments {
    #transport;
    #org;
    /** @internal */
    constructor(transport, org) {
        this.#transport = transport;
        this.#org = org;
    }
    /** Lists all environments in the org. */
    async list(options = {}) {
        return collect(this.#transport.list(await this.#path(options), { signal: options.signal }));
    }
    /** Creates an environment with optional initial variables (not auto-retried). */
    async create(name, options = {}) {
        return this.#transport.request("POST", await this.#path(options), {
            signal: options.signal,
            body: { name, variables: options.variables },
            retries: 0,
        });
    }
    /** Returns one environment by name. */
    async get(name, options = {}) {
        return this.#transport.request("GET", await this.#path(options, name), {
            signal: options.signal,
        });
    }
    /** Deletes an environment (fails with `409 in_use` while any Box uses it). */
    async delete(name, options = {}) {
        return this.#transport.request("DELETE", await this.#path(options, name), {
            signal: options.signal,
        });
    }
    /** Merges variable updates (`null` removes a key; omitted keys stay unchanged). */
    async update(name, params, options = {}) {
        // Applying the same changes again leaves the same environment.
        return this.#transport.request("PATCH", await this.#path(options, name), {
            signal: options.signal,
            body: params,
            repeatable: true,
        });
    }
    async #path(options, environment) {
        const base = `/v1/orgs/${encodeURIComponent(await this.#org(options))}/environments`;
        return environment ? `${base}/${encodeURIComponent(environment)}` : base;
    }
}
