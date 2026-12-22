/** How long an empty API budget takes to refill. */
const BUDGET_WINDOW_MS = 60_000;
/** Just under the API's limits of 600 and 120, so that network jitter cannot tip a request over. */
const REQUESTS_PER_MINUTE = 500;
const WRITES_PER_MINUTE = 100;
/** One API budget as this client counts it: it can be spent in a burst and refills continuously. */
class Budget {
    #costMs;
    /** When the budget will be full again if nothing more is spent. */
    #fullAt = 0;
    constructor(perMinute) {
        this.#costMs = BUDGET_WINDOW_MS / perMinute;
    }
    /** How long until one more request fits. */
    waitMs(now) {
        return Math.max(0, this.#fullAt + this.#costMs - BUDGET_WINDOW_MS - now);
    }
    spend(now) {
        this.#fullAt = Math.max(this.#fullAt, now) + this.#costMs;
    }
    /** The API refused a request and has room again in `delayMs`, whatever this client counted. */
    exhausted(now, delayMs) {
        this.#fullAt = Math.max(this.#fullAt, now + delayMs + BUDGET_WINDOW_MS - this.#costMs);
    }
}
/**
 * Holds requests until they fit this client's budgets, because the API blocks a client address
 * that is refused more than 30 times in an hour. A request spends only when it is released: a
 * write charged earlier, while it waits for the shared budget, would have its charge refill
 * before it is sent, and a queue of them would then overrun the write budget.
 */
export class RateGate {
    #requests = new Budget(REQUESTS_PER_MINUTE);
    #reads = { budgets: [this.#requests], waiting: new Set() };
    #writes = {
        budgets: [this.#requests, new Budget(WRITES_PER_MINUTE)],
        waiting: new Set(),
    };
    #timer;
    /** Resolves when a request may be sent, or rejects when `signal` aborts first. */
    enter(method, signal) {
        const { waiting } = this.#lane(method);
        return new Promise((resolve, reject) => {
            if (signal?.aborted)
                return reject(signal.reason);
            const onAbort = () => {
                waiting.delete(release);
                reject(signal.reason);
                this.#release();
            };
            const release = () => {
                signal?.removeEventListener("abort", onAbort);
                resolve();
            };
            signal?.addEventListener("abort", onAbort, { once: true });
            waiting.add(release);
            this.#release();
        });
    }
    /** The API refused a request, and has room again in `delayMs`. */
    refused(method, delayMs) {
        const now = performance.now();
        for (const budget of this.#lane(method).budgets)
            budget.exhausted(now, delayMs);
    }
    #lane(method) {
        return method === "GET" ? this.#reads : this.#writes;
    }
    /** Releases every request that fits, then sets a timer for the next one. */
    #release() {
        clearTimeout(this.#timer);
        const now = performance.now();
        let soonest = Infinity;
        // Writes go first: their own budget leaves most of the shared one to reads.
        for (const { budgets, waiting } of [this.#writes, this.#reads]) {
            for (const release of waiting) {
                const waitMs = Math.max(...budgets.map((budget) => budget.waitMs(now)));
                if (waitMs > 0) {
                    soonest = Math.min(soonest, waitMs);
                    break;
                }
                for (const budget of budgets)
                    budget.spend(now);
                waiting.delete(release);
                release();
            }
        }
        if (soonest !== Infinity)
            this.#timer = setTimeout(() => this.#release(), soonest);
    }
}
