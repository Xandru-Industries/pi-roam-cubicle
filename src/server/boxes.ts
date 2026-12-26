// The one way the plugin makes a Box (TDD D5): from the project snapshot, recorded under its make key.

import type { BoxInfo } from "@cubicle-hq/sdk";
import type { ProjectSettings } from "../contract.ts";
import type { CubicleClient } from "./client.ts";
import type { StoredMade } from "./store.ts";

/** Cubicle pauses a made Box after this long without activity, in case the Pi stops (TDD D9). */
const backstopSeconds = 1800;

type Labels = Record<string, string>;

/** The plugin's record of the Boxes it made, keyed by make key. */
export type MadeRecords = {
	set(key: string, made: StoredMade): Promise<void>;
};

/** What to make: from which snapshot, at which size, with which Environment and labels. */
export type MakeSpec = Pick<ProjectSettings, "snapshot" | "size" | "environment"> & { key: string; labels: Labels };

export type Make = {
	client: CubicleClient;
	records: MadeRecords;
	/** What the record names besides the Box. */
	record: Pick<StoredMade, "project" | "thing">;
	spec: MakeSpec;
	signal?: AbortSignal | undefined;
};

/** Makes the Box for `spec.key` from the snapshot, labelled with the key, and records it. */
export async function make({ client, records, record, spec, signal }: Make): Promise<BoxInfo> {
	const { key, snapshot, size, environment } = spec;
	const labels = { ...spec.labels, "pi-roam-key": key };
	const params = { snapshotId: snapshot, size, labels, pauseOnIdleSeconds: backstopSeconds };
	const box = await (await client.boxes.create(params, { signal })).info({ signal });
	await records.set(key, { ...record, boxId: box.id, org: box.org.name });

	// A Box from a snapshot starts with no Environment (R1.20).
	return environment === "" ? box : await client.boxes.update(box.id, { environment }, { signal });
}
