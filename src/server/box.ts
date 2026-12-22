// `CubicleBox` kind on the server (`thingServer`): implements `pi.environments.machine`.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { machineGone, machineStatus, reconnectMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { CubicleBox } from "../contract.ts";
import { CubicleAccess } from "./access.ts";
import { CubicleStore } from "./store.ts";

/** Serves the `CubicleBox` kind on `host`. */
export function serveBox(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, CubicleBox, {
		policy: { restrict: {} },
		implement: ({ thing, self }) => {
			const store = self.get(CubicleStore, {});
			const access = self.get(CubicleAccess, {});
			const value = store.boxes.at(thing);
			const problem = access.boxProblems.at(thing);
			return {
				status: machineStatus(self, thing),
				boxId: () => self.derive([value], ([stored]) => stored.boxId),
				boxName: () => self.derive([value], ([stored]) => stored.boxName),
				org: () => self.derive([value], ([stored]) => stored.org),
				boxState: () => self.derive([value], ([stored]) => stored.boxState),
				size: () => self.derive([value], ([stored]) => stored.size),
				sshHost: () => self.derive([value], ([stored]) => stored.sshHost),
				problem: () => self.derive([problem], ([last]) => last.problem),
				refresh: async (_args, ctx) => {
					await access.refreshBox({ machine: thing }, ctx);
					return null;
				},
				start: async (_args, ctx) => {
					await access.startBox({ machine: thing }, ctx);
					await reconnectMachine(thing, ctx);
					return null;
				},
				pause: async ({ includeMemory }, ctx) => {
					await access.pauseBox(
						{ machine: thing, ...(includeMemory === undefined ? {} : { includeMemory }) },
						ctx,
					);
					await reconnectMachine(thing, ctx);
					return null;
				},
				snapshot: ({ name, includeMemory }, ctx) =>
					access.snapshotBox(
						{ machine: thing, name, ...(includeMemory === undefined ? {} : { includeMemory }) },
						ctx,
					),
				deleteRemote: async (_args, ctx) => {
					await access.deleteRemoteBox({ machine: thing }, ctx);
					await machineGone(thing, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			const access = await ctx.get(CubicleAccess, {});
			await access.makeBox({ machine: thing, input }, ctx);
		},
		deleted: async (thing, ctx) => {
			await machineGone(thing, ctx);
			await (await ctx.get(CubicleAccess, {})).forgetBox({ machine: thing }, ctx);
		},
	});
}
