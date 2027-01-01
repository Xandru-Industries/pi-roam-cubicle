// `fits`: a value checked against a schema at a trust boundary, narrowed to the schema's type where it passes.
// Browser-safe, as `checkValue` is.

import { checkValue, lit, obj, type Schema, type Static, str } from "@earendil-works/pi-roam/v1";

/** Whether `value` passes `schema`'s check; where it does, its type is the schema's (a brand's too: `str<T>()`). */
export function fits<S extends Schema, V>(schema: S, value: V): value is V & Static<S> {
	return checkValue(schema, value) === undefined;
}

/** Any object, an error included. */
const Thrown = obj({}, { open: true });

/** Text. */
const Text = str();

/** What a thrown `cause` says: its `message`, or itself as text when it has none. */
export function messageOf(cause: unknown) {
	const said = fits(Thrown, cause) && "message" in cause && fits(Text, cause.message) ? cause.message : undefined;

	return said ?? String(cause);
}

/** The refusal of a chat's Box gone at Cubicle (deleted, deleting or failed): Try again gives the chat its next Box. */
export const BoxGone = obj(
	{
		details: obj(
			{ message: obj({ namespace: lit("cubicle.boxes"), key: lit("boxGone") }, { open: true }) },
			{ open: true },
		),
	},
	{ open: true },
);
