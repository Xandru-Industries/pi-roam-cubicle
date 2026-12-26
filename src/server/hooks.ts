// Serves `CubicleBoxHooks` for other plugins' server code (TDD D14). Their wake goes through the wake gate as an agent's
// would, and opens the agent's 5-minute window, so the loop doesn't pause the Box again at its next tick (R2.4). Their
// readiness check runs through the BoxRunner, so it works on either transport (TDD D4). Their leases sit beside the
// chats' tool call leases in CubicleAccess's clocks, named by the caller so the Box page shows who holds a Box awake.

import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { type Ctx, type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import {
	BoxCleanupPaths,
	BoxEgressHosts,
	BoxEvents,
	BoxReadiness,
	type BoxReadinessCheck,
	BoxSecrets,
	BoxServices,
	BoxSetupSteps,
	type BoxView,
	CubicleBoxHooks,
} from "../contract.server.ts";
import type { CubicleBoxId } from "../contract.ts";
import { CubicleAccess } from "./access.ts";
import { cubicleApi } from "./api.ts";
import { boxView } from "./boxes.ts";
import { CubicleStore } from "./store.ts";

/** How long a wake waits for its readiness check to pass. */
const readyMs = 60_000;

/** How long a wake waits between tries of its readiness check. */
const retryMs = 500;

/** Each readiness command's limit on the Box. */
const commandSeconds = 30;

/** Serves `CubicleBoxHooks` and the registries other plugins contribute to on `host`. */
export function serveHooks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BoxServices, { compose: (table) => table.map(({ plugin, value }) => ({ plugin, services: value })) });
	host.serve(BoxSetupSteps, { compose: (table) => table.map(({ plugin, value }) => ({ plugin, steps: value })) });
	host.serve(BoxCleanupPaths, { compose: (table) => table.map(({ plugin, value }) => ({ plugin, paths: value })) });
	host.serve(BoxEgressHosts, { compose: (table) => table.map(({ plugin, value }) => ({ plugin, hosts: value })) });
	host.serve(BoxEvents, { compose: (table) => table.flatMap(({ value }) => value) });
	// Reversed, so the first secret for a service is the one the map keeps.
	host.serve(BoxSecrets, {
		compose: (table) =>
			new Map(table.flatMap(({ value }) => value.map((each) => [each.service, each] as const)).reverse()),
	});
	host.serve(BoxReadiness, {
		compose(table) {
			const checks = new Map<string, BoxReadinessCheck>();

			for (const { value } of table) {
				for (const each of value) {
					if (!checks.has(each.name)) {
						checks.set(each.name, each);
					}
				}
			}

			return checks;
		},
	});
	host.serve(CubicleBoxHooks, ({ caller }, self) => {
		const access = self.get(CubicleAccess, {});
		const store = self.get(CubicleStore, {});
		const readiness = self.registry(BoxReadiness);
		const api = cubicleApi(self);

		const viewOf = async (box: CubicleBoxId, ctx: Ctx): Promise<BoxView> => {
			const stored = await store.boxes.get(box, ctx);

			if (!stored?.boxId) {
				throw invalid("args", `cubicle: box ${box} has no Cubicle Box`);
			}

			return boxView(box, stored);
		};

		return {
			keepAwake: async ({ box, seconds }, ctx) => {
				const lease = randomUUID();
				await access.hold({ machine: box, lease, held: true, seconds, holder: caller }, ctx);

				return { lease };
			},
			renewLease: async ({ lease }, ctx) => {
				if (!(await access.renewLease({ lease }, ctx))) {
					throw invalid("args", `cubicle: lease ${lease} has ended; take a new one with keepAwake`);
				}

				return null;
			},
			releaseLease: async ({ lease }, ctx) => access.releaseLease({ lease }, ctx),
			boxView: async ({ box }, ctx) => {
				await access.refreshBox({ machine: box }, ctx);

				return viewOf(box, ctx);
			},
			wake: async ({ box, ready }, ctx) => {
				const check = ready === undefined ? undefined : readiness.value.get(ready);

				if (ready !== undefined && !check) {
					throw invalid("args", `cubicle: no plugin registered the readiness check ${ready}`);
				}

				await access.startBox({ machine: box }, ctx);
				await access.used({ machine: box, person: false }, ctx);

				const view = await viewOf(box, ctx);

				if (!check) {
					return view;
				}

				await api.withRunner(ctx, async (runner) => {
					const run = (argv: string[]) => runner.run(view.boxId, { argv, timeoutSeconds: commandSeconds });
					const deadline = Date.now() + readyMs;

					while (!(await check.check(view, run))) {
						if (Date.now() > deadline) {
							throw invalid("args", `cubicle: box ${box} wasn't ready by ${ready} within ${readyMs / 1000} s`);
						}

						await sleep(retryMs, undefined, { signal: ctx.abortSignal });
					}
				});

				return view;
			},
		};
	});
}
