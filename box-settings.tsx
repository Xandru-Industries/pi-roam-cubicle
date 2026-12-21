// Settings UI for `CubicleBox`: shows Box metadata, SSH Gateway target, lifecycle controls
// (Refresh, Start, Pause, Snapshot, Delete on Cubicle), and `<MachineSettingsExtras>` (terminals).

import { Button, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowList,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { useState } from "react";
import type { CubicleBox } from "./contract.ts";
import { messages } from "./messages.ts";

export function BoxSettings({ workspace, thing, readOnly, held }: ThingSettingsProps<typeof CubicleBox>) {
	const { t } = useMessages(messages);
	const messageText = useMessageText();
	const edit = held.can.edit;
	const boxId = useWatch(edit?.boxId);
	const boxName = useWatch(edit?.boxName);
	const org = useWatch(edit?.org);
	const boxState = useWatch(edit?.boxState);
	const size = useWatch(edit?.size);
	const sshHost = useWatch(edit?.sshHost);
	const problem = useWatch(edit?.problem);
	const problemText = problem ? messageText(problem.message) : undefined;

	const refreshing = useAction(edit);
	const starting = useAction(edit);
	const pausing = useAction(edit);
	const snapshotting = useAction(edit);
	const deleting = useAction(edit);

	const [snapshotName, setSnapshotName] = useState("");
	const [snapshotNote, setSnapshotNote] = useState("");
	const [confirmDelete, setConfirmDelete] = useState(false);

	const busy = refreshing.pending || starting.pending || pausing.pending || snapshotting.pending || deleting.pending;

	return (
		<>
			{edit === undefined || boxId === undefined ? null : (
				<Stack align="stretch" data-cubicle-box-settings gap="small">
					<RowList>
						<ValueRow label={t("boxIdLabel")} value={boxId} />
						<ValueRow label={t("boxNameRowLabel")} value={boxName ?? ""} />
						{org ? <ValueRow label={t("boxOrgLabel")} value={org} /> : null}
						<ValueRow label={t("boxStateLabel")} value={boxState ?? "unknown"} />
						<ValueRow label={t("boxSizeLabel")} value={size ?? ""} />
						<ValueRow
							label={t("sshTargetLabel")}
							value={sshHost ? `ssh ${boxId}@${sshHost}` : t("sshTargetUnavailable")}
						/>
					</RowList>

					<ErrorLine
						text={
							problemText ? (problem?.details ? `${problemText} (${problem.details})` : problemText) : undefined
						}
					/>

					{readOnly || boxState === "deleted" ? null : (
						<Stack align="stretch" gap="small">
							<Stack direction="row" gap="small">
								<Button disabled={busy} onClick={() => refreshing.run((ctx) => edit.refresh({}, ctx))}>
									{t("refreshBox")}
								</Button>
								<Button
									disabled={busy || boxState === "running"}
									onClick={() => starting.run((ctx) => edit.start({}, ctx))}
								>
									{t("startBox")}
								</Button>
								<Button
									disabled={busy || boxState === "paused"}
									onClick={() => pausing.run((ctx) => edit.pause({}, ctx))}
								>
									{t("pauseBox")}
								</Button>
							</Stack>

							<Field.Root>
								<Field.Label>{t("snapshotBox")}</Field.Label>
								<Stack direction="row" gap="small">
									<Input
										autoComplete="off"
										data-cubicle-snapshot-name
										disabled={busy}
										onValueChange={setSnapshotName}
										placeholder={t("snapshotNamePlaceholder")}
										value={snapshotName}
									/>
									<Button
										disabled={busy || snapshotName.trim() === ""}
										onClick={() => {
											setSnapshotNote("");
											snapshotting.run(async (ctx) => {
												const snap = await edit.snapshot({ name: snapshotName.trim() }, ctx);
												setSnapshotName("");
												setSnapshotNote(`${t("snapshotCreated")} (${snap.name})`);
											});
										}}
									>
										{t("snapshotBox")}
									</Button>
								</Stack>
							</Field.Root>
							{snapshotNote ? <Text>{snapshotNote}</Text> : null}

							{confirmDelete ? (
								<Stack align="stretch" gap="small">
									<Text>{t("deleteRemoteConfirm")}</Text>
									<Stack direction="row" gap="small">
										<Button
											disabled={busy}
											onClick={() => {
												deleting.run(async (ctx) => {
													await edit.deleteRemote({}, ctx);
													setConfirmDelete(false);
												});
											}}
										>
											{t("deleteRemoteBox")}
										</Button>
										<Button disabled={busy} onClick={() => setConfirmDelete(false)}>
											{t("cancel")}
										</Button>
									</Stack>
								</Stack>
							) : (
								<Button disabled={busy} onClick={() => setConfirmDelete(true)}>
									{t("deleteRemoteBox")}
								</Button>
							)}

							<ErrorLine text={refreshing.error} />
							<ErrorLine text={starting.error} />
							<ErrorLine text={pausing.error} />
							<ErrorLine text={snapshotting.error} />
							<ErrorLine text={deleting.error} />
						</Stack>
					)}
				</Stack>
			)}
			<MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />
		</>
	);
}
