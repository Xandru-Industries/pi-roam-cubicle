// `fits`: a value checked against a schema at a trust boundary, narrowed to the schema's type where it passes.
// Browser-safe, as `checkValue` is.

import { checkValue, type Schema, type Static } from "@earendil-works/pi-roam/v1";

/** Whether `value` passes `schema`'s check; where it does, its type is the schema's (a brand's too: `str<T>()`). */
export function fits<S extends Schema, V>(schema: S, value: V): value is V & Static<S> {
	return checkValue(schema, value) === undefined;
}
