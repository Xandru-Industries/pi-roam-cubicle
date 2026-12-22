// Settings UI for `CubicleBox`: shows Box metadata, SSH Gateway target, lifecycle controls
// (Refresh, Start, Pause, Snapshot, Delete on Cubicle), and `<MachineSettingsExtras>` (terminals).

import { Button, Chip, CopyButton, Field, InlineCode, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	ArchiveIcon,
	BoltIcon,
	CheckIcon,
	CloseIcon,
	CloudIcon,
	DeleteIcon,
	ErrorLine,
	MemoryIcon,
	RefreshIcon,
	RowList,
	StopCircleIcon,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useWatch,
	ValueRow,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { useState } from "react";
import type { CubicleBox } from "../contract.ts";
import { messages } from "../messages.ts";
import styles from "./cubicle.module.css";
import { CubicleLogo } from "./cubicle-logo.tsx";

function stateBadge(state: string): {
	readonly semantic: "positive" | "warning" | "negative" | "neutral";
	readonly icon: React.JSX.Element;
} {
	if (state === "running") return { semantic: "positive", icon: <BoltIcon /> };
	if (state === "paused" || state === "pausing" || state === "starting") {
		return { semantic: "warning", icon: <StopCircleIcon /> };
	}
	if (state === "deleted" || state === "failed") return { semantic: "negative", icon: <DeleteIcon /> };
	return { semantic: "neutral", icon: <CloudIcon /> };
}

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
	const resolvedState = boxState ?? "unknown";
	const badge = stateBadge(resolvedState);
	const sshCommand = sshHost && boxId ? `ssh ${boxId}@${sshHost}` : undefined;

	return (
		<>
			{edit === undefined || boxId === undefined ? null : (
				<Stack align="stretch" className={styles.surface} data-cubicle-box-settings gap="medium">
					<div className={styles.banner}>
						<div className={styles.bannerIdentity}>
							<div className={styles.bannerMark}>
								<CubicleLogo />
							</div>
							<div className={styles.bannerText}>
								<span className={styles.bannerTitle}>{boxName || boxId}</span>
								<span className={styles.bannerSubtitle}>{org ? `${org} · Cubicle Box` : t("boxTitle")}</span>
							</div>
						</div>
						<div className={styles.bannerMeta}>
							<Chip.Root density="compact" semantic={badge.semantic} variant="soft">
								<Chip.Icon>{badge.icon}</Chip.Icon>
								<Chip.Label>{resolvedState}</Chip.Label>
							</Chip.Root>
							{size ? (
								<Chip.Root density="compact" variant="outline">
									<Chip.Icon>
										<MemoryIcon />
									</Chip.Icon>
									<Chip.Label>{size}</Chip.Label>
								</Chip.Root>
							) : null}
						</div>
					</div>

					<RowList>
						<ValueRow
							label={t("boxIdLabel")}
							value={
								<span className={styles.codeRow}>
									<InlineCode className={styles.codeValue}>{boxId}</InlineCode>
									<CopyButton value={boxId} />
								</span>
							}
						/>
						<ValueRow label={t("boxNameRowLabel")} value={boxName ?? ""} />
						{org ? <ValueRow label={t("boxOrgLabel")} value={org} /> : null}
						<ValueRow label={t("boxStateLabel")} value={resolvedState} />
						<ValueRow label={t("boxSizeLabel")} value={size ?? ""} />
						<ValueRow
							label={t("sshTargetLabel")}
							value={
								sshCommand ? (
									<span className={styles.codeRow}>
										<InlineCode className={styles.codeValue}>{sshCommand}</InlineCode>
										<CopyButton value={sshCommand} />
									</span>
								) : (
									t("sshTargetUnavailable")
								)
							}
						/>
					</RowList>

					<ErrorLine
						text={
							problemText ? (problem?.details ? `${problemText} (${problem.details})` : problemText) : undefined
						}
					/>

					{readOnly || boxState === "deleted" ? null : (
						<Stack align="stretch" gap="small">
							<div className={styles.actionsRow}>
								<Button
									disabled={busy}
									hierarchy="secondary"
									iconStart={<RefreshIcon />}
									onClick={() => refreshing.run((ctx) => edit.refresh({}, ctx))}
									pending={refreshing.pending}
								>
									{t("refreshBox")}
								</Button>
								<Button
									disabled={busy || boxState === "running"}
									hierarchy="primary"
									iconStart={<BoltIcon />}
									onClick={() => starting.run((ctx) => edit.start({}, ctx))}
									pending={starting.pending}
									semantic="positive"
								>
									{t("startBox")}
								</Button>
								<Button
									disabled={busy || boxState === "paused"}
									hierarchy="secondary"
									iconStart={<StopCircleIcon />}
									onClick={() => pausing.run((ctx) => edit.pause({}, ctx))}
									pending={pausing.pending}
								>
									{t("pauseBox")}
								</Button>
							</div>

							<Field.Root>
								<Field.Label>
									<span className={styles.labelWithIcon}>
										<span aria-hidden="true" className={styles.labelIcon}>
											<ArchiveIcon />
										</span>
										{t("snapshotBox")}
									</span>
								</Field.Label>
								<div className={styles.snapshotRow}>
									<Input
										autoComplete="off"
										className={styles.snapshotInput}
										data-cubicle-snapshot-name
										disabled={busy}
										onValueChange={setSnapshotName}
										placeholder={t("snapshotNamePlaceholder")}
										value={snapshotName}
									/>
									<Button
										disabled={busy || snapshotName.trim() === ""}
										hierarchy="secondary"
										iconStart={<ArchiveIcon />}
										onClick={() => {
											setSnapshotNote("");
											snapshotting.run(async (ctx) => {
												const snap = await edit.snapshot({ name: snapshotName.trim() }, ctx);
												setSnapshotName("");
												setSnapshotNote(`${t("snapshotCreated")} (${snap.name})`);
											});
										}}
										pending={snapshotting.pending}
									>
										{t("snapshotBox")}
									</Button>
								</div>
							</Field.Root>
							{snapshotNote ? (
								<div className={styles.statusNotice}>
									<CheckIcon />
									<Text>{snapshotNote}</Text>
								</div>
							) : null}

							{confirmDelete ? (
								<div className={styles.dangerCard}>
									<div className={styles.dangerHeader}>
										<WarningIcon />
										<Text>{t("deleteRemoteConfirm")}</Text>
									</div>
									<div className={styles.actionsRow}>
										<Button
											disabled={busy}
											hierarchy="primary"
											iconStart={<DeleteIcon />}
											onClick={() => {
												deleting.run(async (ctx) => {
													await edit.deleteRemote({}, ctx);
													setConfirmDelete(false);
												});
											}}
											pending={deleting.pending}
											semantic="negative"
										>
											{t("deleteRemoteBox")}
										</Button>
										<Button
											disabled={busy}
											hierarchy="secondary"
											iconStart={<CloseIcon />}
											onClick={() => setConfirmDelete(false)}
										>
											{t("cancel")}
										</Button>
									</div>
								</div>
							) : (
								<div className={styles.actionsRow}>
									<Button
										disabled={busy}
										hierarchy="secondary"
										iconStart={<DeleteIcon />}
										onClick={() => setConfirmDelete(true)}
										semantic="negative"
									>
										{t("deleteRemoteBox")}
									</Button>
								</div>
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
