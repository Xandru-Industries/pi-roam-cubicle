// Boxes of deleted chats (PRD D7): Global → Cubicle lists each with the date the sweep deletes it, and deletes one now.

import { type Ctx, invalid, type Reference } from "@earendil-works/pi-roam/v1";
import type { DeletedChatBox } from "../contract.ts";
import { deleteMade, storedRecords } from "./boxes.ts";
import type { CubicleClient } from "./client.ts";
import { deleteAfter } from "./loop.ts";
import type { CubicleStore, StoredMade } from "./store.ts";

type Store = Reference<typeof CubicleStore>;

/** The Boxes this Pi made whose chat was deleted, as Cubicle still holds them. */
export async function deletedChatBoxes(client: CubicleClient, store: Store, ctx: Ctx): Promise<DeletedChatBox[]> {
	// The records name the Boxes, by Cubicle Box ID; Cubicle names them for people.
	const records = new Map<string, StoredMade>();

	for (const key of await store.madeOf({}, ctx)) {
		const record = await store.made.get(key, ctx);

		if (record?.chatDeletedAt && record.boxId) {
			records.set(record.boxId, record);
		}
	}

	if (records.size === 0) {
		return [];
	}

	const listed: DeletedChatBox[] = [];
	const labels = { "pi-roam-made": await store.installId({}, ctx) };

	for await (const box of client.boxes.list({ labels, signal: ctx.abortSignal })) {
		const record = records.get(box.id);

		if (record) {
			listed.push({
				id: box.id,
				name: box.name,
				chatDeletedAt: record.chatDeletedAt,
				deleteAfter: deleteAfter(record),
			});
		}
	}

	return listed;
}

/** Deletes Box `id` now, if its chat was deleted and its label and record agree that this Pi made it. */
export async function deleteChatBox(client: CubicleClient, store: Store, id: string, ctx: Ctx) {
	const box = await client.boxes.get(id, { signal: ctx.abortSignal });
	const key = box.labels["pi-roam-key"];
	const chatDeleted = key ? (await store.made.get(key, ctx))?.chatDeletedAt : "";
	const installId = await store.installId({}, ctx);
	const made = { client, records: storedRecords(store, ctx), installId };

	if (!chatDeleted || !(await deleteMade(made, box, ctx.abortSignal))) {
		throw invalid("args", `cubicle: box ${id} isn't the Box of a chat deleted on this Pi`);
	}
}
