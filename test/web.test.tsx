// Page test for `BoxMake` using Pi Roam's page stand-ins (`/v1/testing/page`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import type { MakeState } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { BoxMake } from "../box-make.tsx";
import type { CubicleBoxInput } from "../contract.ts";
import boxesWeb from "../web.tsx";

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
