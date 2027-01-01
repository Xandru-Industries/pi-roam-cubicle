// The pause loop (TDD D9): every 30 seconds it reads the Boxes this Pi made and pauses, with memory, each one past both
// of its clocks' windows. Cubicle's own idle timer never fires under Pi Roam's traffic (R1.10), so this is the rule.

import type { BoxInfo } from "@cubicle-hq/sdk";
import {
	BACKGROUND_CONTEXT,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	reportError,
} from "@earendil-works/pi-roam/v1";
import type { CubicleBoxId } from "../contract.ts";
import { boxesPlugin } from "../plugin.ts";
import { CubicleAccess } from "./access.ts";
import type { CubicleClient } from "./client.ts";
import type { WakeGate } from "./gate.ts";
import type { IdleClocks } from "./leases.ts";

const tickMs = 30_000;

export type PauseTick = {
	client: CubicleClient;
	/** This Pi's `pi-roam-made` label value. */
	installId: string;
	clocks: IdleClocks;
	gate: WakeGate;
	/** The CubicleBox thing the made record under make key `key` names, if any. */
	machineOf(key: string): Promise<CubicleBoxId | undefined>;
	/** Keeps what the loop saw of `machine`'s Box, `paused` once the loop paused it. */
	saw(machine: CubicleBoxId, box: BoxInfo, paused: boolean): Promise<void>;
	signal?: AbortSignal | undefined;
};

/** One tick: pauses every running made Box past both windows. A Box that fails to pause is reported and tried next tick. */
export async function pauseIdle({ client, installId, clocks, gate, machineOf, saw, signal }: PauseTick) {
	// One list call; status reads aren't activity, so the loop itself keeps no Box awake.
	for await (const box of client.boxes.list({ labels: { "pi-roam-made": installId }, signal })) {
		// A project's builder carries no make key, and a failed or retired make no record.
		const key = box.labels["pi-roam-key"];
		const machine = key ? await machineOf(key) : undefined;

		if (machine === undefined) continue;

		gate.saw(box.id, box.state);
		const idle = clocks.idle(box.id, box.state);

		if (box.state !== "running" || !idle) {
			await saw(machine, box, false);
			continue;
		}

		gate.paused(box.id);

		try {
			const paused = await client.boxes.pause(box.id, { includeMemory: true, signal });
			gate.saw(box.id, paused.state);
			await saw(machine, paused, true);
		} catch (error) {
			reportError(`cubicle: pausing idle box ${box.id}`, error);
		}
	}
}

/** Ticks `CubicleAccess.pauseIdle` every 30 s while the server runs. */
export function serveLoop(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, boxesPlugin.id("pause-loop"), (self) => {
		const access = self.get(CubicleAccess, {});
		// A tick still pausing a Box when the next is due lets that one pass.
		let ticking = false;

		const tick = async () => {
			if (ticking) {
				return;
			}

			ticking = true;
			await access
				.pauseIdle({}, BACKGROUND_CONTEXT)
				.catch((error) => reportError("cubicle: pause loop", error))
				.finally(() => {
					ticking = false;
				});
		};

		self.open(
			async () => setInterval(() => void tick(), tickMs),
			(timer) => clearInterval(timer),
		);
	});
}
