// The wake gate (TDD D8), the only code that starts a Box: a paused Box starts only within 2 minutes of a person's or
// agent's wake intent, so background reconnects and an open Box page leave it paused (R1.11, R2.7).

import type { BoxInfo } from "@cubicle-hq/sdk";
import { invalid } from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";
import type { CubicleClient } from "./client.ts";

/** How long after a wake intent admit may start the Box. */
const intentMs = 2 * 60_000;

/** A gate holding its own intents, keyed by Cubicle Box ID; `now` reads the clock. */
export function wakeGate(now = Date.now) {
	const intents = new Map<string, number>();
	/** Each made Box's state at the loop's last tick. */
	const seen = new Map<string, string>();
	const asleep = (state: string) => state === "paused" || state === "pausing";

	const refusal = (boxId: string, state: string) =>
		invalid("args", `cubicle: box ${boxId} is ${state} and nobody asked to wake it`, {
			message: messages.message("boxAsleep"),
		});

	return {
		/** A person or an agent asked for Box `boxId`. */
		intent(boxId: string) {
			intents.set(boxId, now());
		},
		/** The Box was paused on purpose, so no earlier intent may undo it. */
		paused(boxId: string) {
			intents.delete(boxId);
		},
		/** The pause loop saw Box `boxId` in `state`. */
		saw(boxId: string, state: string) {
			seen.set(boxId, state);
		},
		/** Returns Box `boxId`, starting it if paused and asked for in the last 2 minutes; otherwise throws, leaving it. */
		async admit(client: CubicleClient, boxId: string, signal?: AbortSignal): Promise<BoxInfo> {
			const at = intents.get(boxId);
			const asked = at !== undefined && now() - at <= intentMs;
			const known = seen.get(boxId);

			// A refusal answers from the loop's last tick, so a paused Box's open page costs no read every 5 s.
			if (!asked && known !== undefined && asleep(known)) throw refusal(boxId, known);

			const box = await client.boxes.get(boxId, { signal });

			if (asleep(box.state) && !asked) throw refusal(boxId, box.state);

			// Only the loop marks a Box asleep, so a wake from outside can't leave a stale refusal behind.
			seen.delete(boxId);

			return asleep(box.state) ? client.boxes.start(boxId, { signal }) : box;
		},
	};
}

export type WakeGate = ReturnType<typeof wakeGate>;
