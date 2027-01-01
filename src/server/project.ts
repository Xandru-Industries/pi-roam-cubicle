// `CubicleProject` kind on the server: a Box-per-chat project's settings, kept in the store so they survive a restart.
// Not the Environments that `projects.ts` publishes.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CubicleProject } from "../contract.ts";
import { CubicleStore } from "./store.ts";

/** Serves the `CubicleProject` kind on `host`. */
export function serveProject(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, CubicleProject, {
		implement: ({ thing, self }) => {
			const store = self.get(CubicleStore, {});
			const value = store.projects.at(thing);
			return {
				settings: () => value,
				change: (change, ctx) => store.setProject({ thing, change }, ctx),
			};
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(CubicleStore, {})).clearProject({ thing }, ctx);
		},
	});
}
