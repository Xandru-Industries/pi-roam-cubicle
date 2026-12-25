// The Cubicle Boxes plugin's API for other plugins' server code (TDD D14): `CubicleBoxHooks` wakes a Box as an agent's
// use would, and reads it. Hook names avoid the five names Pi Roam reserves: then, release, granted, state and retry
// (R2.11).

import { method, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { CubicleBoxId } from "./contract.ts";
import { boxesPlugin } from "./plugin.ts";

/** A Box as other plugins see it: its machine, its ID and name at Cubicle, and its state there. */
export const BoxView = obj({ box: CubicleBoxId, boxId: str(), name: str(), state: str(), size: str() });

export type BoxView = Static<typeof BoxView>;

/** Box hooks for other plugins' server code; `caller` is the calling plugin's manifest name. */
export const CubicleBoxHooks = boxesPlugin.local("hooks", {
	version: 1,
	params: { caller: str() },
	members: {
		/** Wakes the Box as an agent's use would, through the wake gate, and answers it running. */
		wake: method(obj({ box: CubicleBoxId }), BoxView),
		/** The Box as Cubicle reports it now; never wakes it. */
		boxView: method(obj({ box: CubicleBoxId }), BoxView),
	},
});
