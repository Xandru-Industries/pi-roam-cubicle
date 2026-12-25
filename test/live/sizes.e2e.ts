// Live sizes: the plugin lists what GET /v1/box-sizes lists, and the org's plan decides which are allowed.

import assert from "node:assert/strict";
import { test } from "node:test";
import { boxOptions, raw } from "../../src/server/api.ts";
import { cubicle, liveKey } from "./live.ts";

test("given the xapids org, the plugin's sizes equal GET /v1/box-sizes, and only small and default are allowed", async () => {
	const { items: listed } = await raw<{ items: unknown[] }>(liveKey, "GET", "/v1/box-sizes");

	const { sizes } = await boxOptions(cubicle, "");

	const withoutAllowed = sizes.map(({ allowed: _, ...size }) => size);
	assert.deepEqual(withoutAllowed, listed);
	const allowed = sizes.flatMap(({ id, allowed }) => (allowed ? [id] : []));
	assert.deepEqual(allowed, ["small", "default"]);
});
