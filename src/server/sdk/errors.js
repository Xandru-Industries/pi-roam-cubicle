/**
 * Base class for all SDK errors (`missing_api_key`, `invalid_option`, `org_required`, `snapshot_failed`).
 *
 * @see {@link https://cubicle.sh/docs/sdk/errors/ | Errors and retries}
 */
export class CubicleError extends Error {
    code;
    /** Always `"CubicleError"`. */
    name = "CubicleError";
    constructor(
    /** Stable machine-readable error code. */
    code, message, options) {
        super(message, options);
        this.code = code;
    }
}
/**
 * HTTP error returned by the API after any retries. Branch on `code` and `reason` (for `409 conflict`).
 */
export class CubicleApiError extends CubicleError {
    status;
    reason;
    detail;
    retryAfterSeconds;
    /** Always `"CubicleApiError"`. */
    name = "CubicleApiError";
    constructor(
    /** HTTP status code. */
    status, code, message, 
    /** Conflict sub-code (e.g. `name_taken`, `box_not_running`, `box_busy`), if present. */
    reason, 
    /** Extra error fields (e.g. `errno` for file errors, `required`/`granted` for permissions). */
    detail, 
    /** `Retry-After` delay in seconds, if present. */
    retryAfterSeconds) {
        super(code, message);
        this.status = status;
        this.reason = reason;
        this.detail = detail;
        this.retryAfterSeconds = retryAfterSeconds;
    }
}
/** Network failure, request timeout (`request_timeout`), or non-JSON response (`invalid_response`). */
export class CubicleConnectionError extends CubicleError {
    /** Always `"CubicleConnectionError"`. */
    name = "CubicleConnectionError";
}
/** Wait timed out (`code: "wait_timeout"`). Server-side work continues. */
export class CubicleTimeoutError extends CubicleError {
    last;
    /** Always `"CubicleTimeoutError"`. */
    name = "CubicleTimeoutError";
    constructor(message, 
    /** Last polled record, if any. */
    last) {
        super("wait_timeout", message);
        this.last = last;
    }
}
/**
 * Command did not finish `complete` (`command_timeout`, `command_cancelled`, or `command_failed`).
 * Non-zero exit codes resolve normally and do not throw this error.
 */
export class CubicleCommandError extends CubicleError {
    command;
    /** Always `"CubicleCommandError"`. */
    name = "CubicleCommandError";
    /** @param command - Final command record (`startedAt === null` means it never ran). */
    constructor(command) {
        super(`command_${command.state}`, `command ${command.id} ${command.state}` + (command.failure ? `: ${command.failure}` : ""));
        this.command = command;
    }
}
/**
 * Box could not reach the awaited state (`box_failed`, `pause_failed`, `restore_failed`, or `box_superseded`).
 */
export class CubicleBoxError extends CubicleError {
    box;
    /** Always `"CubicleBoxError"`. */
    name = "CubicleBoxError";
    constructor(code, message, 
    /** Last observed Box record. */
    box) {
        super(code, message);
        this.box = box;
    }
}
