// The Cubicle Boxes plugin's API for other plugins' server code (TDD D14): `CubicleBoxHooks` wakes a Box as an agent's
// use would and waits until the caller's own readiness check passes, and `BoxReadiness` is where a plugin registers
// that check. Hook names avoid the five names Pi Roam reserves: then, release, granted, state and retry (R2.11).

import { method, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { CubicleBoxId } from "./contract.ts";
import { boxesPlugin } from "./plugin.ts";

/** A Box as other plugins see it: its machine, its ID and name at Cubicle, and its state there. */
export const BoxView = obj({ box: CubicleBoxId, boxId: str(), name: str(), state: str(), size: str() });

export type BoxView = Static<typeof BoxView>;

/** What a readiness check's command printed and exited with. */
export type BoxCommandResult = { exitCode: number; stdout: string; stderr: string };

/** A plugin's check that its part of a Box is ready, by `name`; `run` runs a command on the Box as `cubicle`. */
export type BoxReadinessCheck = {
	name: string;
	check(box: BoxView, run: (argv: string[]) => Promise<BoxCommandResult>): Promise<boolean>;
};

/** Readiness checks other plugins' server facets contribute; the first check of a name wins. */
export const BoxReadiness = boxesPlugin.registry<readonly BoxReadinessCheck[], ReadonlyMap<string, BoxReadinessCheck>>(
	"box-readiness",
	{ version: 1 },
);

/** Box hooks for other plugins' server code; `caller` is the calling plugin's manifest name. */
export const CubicleBoxHooks = boxesPlugin.local("hooks", {
	version: 1,
	params: { caller: str() },
	members: {
		/** Wakes the Box as an agent's use would, through the wake gate, then waits until the `ready` check passes. */
		wake: method(obj({ box: CubicleBoxId, ready: opt(str()) }), BoxView),
		/** The Box as Cubicle reports it now; never wakes it. */
		boxView: method(obj({ box: CubicleBoxId }), BoxView),
	},
});
