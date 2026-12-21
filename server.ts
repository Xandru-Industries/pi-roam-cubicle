// Server facet of `cubicle.boxes`:
// serves the store, coordinator, CubicleAccount & CubicleBox kinds, worker targets,
// `MachineHosts` connector (SSH Gateway + pi-env), and `ForwardCarriers` (Cubicle Previews).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { MachineHosts } from "@earendil-works/pi-roam/v1/server/environments";
import { type AccessHooks, CubicleAccess, serveAccess } from "./access.ts";
import { serveAccount } from "./account.ts";
import { serveBox } from "./box.ts";
import { cubicleConnector } from "./connector.ts";
import { serveCubicleForwards } from "./forwards.ts";
import { boxesPlugin } from "./plugin.ts";
import { serveStore } from "./store.ts";
import { serveTargets } from "./targets.ts";

/** Builds the server facet (accepts injectable hooks for tests). */
export function cubicleServer(hooks?: AccessHooks) {
	return defineFacet((host) => {
		serveStore(host);
		serveAccess(host, hooks);
		serveAccount(host);
		serveBox(host);
		serveTargets(host);
		contribute(host, boxesPlugin.id("connector"), (self) => {
			self.contribute(MachineHosts, cubicleConnector(self.get(CubicleAccess, {})));
		});
		contribute(host, boxesPlugin.id("forwards"), (self) => {
			serveCubicleForwards(self);
		});
	});
}

export default cubicleServer();
