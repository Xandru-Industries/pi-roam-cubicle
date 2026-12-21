// Durable Chord document store for Cubicle account settings and registered Cubicle Boxes.
// Never stores the Cubicle API key itself—only its opaque `pi.secrets` token.

import {
	arr,
	type FacetHost,
	int,
	keyed,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { BaseImage, BoxSize, CubicleAccountId, CubicleBoxId } from "./contract.ts";
import { boxesPlugin } from "./plugin.ts";

/** Default production Cubicle API URL. */
export const DEFAULT_API_URL = "https://api.cubicle.sh";

/** Persisted Cubicle account record (secret bytes live in `pi.secrets`, referenced by `apiKeyToken`). */
export const StoredAccount = obj({
	apiKeyToken: str(),
	apiUrl: str(),
	org: str(),
	sshIdentityFile: str(),
	defaultSize: BoxSize,
	defaultBaseImage: BaseImage,
	gatewayHostKeys: arr(str()),
	gatewayHost: str(),
	revision: int(),
});
export type StoredAccount = Static<typeof StoredAccount>;

/** Persisted Cubicle Box record, keyed by its Pi Roam thing id. */
export const StoredBox = obj({
	boxId: str(),
	boxName: str(),
	org: str(),
	boxState: str(),
	size: str(),
	sshHost: str(),
	revision: int(),
});
export type StoredBox = Static<typeof StoredBox>;

/** Default account document before configuration. */
export function emptyAccount(): StoredAccount {
	return {
		apiKeyToken: "",
		apiUrl: DEFAULT_API_URL,
		org: "",
		sshIdentityFile: "",
		defaultSize: "default",
		defaultBaseImage: "",
		gatewayHostKeys: [],
		gatewayHost: "",
		revision: 0,
	};
}

/** Default Box document before it is populated. */
export function emptyBox(): StoredBox {
	return {
		boxId: "",
		boxName: "",
		org: "",
		boxState: "unknown",
		size: "default",
		sshHost: "",
		revision: 0,
	};
}

const Accounts = boxesPlugin.document("accounts", {
	schema: StoredAccount,
	version: 1,
	keyed: true,
	persist: true,
	initial: emptyAccount,
	checkpointWhen: () => true,
});

const Boxes = boxesPlugin.document("boxes", {
	schema: StoredBox,
	version: 1,
	keyed: true,
	persist: true,
	initial: emptyBox,
	checkpointWhen: () => true,
});

const Meta = boxesPlugin.document("meta", {
	schema: obj({ activeAccount: str() }),
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ activeAccount: "" }),
	checkpointWhen: () => true,
});

/** Local store contract served on the Pi Roam server. */
export const CubicleStore = boxesPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		meta: keyed(obj({ activeAccount: str() })),
		accounts: keyed(StoredAccount),
		boxes: keyed(StoredBox),
		setActiveAccount: method(obj({ account: str() }), nul()),
		setAccount: method(obj({ thing: CubicleAccountId, account: StoredAccount }), nul()),
		clearAccount: method(obj({ thing: CubicleAccountId }), nul()),
		setBox: method(obj({ thing: CubicleBoxId, box: StoredBox }), nul()),
		clearBox: method(obj({ thing: CubicleBoxId }), nul()),
	},
});

/** Serves `CubicleStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CubicleStore, (_params, self) => {
		const meta = self.document(Meta);
		const accounts = self.document(Accounts);
		const boxes = self.document(Boxes);
		return {
			meta,
			accounts,
			boxes,
			setActiveAccount: async ({ account }, ctx) => {
				await meta.change(
					"default",
					(draft) => {
						draft.activeAccount = account;
					},
					ctx,
				);
				return null;
			},
			setAccount: async ({ thing, account }, ctx) => {
				await accounts.change(
					thing,
					(draft) => {
						draft.apiKeyToken = account.apiKeyToken;
						draft.apiUrl = account.apiUrl;
						draft.org = account.org;
						draft.sshIdentityFile = account.sshIdentityFile;
						draft.defaultSize = account.defaultSize;
						draft.defaultBaseImage = account.defaultBaseImage;
						draft.gatewayHostKeys = [...account.gatewayHostKeys];
						draft.gatewayHost = account.gatewayHost;
						draft.revision = account.revision;
					},
					ctx,
				);
				return null;
			},
			clearAccount: async ({ thing }, ctx) => {
				await accounts.retire(thing, ctx);
				return null;
			},
			setBox: async ({ thing, box }, ctx) => {
				await boxes.change(
					thing,
					(draft) => {
						draft.boxId = box.boxId;
						draft.boxName = box.boxName;
						draft.org = box.org;
						draft.boxState = box.boxState;
						draft.size = box.size;
						draft.sshHost = box.sshHost;
						draft.revision = box.revision;
					},
					ctx,
				);
				return null;
			},
			clearBox: async ({ thing }, ctx) => {
				await boxes.retire(thing, ctx);
				return null;
			},
		};
	});
}
