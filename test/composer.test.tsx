import assert from "node:assert/strict";
import { it } from "node:test";
import { IconButton } from "@earendil-works/elanor-react";
import { allow, constant, BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { AgentKind, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	pageStandIns,
	type StandIn,
	type StandInValue,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { Components, ComputerIcon, componentOf } from "@earendil-works/pi-roam/v1/web";
import { SessionLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { ComposerFooterView } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { CubicleBox } from "../src/contract.ts";
import { type ChatStep, CubicleChatBox } from "../src/own.ts";
import boxesWeb from "../src/web.tsx";

function unexpected(): never {
	throw new Error("Unexpected call");
}

const noStep: ChatStep = { step: "none", project: "", reason: "" };

/** Serves the chat's `CubicleChatBox` with the step `step` holds. */
function chatBoxAt({ step }: { step: StandInValue<ChatStep> }): StandIn {
	return {
		serve: (host) =>
			host.serve(CubicleChatBox, (_params, _principal, _admitted, self) => ({ step: step.watch(self) }), {
				admit: () => constant(allow({})),
			}),
	};
}
it("shows the remote Cubicle name and keeps the location picker when the chat moves", async () => {
	const session = ids.session("chat");
	const machine = ids.thing("box", CubicleBox);
	const folder = ids.folder("/home/cubicle");
	const location = standInValue({ machine, folder });
	let clicks = 0;
	const picker = defineFacet((_host, self) =>
		self.contribute(Components, [
			componentOf(SessionLocation, () => (
				<IconButton aria-label="Location" data-sessions-location="" onClick={() => clicks++}>
					<ComputerIcon />
				</IconButton>
			)),
		]),
	);
	const page = await pageStandIns(
		{
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: session,
						kind: ids.kind("pi.sessions.session"),
						name: "Chat",
						things: [
							{ thing: ids.thing("agent"), kind: AgentKind.name, name: "Agent", ticks: ["read"] },
							{ thing: machine, kind: CubicleBox.name, name: "Local alias", ticks: ["edit", "read"] },
						],
					},
				],
			},
			serve: [
				standIn(AgentKind, ({ self }) => ({
					main: constant(ROOT_MAIN),
					location: location.watch(self),
					settings: constant({ rows: [], moreAfter: false }),
					conversations: constant({ rows: [], moreAfter: false }),
					subagents: constant({ rows: [], moreAfter: false }),
					archivedSubagents: constant({ rows: [], moreAfter: false }),
					model: constant(null),
					setModel: unexpected,
					moveLocation: unexpected,
					setCompaction: unexpected,
					setMain: unexpected,
					addAgent: unexpected,
					setTools: unexpected,
					archiveAgent: unexpected,
				})),
				standIn(CubicleBox, () => ({
					status: constant("ready" as const),
					boxName: () => constant("roam-demo"),
					boxId: () => constant(""),
					org: () => constant(""),
					environment: () => constant(""),
					boxState: () => constant(""),
					size: () => constant(""),
					sshHost: () => constant(""),
					problem: () => constant(null),
					desktopInfo: unexpected,
					beginDesktop: unexpected,
					listeningPorts: unexpected,
					setEnvironment: unexpected,
					refresh: unexpected,
					start: unexpected,
					pause: unexpected,
					snapshot: unexpected,
					resize: unexpected,
					deleteRemote: unexpected,
				})),
				chatBoxAt({ step: standInValue(noStep) }),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [
				{ name: "cubicle.boxes", facet: boxesWeb },
				{ name: "test.picker", facet: picker },
			],
			address: "/w/pi",
		},
		context,
	);
	try {
		page.render(
			<ComposerFooterView
				BuiltIn={({ pickers, location, figures }) => (
					<>
						{pickers}
						{location}
						{figures}
					</>
				)}
				pickers="Model"
				figures="Cost"
				location={<SessionLocation session={session} look="icon" />}
			/>,
		);
		assert.ok(await page.screen.findByText("roam-demo"));
		const badge = document.querySelector("[data-cubicle-location]");
		assert.ok(badge);
		assert.ok(badge.querySelector("[data-cubicle-logo]"));
		assert.equal(badge.textContent, "roam-demo");
		await page.user.click(page.screen.getByRole("button", { name: "Location" }));
		assert.equal(clicks, 1);
		location.set({ machine: ids.thing("other", CubicleBox), folder });
		await waitFor(() => assert.ok(!document.querySelector("[data-cubicle-location]")));
		assert.ok(page.screen.getByRole("button", { name: "Location" }));
	} finally {
		await page.close(context);
	}
});

it("given a chat whose Box is being made, the composer shows each step, then the failure with its reason", async () => {
	const session = ids.session("chat");
	// SAFETY: a stand-in for This device's machine id; no Box has it.
	const thisDevice = { machine: ids.thing("this-device") as MachineId, folder: ids.folder("/home/me/project") };
	const project = ids.thing("project");
	const chatStep = standInValue<ChatStep>({ ...noStep, step: "making", project });
	const page = await pageStandIns(
		{
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: session,
						kind: ids.kind("pi.sessions.session"),
						name: "Chat",
						things: [{ thing: ids.thing("agent"), kind: AgentKind.name, name: "Agent", ticks: ["read"] }],
					},
				],
			},
			serve: [
				standIn(AgentKind, () => ({
					main: constant(ROOT_MAIN),
					location: constant(thisDevice),
					settings: constant({ rows: [], moreAfter: false }),
					conversations: constant({ rows: [], moreAfter: false }),
					subagents: constant({ rows: [], moreAfter: false }),
					archivedSubagents: constant({ rows: [], moreAfter: false }),
					model: constant(null),
					setModel: unexpected,
					moveLocation: unexpected,
					setCompaction: unexpected,
					setMain: unexpected,
					addAgent: unexpected,
					setTools: unexpected,
					archiveAgent: unexpected,
				})),
				chatBoxAt({ step: chatStep }),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "cubicle.boxes", facet: boxesWeb }],
			address: "/w/pi",
		},
		context,
	);
	try {
		page.render(
			<ComposerFooterView
				BuiltIn={({ location }) => <>{location}</>}
				pickers="Model"
				figures="Cost"
				location={<SessionLocation session={session} look="icon" />}
			/>,
		);
		const badge = () => document.querySelector("[data-cubicle-step]");
		await waitFor(() => assert.equal(badge()?.textContent, "Making this chat's Box…"));

		chatStep.set({ ...noStep, step: "moving", project });
		await waitFor(() => assert.equal(badge()?.textContent, "Moving to the Box…"));

		const makeFailure = "environment not found";
		chatStep.set({ ...noStep, step: "failed", project, reason: makeFailure });
		await waitFor(() => assert.equal(badge()?.textContent, "The chat's Box failed"));
		assert.equal(badge()?.querySelector("bdi")?.title, makeFailure);
	} finally {
		await page.close(context);
	}
});
