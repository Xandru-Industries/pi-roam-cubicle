// Serves `CubicleBoxHooks` for other plugins' server code (TDD D14). Their wake goes through the wake gate as an agent's
// would, and opens the agent's 5-minute window, so the loop doesn't pause the Box again at its next tick (R2.4).

import { type Ctx, type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type BoxView, CubicleBoxHooks } from "../contract.server.ts";
import type { CubicleBoxId } from "../contract.ts";
import { CubicleAccess } from "./access.ts";
import { CubicleStore } from "./store.ts";

/** Serves `CubicleBoxHooks` on `host`. */
export function serveHooks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CubicleBoxHooks, (_params, self) => {
		const access = self.get(CubicleAccess, {});
		const store = self.get(CubicleStore, {});

		const viewOf = async (box: CubicleBoxId, ctx: Ctx): Promise<BoxView> => {
			const stored = await store.boxes.get(box, ctx);

			if (!stored?.boxId) {
				throw invalid("args", `cubicle: box ${box} has no Cubicle Box`);
			}

			return { box, boxId: stored.boxId, name: stored.boxName, state: stored.boxState, size: stored.size };
		};

		return {
			boxView: async ({ box }, ctx) => {
				await access.refreshBox({ machine: box }, ctx);

				return viewOf(box, ctx);
			},
			wake: async ({ box }, ctx) => {
				await access.startBox({ machine: box }, ctx);
				await access.used({ machine: box, person: false }, ctx);

				return viewOf(box, ctx);
			},
		};
	});
}
