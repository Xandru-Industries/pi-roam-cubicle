// `CubicleChats` on the server (TDD D1): finds or makes the Box of a chat in a Box-per-chat project, from the project
// snapshot, and wakes it, so the chat can move there before its agent acts.

import {
	type AdmitSelf,
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { reconnectMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { CubicleBox, CubicleBoxId, CubicleProject, type CubicleProjectId } from "../contract.ts";
import { messages } from "../messages.ts";
import { CubicleChats } from "../own.ts";
import { fits } from "../shared/fits.ts";
import { CubicleAccess } from "./access.ts";
import { CubicleStore } from "./store.ts";

/** Where the project build clones the repo, so where a chat works on its Box. */
export const chatFolder = "/home/cubicle/repo";

/** Serves `CubicleChats` on `host`. */
export function serveChats(host: FacetHost<PiRoamPrincipal>): void {
	// One ensure at a time per chat, so requests of two conversations at once make one Box.
	const last = new Map<string, Promise<unknown>>();
	host.serve(
		CubicleChats,
		({ workspace, project }, _principal, _admitted, self) => {
			const store = self.get(CubicleStore, {});
			const access = self.get(CubicleAccess, {});
			const things = self.get(Things, {});
			const session = sessionOf(workspace);

			async function ensure(ctx: Ctx<PiRoamPrincipal>) {
				// Every attempt keeps its record, a failed one too, so the latest is the last before a gap.
				const recordOf = (attempt: number) => store.made.get(`chat-${session}-${attempt}`, ctx);
				let attempt = 0;

				while ((await recordOf(attempt + 1)) !== undefined) {
					attempt++;
				}

				const record = await recordOf(attempt);
				// A made record names the CubicleBox thing its make made, or "" before the thing exists.
				const machine = record?.thing ?? "";

				if (!fits(CubicleBoxId, machine)) {
					throw new Error(`cubicle: chat ${session}'s made record names no CubicleBox thing`);
				}

				if (machine !== "" && (await store.boxes.get(machine, ctx))?.boxId) {
					// The move connects first, so a paused Box wakes before it (R2.6).
					if (!(await access.isRunning({ machine }, ctx))) {
						await access.startBox({ machine }, ctx);
						await reconnectMachine(machine, ctx);
					}

					return { machine, folder: chatFolder };
				}

				// A reserved make carries on under its key, since make finds a lost answer by its label. Any other record
				// names a failed or gone Box, and Cubicle keeps a used key 7 days, so the chat moves to its next attempt.
				const key = `chat-${session}-${record?.boxId === "" && machine !== "" ? attempt : attempt + 1}`;
				const input = { mode: "snapshot", project, key } as const;
				const by = { kind: "agent", session } as const;
				try {
					const made = await makeThing(things, CubicleBox, { workspace, name: "Chat Box", input, by }, ctx);

					return { machine: made.thing, folder: chatFolder };
				} catch (error) {
					await store.setMade({ key, made: { boxId: "", org: "", project, thing: "" } }, ctx);
					throw error;
				}
			}

			return {
				ensure: (_args, ctx) => {
					const run = () => ensure(ctx);
					const next = (last.get(session) ?? Promise.resolve()).then(run, run);
					const forget = () => last.get(session) === next && last.delete(session);
					last.set(session, next);
					next.then(forget, forget);

					return next;
				},
			};
		},
		{ admit: admitChat },
	);
}

const NOT_IN_CHAT = deny("cubicle: not an agent of this chat holding its project", messages.message("notAgent"));

const IN_CHAT = allow({});

/** Lets in the chat's own agents while they hold `project` with its chat tick. */
function admitChat(
	{ workspace, project }: { workspace: WorkspaceId; project: CubicleProjectId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
) {
	const caller = callerOfPrincipal(principal);

	if (caller.kind !== "agent" || caller.session !== sessionOf(workspace)) {
		return constant(NOT_IN_CHAT);
	}

	return self.derive([givesTo(self, workspace, caller)], ([answers]) => {
		const answer = Object.hasOwn(answers, project) ? answers[project] : undefined;

		return answer?.kind === CubicleProject.name && answer.ticks.includes("chat") ? IN_CHAT : NOT_IN_CHAT;
	});
}
