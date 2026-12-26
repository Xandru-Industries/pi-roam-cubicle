// Settings part for `CubicleProject`: how a Box-per-chat project makes its chats' Boxes, and its snapshot's status.
// Not the Environments page in `projects.tsx`. Each row saves on its own; a text field saves when left or on Enter.

import { Input } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ErrorLine,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import {
	type BaseImage,
	type BoxSize,
	type CubicleProject,
	IMAGES,
	type ProjectChange,
	SIZES,
	type SnapshotQuota,
} from "../contract.ts";
import { messages } from "../messages.ts";
import { imageNames, specs } from "./box-components.tsx";
import styles from "./cubicle.module.css";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const PROJECT_READ = ["settings"] as const;

const sizeOptions = SIZES.map((size) => ({ value: size, label: specs[size].name }));
const imageOptions = IMAGES.flatMap((image) => (image ? [{ value: image, label: imageNames[image] }] : []));

/** The project's rows: controls for Edit, unless shown read only; values for a reader. */
export function ProjectSettingsPart({
	held,
	readOnly,
}: ThingSettingsProps<typeof CubicleProject, typeof PROJECT_READ>) {
	const { t } = useMessages(messages);
	const { settings } = held.data;
	const { phase, log } = settings.build;
	const building = !["idle", "ready", "setupFailed", "failed"].includes(phase);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const save = edit && ((change: ProjectChange) => void action.overlap((ctx) => edit.change(change, ctx)));
	// Whether the last Check branch found the commit the last build cloned.
	const [unmoved, setUnmoved] = useState(false);
	const reader = held.can.read;
	const quota = useAction();
	const readQuota = quota.overlap;
	const [slots, setSlots] = useState<SnapshotQuota>();
	// Read on open and again when a build ends, which takes a slot and frees one.
	useEffect(() => {
		if (!reader || building) {
			return;
		}

		void readQuota((ctx) => reader.snapshotQuota({}, ctx)).then(
			(read) => read.kind === "done" && setSlots(read.value),
		);
	}, [readQuota, reader, building]);
	// A snapshot deleted at Cubicle is gone from its list, though this Pi still names it.
	const missing = !building && settings.snapshot !== "" && slots?.holders.every(({ id }) => id !== settings.snapshot);
	const recorded = building || phase === "setupFailed" || !settings.snapshot ? t(`build_${phase}`) : t("build_ready");
	const used = slots?.holders.length ?? 0;

	return (
		<div className={styles.surface} data-cubicle-project-settings>
			<RowList>
				<SwitchRow
					label={t("perChat")}
					description={t("perChatHint")}
					checked={settings.perChat}
					onChange={save && ((perChat) => save({ perChat }))}
				/>
				<TextSetting
					label={t("repoLabel")}
					placeholder={t("repoPlaceholder")}
					value={settings.repo}
					onSave={save && ((repo) => save({ repo }))}
				/>
				<TextSetting
					label={t("branchLabel")}
					placeholder={t("branchPlaceholder")}
					value={settings.branch}
					onSave={save && ((branch) => save({ branch }))}
				/>
				<PickRow<BoxSize>
					label={t("sizeLabel")}
					options={sizeOptions}
					value={settings.size}
					onPick={save && ((size) => save({ size }))}
				/>
				<PickRow<BaseImage>
					label={t("baseImageLabel")}
					options={imageOptions}
					value={settings.image}
					onPick={save && ((image) => save({ image }))}
				/>
			</RowList>
			<RowHeading>{t("githubHeading")}</RowHeading>
			<RowList>
				<TextSetting
					label={t("githubAppId")}
					placeholder="123456"
					value={settings.githubAppId}
					onSave={save && ((githubAppId) => save({ githubAppId }))}
				/>
				<TextSetting
					label={t("githubInstallation")}
					placeholder="12345678"
					value={settings.githubInstallation}
					onSave={save && ((githubInstallation) => save({ githubInstallation }))}
				/>
				{edit && (
					<TextSetting
						label={t("githubKey")}
						placeholder={t(settings.githubKey ? "githubKeySaved" : "githubKeyPlaceholder")}
						value=""
						secret
						onSave={(privateKey) => void action.overlap((ctx) => edit.setGithubKey({ privateKey }, ctx))}
					/>
				)}
			</RowList>
			<RowHeading>{t("projectSnapshotHeading")}</RowHeading>
			<RowList>
				<ValueRow
					label={t("projectSnapshotStatus")}
					description={t("projectSnapshotHint")}
					value={missing ? t("snapshotMissing") : recorded}
				/>
				{edit && (
					<ActionRow
						label={t(missing ? "rebuildSnapshot" : "buildSnapshot")}
						disabled={building || !settings.repo}
						onChoose={() => void action.overlap((ctx) => edit.build({}, ctx))}
					/>
				)}
				{edit && (
					<ActionRow
						label={t("checkBranch")}
						disabled={building || !settings.repo}
						onChoose={() =>
							void action.overlap(async (ctx) => setUnmoved(!(await edit.checkBranch({}, ctx)).moved))
						}
					/>
				)}
				{unmoved && !building && <RowNote>{t("branchUnmoved")}</RowNote>}
			</RowList>
			{phase === "setupFailed" && (
				<>
					<RowNote>{t(settings.snapshot ? "setupFailedKept" : "setupFailedNone")}</RowNote>
					<h4>{t("setupLog")}</h4>
					<pre className={styles.serviceLogs}>{log}</pre>
				</>
			)}
			{slots && (
				<>
					<RowHeading>{t("quotaHeading")}</RowHeading>
					<RowList>
						<ValueRow
							label={slots.max === undefined ? t("quotaUnlimited", used) : t("quotaUsed", used, slots.max)}
							description={slots.max !== undefined && used >= slots.max ? t("quotaFull") : undefined}
						/>
						{slots.holders.map(({ id, name, box, project }) => (
							<ValueRow
								key={id}
								label={id === settings.snapshot ? t("thisProjectSnapshot") : name}
								value={project ? t("projectSnapshot") : t("snapshotFromBox", box)}
							/>
						))}
					</RowList>
				</>
			)}
			<ErrorLine text={action.error ?? quota.error ?? (phase === "failed" ? log : undefined)} />
		</div>
	);
}

/** A text setting's field, saved when left or on Enter if changed; Escape takes the edit back. Without `onSave`, only its value. */
function TextSetting({
	label,
	placeholder,
	value,
	secret,
	onSave,
}: {
	label: string;
	placeholder: string;
	value: string;
	/** Hides what is typed, as for a key. */
	secret?: boolean;
	onSave: ((value: string) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	// What the person typed and hasn't left yet; none: the field shows the saved value.
	const [draft, setDraft] = useState<string>();

	if (onSave === undefined) {
		return <ValueRow label={label} value={value || t("notSet")} />;
	}

	const commit = () => {
		const typed = draft?.trim();
		setDraft(undefined);

		if (typed !== undefined && typed !== value) {
			onSave(typed);
		}
	};

	return (
		<ValueRow
			label={label}
			control={
				<Input
					aria-label={label}
					autoComplete="off"
					type={secret ? "password" : "text"}
					placeholder={placeholder}
					value={draft ?? value}
					onValueChange={setDraft}
					onBlur={commit}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							commit();
						}

						if (event.key === "Escape") {
							setDraft(undefined);
						}
					}}
				/>
			}
		/>
	);
}
