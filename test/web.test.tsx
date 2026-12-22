// Page test for `BoxMake` using Pi Roam's page stand-ins (`/v1/testing/page`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import type { MakeState } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { CubicleBoxInput } from "../src/contract.ts";
import { AccountSettings } from "../src/web/account-settings.tsx";
import { BoxMake } from "../src/web/box-make.tsx";
import boxesWeb from "../src/web.tsx";

const pi = ids.workspace("pi");

let page: PageStandIns;
beforeEach(async () => {
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [],
			},
			serve: [],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "cubicle.boxes", facet: boxesWeb }],
			address: `/w/${pi}`,
		},
		context,
	);
});
afterEach(() => page.close(context));

describe("BoxMake", () => {
	it("defaults to create mode and switches to attach mode", async () => {
		const states: MakeState<CubicleBoxInput>[] = [];
		page.render(
			<BoxMake
				blocked={false}
				onState={(s) => {
					states.push(s);
				}}
				workspace={pi}
			/>,
		);

		await waitFor(() => assert.equal(states.at(-1)?.kind, "ready"));
		const initial = states.at(-1);
		if (initial?.kind === "ready") {
			assert.deepEqual(initial.input, { mode: "create" });
		}

		await page.user.click(await page.screen.findByRole("button", { name: "Attach existing Box" }));
		await waitFor(() => assert.equal(states.at(-1)?.kind, "missing"));

		const refInput = document.querySelector("[data-cubicle-box-ref]") as HTMLInputElement;
		await page.user.type(refInput, "acme/dev-1");
		await waitFor(() => assert.equal(states.at(-1)?.kind, "ready"));
		const attached = states.at(-1);
		if (attached?.kind === "ready") {
			assert.deepEqual(attached.input, { mode: "attach", boxRef: "acme/dev-1" });
		}
	});
});

describe("AccountSettings", () => {
	it("keeps the active connection accessible and saves defaults separately from credentials", async () => {
		const changes: unknown[] = [];
		let disconnected = false;
		const manage = {
			configured: constant(true),
			org: constant("studio"),
			gatewayFingerprint: constant("SHA256:example"),
			configure: async (args: unknown) => {
				changes.push(args);
			},
			disconnect: async () => {
				disconnected = true;
			},
		};
		const props = { held: { can: { manage } }, readOnly: false } as unknown as Parameters<typeof AccountSettings>[0];
		page.render(<AccountSettings {...props} />);
		const disconnect = await page.screen.findByRole("button", { name: "Disconnect" });
		assert.equal(disconnect.closest("section"), page.screen.getByText("Connected").closest("section"));
		const credentials = page.screen.getByText("API key and SSH identity");
		assert.equal(credentials.closest("details")?.open, false);
		assert.equal(page.screen.getByText("SSH keys and gateway").closest("details")?.open, false);
		await page.user.click(credentials);
		await page.user.type(page.screen.getByLabelText("API key"), "draft");
		await page.user.selectOptions(
			document.querySelector("[data-cubicle-default-size]") as HTMLSelectElement,
			"small",
		);
		await page.user.click(await page.screen.findByRole("button", { name: "Save defaults" }));
		await waitFor(() => assert.deepEqual(changes, [{ defaultSize: "small", defaultBaseImage: "" }]));
		await page.user.click(page.screen.getByRole("button", { name: "Save connection" }));
		await waitFor(() => assert.deepEqual(changes[1], { apiKey: "draft", org: "studio", sshIdentityFile: "" }));
		await page.user.click(disconnect);
		await waitFor(() => assert.ok(disconnected));
	});

	it("shows a short approval code, polls while pending and keeps deletion opt-in", async () => {
		let polls = 0;
		const manage = {
			configured: constant(false),
			beginConnect: async (args: { allowDelete: boolean }) => {
				assert.equal(args.allowDelete, false);
				return { userCode: "ABCD-1234", url: "https://example.test/approve", interval: 100 };
			},
			pollConnect: async ({ userCode }: { userCode: string }) => {
				assert.equal(userCode, "ABCD-1234");
				return ++polls === 2;
			},
		};
		const props = { held: { can: { manage } }, readOnly: false } as unknown as Parameters<typeof AccountSettings>[0];
		page.render(<AccountSettings {...props} />);
		await page.user.click(await page.screen.findByRole("button", { name: "Connect Cubicle" }));
		const link = await page.screen.findByRole("link", { name: "Open Cubicle" });
		assert.equal(link.getAttribute("href"), "https://example.test/approve");
		assert.ok(page.screen.getByText("ABCD-1234"));
		await waitFor(() => assert.ok(!page.screen.queryByText("ABCD-1234")));
		assert.equal(polls, 2);
	});
});
