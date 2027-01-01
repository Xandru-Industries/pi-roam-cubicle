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
	return {
		/** A person or an agent asked for Box `boxId`. */
		intent(boxId: string) {
			intents.set(boxId, now());
		},
		/** The Box was paused on purpose, so no earlier intent may undo it. */
		paused(boxId: string) {
			intents.delete(boxId);
		},
		/** Returns Box `boxId`, starting it if paused and asked for in the last 2 minutes; otherwise throws, leaving it. */
		async admit(client: CubicleClient, boxId: string, signal?: AbortSignal): Promise<BoxInfo> {
			const box = await client.boxes.get(boxId, { signal });
			if (box.state !== "paused" && box.state !== "pausing") return box;
			const at = intents.get(boxId);
			if (at === undefined || now() - at > intentMs)
				throw invalid("args", `cubicle: box ${boxId} is ${box.state} and nobody asked to wake it`, {
					message: messages.message("boxAsleep"),
				});
			return client.boxes.start(boxId, { signal });
		},
	};
}

export type WakeGate = ReturnType<typeof wakeGate>;
