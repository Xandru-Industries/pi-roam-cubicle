// User-facing strings for the Cubicle Boxes plugin.

import { boxesPlugin } from "./plugin.ts";

export const messages = boxesPlugin.messages({
	en: {
		// Kinds & ticks
		accountTitle: "Cubicle account",
		boxTitle: "Cubicle Box",
		tickManage: "Manage Cubicle connection",
		tickEdit: "Manage Box",

		// Account settings
		accountConfigured: "Connected",
		accountNotConfigured: "Not configured",
		apiKeyLabel: "API key",
		apiKeyPlaceholder: "cb_live_…",
		apiKeyHint: "Organization API key with write scope (`cubicle api-keys create`). Stored in Pi Secrets.",
		apiUrlLabel: "API URL",
		apiUrlHint: "Leave default for production (https://api.cubicle.sh).",
		orgLabel: "Organization",
		orgHint: "Optional default organization slug (defaults to the API key's org).",
		sshIdentityLabel: "SSH identity file",
		sshIdentityHint: "Optional private key path on this Pi host (empty uses your system SSH setup / ssh-agent).",
		defaultSizeLabel: "Default Box size",
		defaultBaseImageLabel: "Default base image",
		gatewayTrustLabel: "SSH Gateway host key",
		gatewayTrustNone: "Not pinned yet (pinned automatically on first SSH connect).",
		saveAccount: "Save connection",
		disconnectAccount: "Disconnect",
		clearGatewayTrust: "Clear pinned gateway key",
		savedNotice: "Connection saved.",
		remoteBoxesHeading: "Boxes on Cubicle",
		loadRemoteBoxes: "Refresh remote Boxes",
		noRemoteBoxes: "No Boxes found in this organization.",

		// Box make form
		modeLabel: "Mode",
		modeCreate: "Create new Box",
		modeAttach: "Attach existing Box",
		boxNameLabel: "Box name",
		boxNameHint: "Lowercase name for the new Box on Cubicle (optional; Cubicle picks one if empty).",
		boxRefLabel: "Box ID or name",
		boxRefHint: "Existing Cubicle Box UUID, ORG/NAME, or bare NAME.",
		sizeLabel: "Size",
		baseImageLabel: "Base image",
		pauseOnIdleLabel: "Auto-pause on idle (seconds)",
		pauseOnIdleHint: "Optional inactivity timeout in seconds (minimum 60, empty disables auto-pause).",
		environmentLabel: "Cubicle environment",
		environmentHint: "Optional Cubicle environment name to attach to the Box.",
		pickExistingBox: "Pick from Cubicle",

		// Box settings
		boxIdLabel: "Box ID",
		boxNameRowLabel: "Box name",
		boxOrgLabel: "Organization",
		boxStateLabel: "Box state",
		boxSizeLabel: "Size",
		sshTargetLabel: "SSH target",
		sshTargetUnavailable: "SSH Gateway not configured for this Box",
		refreshBox: "Refresh",
		startBox: "Start",
		pauseBox: "Pause",
		snapshotBox: "Take snapshot",
		snapshotNamePlaceholder: "before-change",
		snapshotCreated: "Snapshot created.",
		deleteRemoteBox: "Delete Box on Cubicle",
		deleteRemoteConfirm: "Permanently delete this Box on Cubicle? Its disk and snapshots will be lost.",
		deleteRemoteDone: "Box deleted on Cubicle.",

		// Errors & problems
		notConfigured: "Cubicle is not configured yet. Add an API key in Global → Cubicle.",
		notAgent: "Only a session's agent with Work on this Cubicle Box may connect to it.",
		noSshGateway: "This Box has no SSH Gateway host configured.",
		noBox: "This Cubicle Box record was not found.",
		noForward: "No port forward exists for that port.",
		connectFailed: "Could not connect to the Cubicle Box over SSH.",
		apiFailed: "The Cubicle API request failed.",
		authFailed: "Cubicle rejected the API key. Check it in Global → Cubicle.",
		billingRequired: "Cubicle requires billing or compute credit before starting this Box.",
		capacityFull: "No Cubicle Node currently has capacity for this Box.",
		signInRefused:
			"SSH authentication was refused by Cubicle SSH Gateway. Make sure your SSH key is registered in Cubicle.",
		hostKeyChanged:
			"The Cubicle SSH Gateway host key changed. Clear the pinned key in Global → Cubicle if this was expected.",
		hostKeyUnknown: "The Cubicle SSH Gateway host key is not trusted yet.",
		timedOut: "Connecting to the Cubicle Box timed out.",
		noDaemon: (system: string) => `This Pi has no pi-env daemon for the Box's system (${system}).`,
	},
});
