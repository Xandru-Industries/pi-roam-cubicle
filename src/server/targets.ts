// `CubicleTargets { workspace, machine }` on the server: gives a session's worker the prepared SSH target
// for a `CubicleBox` it is authorized to Work on. Never exposes the Cubicle API key.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo } from "@earendil-works/pi-roam/v1/server";
import { machineAvailable } from "@earendil-works/pi-roam/v1/server/environments";
import { CubicleBox, type CubicleBoxId } from "../contract.ts";
import { messages } from "../messages.ts";
import { CubicleTargets } from "../own.ts";
import { CubicleAccess } from "./access.ts";

/** Serves `CubicleTargets` on `host`. */
export function serveTargets(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		CubicleTargets,
		({ machine }, _principal, _admitted, self) => {
			const access = self.get(CubicleAccess, {});
			return {
				target: (ctx) => access.prepareTarget({ machine }, ctx),
			};
		},
		{ admit: admitWorking },
	);
}

const NOT_WORKING: Admission<never> = deny(
	"cubicle: not an agent working on this Cubicle Box here",
	messages.message("notAgent"),
);

const WORKING: Admission<Record<string, never>> = allow({});

function admitWorking(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: CubicleBoxId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "agent") return constant(NOT_WORKING);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => {
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		return answer?.kind === CubicleBox.name && machineAvailable(caller, answer) ? WORKING : NOT_WORKING;
	});
}
