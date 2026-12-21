// Public contract of the Cubicle Boxes plugin (`cubicle.boxes`):
// - `CubicleAccount`: seeded at Global, stores the Cubicle API key in `pi.secrets` and SSH settings.
// - `CubicleBox`: implements `pi.environments.machine`, connects over Cubicle's SSH Gateway via `pi-env`.
// Data only: every facet imports it.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Problem,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { boxesPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Supported Cubicle Box sizes. */
export const SIZES = ["small", "default", "large", "xlarge"] as const;
export const BoxSize = oneOf(...SIZES);
export type BoxSize = Static<typeof BoxSize>;

/** Supported Cubicle base images (empty string means Cubicle's default). */
export const IMAGES = ["", "debian-desktop", "debian-cloud", "omarchy-desktop", "ubuntu-ci"] as const;
export const BaseImage = oneOf(...IMAGES);
export type BaseImage = Static<typeof BaseImage>;

/** A remote Cubicle Box returned by listing the organization's Boxes. */
export const ListedRemoteBox = obj({
	id: str(),
	name: str(),
	org: str(),
	state: str(),
	size: str(),
	sshHost: union([str(), nul()]),
});
export type ListedRemoteBox = Static<typeof ListedRemoteBox>;

/** Result of configuring the Cubicle account. */
export const ConfigureResult = obj({
	org: str(),
	apiUrl: str(),
});
export type ConfigureResult = Static<typeof ConfigureResult>;

/** Input to `CubicleAccount.configure`. */
export const ConfigureAccountArgs = obj({
	apiKey: opt(str({ max: 512 })),
	apiUrl: opt(str({ min: 1, max: 512 })),
	org: opt(str({ max: 128 })),
	sshIdentityFile: opt(str({ max: 4096 })),
	defaultSize: opt(BoxSize),
	defaultBaseImage: opt(BaseImage),
});
export type ConfigureAccountArgs = Static<typeof ConfigureAccountArgs>;

/**
 * The Pi's Cubicle account configuration: one seeded at Global, holding the encrypted API key token
 * (in `pi.secrets`), optional custom API URL / org, SSH identity file path, and defaults for new Boxes.
 */
export const CubicleAccount = boxesPlugin.thing("account", {
	version: 1,
	seed: { name: "Cubicle", input: {} },
	input: obj({}),
	state: {
		configured: bool(),
		apiUrl: str(),
		org: str(),
		sshIdentityFile: str(),
		defaultSize: BoxSize,
		defaultBaseImage: BaseImage,
		gatewayFingerprint: str(),
		problem: union([Problem, nul()]),
	},
	methods: {
		/** Saves credentials/settings; validates `apiKey` via `cubicle.me()` when provided. */
		configure: method(ConfigureAccountArgs, ConfigureResult),
		/** Removes the stored API key from Pi Secrets. */
		disconnect: method(obj({}), nul()),
		/** Lists Boxes currently in the configured Cubicle organization. */
		listRemoteBoxes: method(obj({}), arr(ListedRemoteBox)),
		/** Clears the pinned SSH Gateway host keys so the next connection re-scans them. */
		clearGatewayTrust: method(obj({}), nul()),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			atLeast: admin,
			gives: [
				"configured",
				"apiUrl",
				"org",
				"sshIdentityFile",
				"defaultSize",
				"defaultBaseImage",
				"gatewayFingerprint",
				"problem",
				"configure",
				"disconnect",
				"listRemoteBoxes",
				"clearGatewayTrust",
			],
		},
	},
});

export type CubicleAccountId = IdOf<typeof CubicleAccount>;
export const CubicleAccountId = str<CubicleAccountId>();

/** What creating or attaching a `CubicleBox` thing takes. */
export const CubicleBoxInput = union([
	obj({
		mode: lit("create"),
		boxName: opt(str({ max: 128 })),
		size: opt(BoxSize),
		baseImage: opt(BaseImage),
		pauseOnIdleSeconds: opt(int({ min: 60 })),
		environment: opt(str({ max: 128 })),
	}),
	obj({
		mode: lit("attach"),
		boxRef: str({ min: 1, max: 256 }),
	}),
]);
export type CubicleBoxInput = Static<typeof CubicleBoxInput>;

/** Snapshot summary returned by `CubicleBox.snapshot`. */
export const SnapshotResult = obj({
	id: str(),
	name: str(),
	state: str(),
});
export type SnapshotResult = Static<typeof SnapshotResult>;

/**
 * A Cubicle Box registered as a Pi Roam Machine (`implements: Machine`).
 * Connects over Cubicle's SSH Gateway (`ssh <boxId>@<sshHost>`) using `pi-env`.
 */
export const CubicleBox = boxesPlugin.thing("box", {
	implements: Machine,
	version: 1,
	make: { atLeast: editor },
	input: CubicleBoxInput,
	state: {
		boxId: str(),
		boxName: str(),
		org: str(),
		boxState: str(),
		size: str(),
		sshHost: str(),
		problem: union([Problem, nul()]),
	},
	methods: {
		/** Fetches the latest Box metadata from Cubicle. */
		refresh: method(obj({}), nul()),
		/** Starts the Box and waits until it is running. */
		start: method(obj({}), nul()),
		/** Pauses the Box (saving memory by default). */
		pause: method(obj({ includeMemory: opt(bool()) }), nul()),
		/** Takes a snapshot of the Box. */
		snapshot: method(obj({ name: str({ min: 1, max: 128 }), includeMemory: opt(bool()) }), SnapshotResult),
		/** Permanently deletes the remote Box on Cubicle. */
		deleteRemote: method(obj({}), nul()),
	},
	ticks: {
		edit: {
			label: messages.message("tickEdit"),
			atLeast: editor,
			gives: [
				"boxId",
				"boxName",
				"org",
				"boxState",
				"size",
				"sshHost",
				"problem",
				"refresh",
				"start",
				"pause",
				"snapshot",
				"deleteRemote",
			],
		},
	},
});

export type CubicleBoxId = IdOf<typeof CubicleBox>;
export const CubicleBoxId = str<CubicleBoxId>();
