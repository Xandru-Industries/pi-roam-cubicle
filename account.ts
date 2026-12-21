// `CubicleAccount` kind on the server (`thingServer`): seeded at Global, stores API key in `pi.secrets`.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CubicleAccess, gatewayFingerprintOf } from "./access.ts";
import { CubicleAccount } from "./contract.ts";
import { CubicleStore } from "./store.ts";

/** Serves the `CubicleAccount` kind on `host`. */
export function serveAccount(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, CubicleAccount, {
		implement: ({ thing, self }) => {
			const store = self.get(CubicleStore, {});
			const access = self.get(CubicleAccess, {});
			const value = store.accounts.at(thing);
			const problem = access.accountProblems.at(thing);
			return {
				configured: () => self.derive([value], ([stored]) => stored.apiKeyToken !== ""),
				apiUrl: () => self.derive([value], ([stored]) => stored.apiUrl),
				org: () => self.derive([value], ([stored]) => stored.org),
				sshIdentityFile: () => self.derive([value], ([stored]) => stored.sshIdentityFile),
				defaultSize: () => self.derive([value], ([stored]) => stored.defaultSize),
				defaultBaseImage: () => self.derive([value], ([stored]) => stored.defaultBaseImage),
				gatewayFingerprint: () => self.derive([value], ([stored]) => gatewayFingerprintOf(stored.gatewayHostKeys)),
				problem: () => self.derive([problem], ([last]) => last.problem),
				configure: (args, ctx) => access.configureAccount({ account: thing, args }, ctx),
				disconnect: (_args, ctx) => access.disconnectAccount({ account: thing }, ctx),
				listRemoteBoxes: (_args, ctx) => access.listRemoteBoxes({ account: thing }, ctx),
				clearGatewayTrust: (_args, ctx) => access.clearGatewayTrust({ account: thing }, ctx),
			};
		},
		making: async ({ thing }, ctx) => {
			const store = await ctx.get(CubicleStore, {});
			await store.setActiveAccount({ account: thing }, ctx);
		},
		deleted: async (thing, ctx) => {
			const access = await ctx.get(CubicleAccess, {});
			await access.disconnectAccount({ account: thing }, ctx).catch(() => {});
			const store = await ctx.get(CubicleStore, {});
			await store.clearAccount({ thing }, ctx);
		},
	});
}
