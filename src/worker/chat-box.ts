// The Box-per-chat project's part in each chat below it (TDD D1, D20): before every model request it has the server
// ensure the chat's Box, then moves the conversation there, so the request's tool calls run on the Box.

import { contribute, type FacetHost, type PiRoamPrincipal, reportError, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import { againWhen, SessionHarness, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { CubicleProject } from "../contract.ts";
import { CubicleChats } from "../own.ts";
import { boxesPlugin } from "../plugin.ts";

/** Gives `CubicleProject`'s part on `host`'s worker: only while the nearest project gives each chat its own Box. */
export function chatBoxPart(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, boxesPlugin.id("chat-box"), (self) => {
		const harness = self.registry(SessionHarness);
		thingHarness(self, CubicleProject, (held, objects) => {
			const nearest = held.at(-1);
			const chat = nearest?.granted.has("chat") === true ? withTicks(nearest.ref, "chat") : undefined;

			if (nearest === undefined || chat === undefined) {
				return {};
			}

			const again = againWhen([chat.settings], (settings) => settings.perChat);

			if (!chat.settings.value.perChat) {
				return { again };
			}

			const workspace = objects.here.info.value.workspace;
			const beforeRequest = hook(GenerationTask, {
				// Never throws: Pi Roam skips a hook that throws and runs the request where the chat is (R1.8).
				beforeRequest: async (_request, api, context) => {
					const conversation = conversationKey(api.conversationId);
					await chord(async (ctx) => {
						const chats = await ctx.get(CubicleChats, { workspace, project: nearest.thing });
						const { machine, folder } = await chats.ensure({}, ctx);
						const now = await harness.value?.location(conversation, context);
						if (now?.machine !== machine || now.folder !== folder) {
							await objects.agent.moveLocation?.({ conversation, location: { machine, folder } }, ctx);
						}
					}, context).catch((error) => reportError("cubicle: the chat's Box", error, context));
					return undefined;
				},
			});
			return { hooks: [beforeRequest], again };
		});
	});
}
