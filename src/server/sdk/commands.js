import { CubicleCommandError, CubicleConnectionError } from "./errors.js";
import { backoff, sleep } from "./http.js";
import { poll } from "./wait.js";
/** How long {@link Commands.wait} waits unless `timeoutMs` says otherwise. */
const WAIT_TIMEOUT_MS = 15 * 60_000;
/** The longest command one request waits for: the API then answers with its whole result. */
const COMMAND_WAIT_SECONDS = 60;
/**
 * The API answers a request that waits within the command's timeout plus 30 s for it to be
 * queued and started. Each attempt gives the answer a little longer than that to arrive.
 */
const WAITED_ATTEMPT_MARGIN_MS = 45_000;
/** Exec waits for the command's own timeout plus this margin for queueing and reporting. */
const EXEC_MARGIN_MS = 2 * 60_000;
const EXEC_DEFAULT_TIMEOUT_SECONDS = 60;
const EXEC_MAX_TIMEOUT_SECONDS = 7 * 24 * 60 * 60;
const ended = (command) => command.state !== "pending" && command.state !== "running";
const path = (ref, suffix = "") => `/v1/boxes/${encodeURIComponent(ref)}/commands${suffix}`;
/**
 * Asks a Box to run a command, and resolves once the API accepted it. With `waitTimeoutMs`,
 * the API answers once the command has ended, or it stopped waiting for it; each attempt
 * waits that long for the answer.
 */
function submit(transport, ref, argv, options, waitTimeoutMs) {
    const { cwd, env, stdin, timeoutSeconds } = options;
    const wait = waitTimeoutMs === undefined ? undefined : true;
    return transport.request("POST", path(ref), {
        body: { argv, cwd, env, stdin, timeoutSeconds, wait },
        idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
        signal: options.signal,
        timeoutMs: waitTimeoutMs,
    });
}
/**
 * Runs a command and waits for it to end; see {@link Boxes.exec}. The Box is woken already.
 *
 * @internal
 */
export async function execute(context, ref, argv, options) {
    const { transport } = context;
    const { signal } = options;
    const commands = new Commands(context, ref);
    const seconds = Math.min(options.timeoutSeconds ?? EXEC_DEFAULT_TIMEOUT_SECONDS, EXEC_MAX_TIMEOUT_SECONDS);
    const deadline = Date.now() + seconds * 1000 + EXEC_MARGIN_MS;
    // A short command is answered once it has ended, in one request.
    const answer = seconds <= COMMAND_WAIT_SECONDS
        ? await submit(transport, ref, argv, options, seconds * 1000 + WAITED_ATTEMPT_MARGIN_MS)
        : await submit(transport, ref, argv, options);
    // The API was not asked to wait, or stopped waiting before the command ended.
    const { stdout, stderr, ...command } = ended(answer)
        ? answer
        : await commands.wait(answer.id, { timeoutMs: Math.max(0, deadline - Date.now()), signal });
    if (command.state !== "complete")
        throw new CubicleCommandError(command);
    if (typeof stdout === "string" && typeof stderr === "string") {
        return { ...command, stdout, stderr };
    }
    // The answer holds the output only when all of it is UTF-8 and not over 1 MiB.
    const [out, err] = await Promise.all([
        text(commands.stdout(command.id, { signal })),
        text(commands.stderr(command.id, { signal })),
    ]);
    return { ...command, stdout: out, stderr: err };
}
/** Bytes decoded as UTF-8, with U+FFFD for any that are not. */
async function text(bytes) {
    const decoder = new TextDecoder();
    let decoded = "";
    for await (const chunk of bytes)
        decoded += decoder.decode(chunk, { stream: true });
    return decoded + decoder.decode();
}
/** Command history, streaming output, and async command control (`box.commands`). */
export class Commands {
    #context;
    #ref;
    /** @internal */
    constructor(context, ref) {
        this.#context = context;
        this.#ref = ref;
    }
    /** Starts a command without waiting; stream output via {@link stdout}/{@link stderr}. */
    async start(argv, options = {}) {
        if (options.wake)
            await this.#context.wake(options.signal);
        return submit(this.#context.transport, this.#ref, argv, options);
    }
    /** Lists command history from the last 7 days, newest first (lazily paginated, without output). */
    list(options = {}) {
        return this.#context.transport.list(path(this.#ref), {
            limit: options.limit,
            signal: options.signal,
        });
    }
    /** Returns one command record by ID. */
    get(commandId, options = {}) {
        return this.#call("GET", commandId, "", options);
    }
    /** Polls until the command ends (default timeout 15 min) and returns it in any final state. */
    wait(commandId, options = {}) {
        return poll(`command ${commandId}`, (signal) => this.#call("GET", commandId, "", { signal, retries: 0 }), ended, {
            timeoutMs: options.timeoutMs ?? WAIT_TIMEOUT_MS,
            intervalMs: this.#context.pollIntervalMs,
            // The API does not count command reads against its rate limits.
            pace: async (signal) => signal.throwIfAborted(),
            signal: options.signal,
        });
    }
    /** Streams raw stdout bytes (follows while running, auto-resumes dropped connections). */
    stdout(commandId, options = {}) {
        return this.#output("stdout", commandId, options);
    }
    /** Streams raw stderr bytes (same options as {@link stdout}). */
    stderr(commandId, options = {}) {
        return this.#output("stderr", commandId, options);
    }
    /** Requests cancellation of a `pending` or `running` command. */
    cancel(commandId, options = {}) {
        return this.#call("POST", commandId, "/cancel", { ...options, repeatable: true });
    }
    async *#output(stream, commandId, options) {
        const { transport } = this.#context;
        const { signal } = options;
        const route = path(this.#ref, `/${encodeURIComponent(commandId)}/${stream}`);
        let offset = options.offset ?? 0;
        // Connections that broke in a row, without a byte in between.
        let drops = 0;
        for (;;) {
            const body = await transport.download(route, {
                query: {
                    offset: offset ? String(offset) : undefined,
                    follow: options.follow === false ? "false" : undefined,
                },
                signal,
            });
            const reader = body.getReader();
            try {
                for (;;) {
                    let read;
                    try {
                        read = await reader.read();
                    }
                    catch (error) {
                        signal?.throwIfAborted();
                        if (drops >= transport.maxRetries) {
                            throw new CubicleConnectionError("connection_failed", `GET ${route}: the connection broke after ${offset} bytes`, { cause: error });
                        }
                        break;
                    }
                    if (read.done)
                        return;
                    offset += read.value.byteLength;
                    drops = 0;
                    yield read.value;
                }
            }
            finally {
                // Reading stopped early closes the connection; the command keeps running.
                await reader.cancel().catch(() => { });
            }
            // Resumed behind the last byte read, so nothing arrives twice.
            await sleep(backoff(drops++), signal);
        }
    }
    #call(method, commandId, suffix, options) {
        return this.#context.transport.request(method, path(this.#ref, `/${encodeURIComponent(commandId)}${suffix}`), options);
    }
}
