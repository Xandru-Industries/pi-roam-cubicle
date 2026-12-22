// Settings UI for `CubicleAccount` (Global → Cubicle):
// lets Admins configure the Cubicle API key (stored in `pi.secrets`), org,
// SSH identity file, default Box size/base image, and inspect/clear the pinned SSH Gateway host key.

import { Button, Chip, CopyButton, Field, InlineCode, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	CloudIcon,
	CloudOffIcon,
	CloudSyncIcon,
	ErrorLine,
	LockIcon,
	LogoutIcon,
	RowHeading,
	RowList,
	TaskAltIcon,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import {
	type ApprovalLink,
	type BaseImage,
	type BoxSize,
	type CubicleAccount,
	IMAGES,
	type ListedRemoteBox,
	SIZES,
} from "../contract.ts";
import { messages } from "../messages.ts";
import styles from "./cubicle.module.css";

function boxStateSemantic(state: string): "positive" | "warning" | "negative" | "neutral" {
	if (state === "running") return "positive";
	if (state === "paused" || state === "pausing" || state === "starting") return "warning";
	if (state === "deleted" || state === "failed") return "negative";
	return "neutral";
}

function KeyValue({ label, value }: { label: string; value: string }) {
	return (
		<div className={styles.keyValue}>
			<Text>{label}</Text>
			<span className={styles.codeRow}>
				<InlineCode className={styles.codeValue}>{value}</InlineCode>
				<CopyButton value={value} />
			</span>
		</div>
	);
}

export function AccountSettings({ held, readOnly }: ThingSettingsProps<typeof CubicleAccount>) {
	const { t } = useMessages(messages);
	const messageText = useMessageText();
	const manage = held.can.manage;
	const configured = useWatch(manage?.configured);
	const fingerprint = useWatch(manage?.managedFingerprint);
	const expires = useWatch(manage?.expiresAt);
	const org = useWatch(manage?.org);
	const sshIdentityFile = useWatch(manage?.sshIdentityFile);
	const defaultSize = useWatch(manage?.defaultSize);
	const defaultBaseImage = useWatch(manage?.defaultBaseImage);
	const gatewayFingerprint = useWatch(manage?.gatewayFingerprint);
	const problem = useWatch(manage?.problem);
	const problemText = problem ? messageText(problem.message) : undefined;

	const connection = useAction(manage);
	const [approval, setApproval] = useState<ApprovalLink>();
	const [allowDelete, setAllowDelete] = useState(false);
	const [notice, setNotice] = useState("");
	const poll = connection.run;
	useEffect(() => {
		if (!approval || !manage || readOnly) return;
		let active = true;
		async function check() {
			if (!manage || !approval) return;
			const result = await poll((ctx) => manage.pollConnect({ userCode: approval.userCode }, ctx));
			if (!active) return;
			if (result.kind === "failed" || (result.kind === "done" && result.value)) {
				setApproval(undefined);
				setAllowDelete(false);
				setApiKeyDraft("");
				setOrgDraft(undefined);
				setSshIdentityDraft(undefined);
				setRemoteBoxes(undefined);
			} else timer = setTimeout(check, approval.interval);
		}
		let timer = setTimeout(check, approval.interval);
		return () => {
			active = false;
			clearTimeout(timer);
		};
	}, [approval, manage, poll, readOnly]);
	const saving = useAction(manage);
	const defaults = useAction(manage);
	const disconnecting = useAction(manage);
	const clearing = useAction(manage);
	const listing = useAction(manage);

	const [apiKeyDraft, setApiKeyDraft] = useState("");
	const [orgDraft, setOrgDraft] = useState<string | undefined>(undefined);
	const [sshIdentityDraft, setSshIdentityDraft] = useState<string | undefined>(undefined);
	const [sizeDraft, setSizeDraft] = useState<BoxSize | undefined>(undefined);
	const [imageDraft, setImageDraft] = useState<BaseImage | undefined>(undefined);
	const [saved, setSaved] = useState(false);
	const [remoteBoxes, setRemoteBoxes] = useState<readonly ListedRemoteBox[] | undefined>(undefined);

	if (manage === undefined || configured === undefined) return null;

	const effectiveOrg = orgDraft ?? org ?? "";
	const effectiveIdentity = sshIdentityDraft ?? sshIdentityFile ?? "";
	const effectiveSize = sizeDraft ?? defaultSize ?? "default";
	const effectiveImage = imageDraft ?? defaultBaseImage ?? "";

	const busy =
		!!approval ||
		connection.pending ||
		saving.pending ||
		defaults.pending ||
		disconnecting.pending ||
		clearing.pending ||
		listing.pending;

	const onSave = () => {
		setNotice("");
		setSaved(false);
		saving.run(async (ctx) => {
			await manage.configure(
				{
					...(apiKeyDraft.trim() === "" ? {} : { apiKey: apiKeyDraft.trim() }),
					org: effectiveOrg.trim(),
					sshIdentityFile: effectiveIdentity.trim(),
				},
				ctx,
			);
			setApiKeyDraft("");
			setOrgDraft(undefined);
			setSshIdentityDraft(undefined);
			setRemoteBoxes(undefined);
			setSaved(true);
		});
	};

	const defaultsChanged = effectiveSize !== (defaultSize ?? "default") || effectiveImage !== (defaultBaseImage ?? "");
	const onSaveDefaults = () => {
		defaults.run(async (ctx) => {
			await manage.configure({ defaultSize: effectiveSize, defaultBaseImage: effectiveImage }, ctx);
			setSizeDraft(undefined);
			setImageDraft(undefined);
		});
	};

	const onDisconnect = () => {
		setNotice("");
		setSaved(false);
		disconnecting.run(async (ctx) => {
			await manage.disconnect({}, ctx);
			setSizeDraft(undefined);
			setImageDraft(undefined);
			setAllowDelete(false);
			setSshIdentityDraft(undefined);
			setOrgDraft(undefined);
			setApiKeyDraft("");
			setRemoteBoxes(undefined);
		});
	};

	const onClearTrust = () => {
		clearing.run(async (ctx) => {
			await manage.clearGatewayTrust({}, ctx);
		});
	};

	const onLoadRemote = () => {
		listing.run(async (ctx) => {
			const rows = await manage.listRemoteBoxes({}, ctx);
			setRemoteBoxes(rows);
		});
	};

	const approvalControls = !readOnly ? (
		<Stack align="stretch" gap="small">
			{approval ? (
				<>
					<Text>{t("approval")}</Text>
					<div className={styles.approvalCode}>{approval.userCode}</div>
					<a className={styles.approvalLink} href={approval.url} target="_blank" rel="noopener noreferrer">
						{t("approve")}
					</a>
					<Button hierarchy="secondary" disabled={connection.pending} onClick={() => setApproval(undefined)}>
						{t("cancel")}
					</Button>
				</>
			) : (
				<>
					{!configured ? <Text>{t("connectHint")}</Text> : null}
					<label>
						<input
							type="checkbox"
							checked={allowDelete}
							disabled={busy}
							onChange={(e) => setAllowDelete(e.currentTarget.checked)}
						/>{" "}
						{t("allowDelete")}
					</label>
					<Button
						hierarchy="primary"
						disabled={busy}
						onClick={() => {
							setNotice("");
							setSaved(false);
							connection.run(async (ctx) => setApproval(await manage.beginConnect({ allowDelete }, ctx)));
						}}
					>
						{t(configured ? "renew" : "connect")}
					</Button>
				</>
			)}
		</Stack>
	) : null;

	return (
		<Stack align="stretch" className={styles.surface} data-cubicle-account gap="medium">
			<section className={styles.connection}>
				<div className={styles.sectionHeader}>
					<div className={styles.bannerText}>
						<span className={styles.bannerTitle}>{configured ? org || "cubicle.sh" : t("connection")}</span>
						{configured ? (
							<span className={styles.bannerSubtitle}>
								{t(fingerprint ? "managedAccess" : "manualAccess")}
								{expires ? ` · ${t("expires")} ${new Date(expires).toLocaleDateString()}` : null}
							</span>
						) : null}
					</div>
					<Chip.Root density="compact" semantic={configured ? "positive" : "neutral"} variant="soft">
						<Chip.Icon>{configured ? <TaskAltIcon /> : <CloudOffIcon />}</Chip.Icon>
						<Chip.Label>
							{approval
								? t("awaitingApproval")
								: configured
									? t("accountConfigured")
									: t("accountNotConfigured")}
						</Chip.Label>
					</Chip.Root>
				</div>
				{!configured || approval ? (
					approvalControls
				) : !readOnly ? (
					<div className={styles.actionsRow}>
						<Button
							disabled={busy}
							onClick={() => {
								setNotice("");
								connection.run(async (ctx) => {
									await manage.checkConnection({}, ctx);
									setNotice(t(fingerprint ? "healthy" : "apiHealthy"));
								});
							}}
						>
							{t("check")}
						</Button>
						<Button
							disabled={busy}
							hierarchy="secondary"
							iconStart={<LogoutIcon />}
							onClick={onDisconnect}
							pending={disconnecting.pending}
							semantic="negative"
						>
							{t("disconnectAccount")}
						</Button>
					</div>
				) : null}
				{notice ? <Text>{notice}</Text> : null}
				<ErrorLine text={connection.error} />
				<ErrorLine text={disconnecting.error} />
				<ErrorLine
					text={problemText ? (problem?.details ? `${problemText} (${problem.details})` : problemText) : undefined}
				/>
			</section>
			{!approval ? (
				<>
					<div className={styles.settingsGroup}>
						{!readOnly && !fingerprint ? (
							<details key={String(configured)} className={styles.disclosure}>
								<summary>{t(configured ? "credentials" : "advanced")}</summary>
								<Stack align="stretch" gap="medium">
									<Field.Root>
										<Field.Label>{t("apiKeyLabel")}</Field.Label>
										<Input
											autoComplete="off"
											data-cubicle-api-key
											disabled={busy}
											onValueChange={setApiKeyDraft}
											placeholder={configured ? "••••••••" : t("apiKeyPlaceholder")}
											type="password"
											value={apiKeyDraft}
										/>
										<Field.Description>{t("apiKeyHint")}</Field.Description>
									</Field.Root>

									<Field.Root>
										<Field.Label>{t("orgLabel")}</Field.Label>
										<Input
											autoComplete="off"
											data-cubicle-org
											disabled={busy}
											onValueChange={setOrgDraft}
											value={effectiveOrg}
										/>
										<Field.Description>{t("orgHint")}</Field.Description>
									</Field.Root>

									<Field.Root>
										<Field.Label>{t("sshIdentityLabel")}</Field.Label>
										<Input
											autoComplete="off"
											data-cubicle-ssh-identity
											disabled={busy}
											onValueChange={setSshIdentityDraft}
											placeholder="~/.ssh/id_ed25519"
											value={effectiveIdentity}
										/>
										<Field.Description>{t("sshIdentityHint")}</Field.Description>
									</Field.Root>

									<div className={styles.actionsRow}>
										<Button
											disabled={busy || (!configured && !apiKeyDraft.trim())}
											hierarchy="primary"
											iconStart={<CheckIcon />}
											onClick={onSave}
											pending={saving.pending}
										>
											{t("saveAccount")}
										</Button>
										{saved && !apiKeyDraft && orgDraft === undefined && sshIdentityDraft === undefined ? (
											<Text>{t("savedNotice")}</Text>
										) : null}
									</div>
									<ErrorLine text={saving.error} />
								</Stack>
							</details>
						) : null}
						{configured && fingerprint && !readOnly ? (
							<details className={styles.disclosure}>
								<summary>{t("renew")}</summary>
								{approvalControls}
							</details>
						) : null}
						{configured ? (
							<details className={styles.disclosure}>
								<summary>{t("sshSecurity")}</summary>
								<Stack align="stretch" gap="medium">
									{fingerprint ? <KeyValue label={t("managedKey")} value={fingerprint} /> : null}
									{gatewayFingerprint ? (
										<KeyValue label={t("gatewayTrustLabel")} value={gatewayFingerprint} />
									) : (
										<Text>{t("gatewayTrustNone")}</Text>
									)}
									{!readOnly ? (
										<div className={styles.actionsRow}>
											{fingerprint ? (
												<Button
													disabled={busy}
													onClick={() => {
														setNotice("");
														connection.run(async (ctx) => {
															await manage.rotateKey({}, ctx);
															setNotice(t("rotated"));
														});
													}}
												>
													{t("rotate")}
												</Button>
											) : null}
											{gatewayFingerprint ? (
												<Button
													disabled={busy}
													hierarchy="secondary"
													iconStart={<LockIcon />}
													onClick={onClearTrust}
													pending={clearing.pending}
												>
													{t("clearGatewayTrust")}
												</Button>
											) : null}
										</div>
									) : null}
									<ErrorLine text={clearing.error} />
								</Stack>
							</details>
						) : null}
					</div>
					{configured && !readOnly ? (
						<section className={styles.settingsSection}>
							<RowHeading>{t("boxDefaults")}</RowHeading>
							<div className={styles.defaultsGrid}>
								<Field.Root>
									<Field.Label>{t("sizeLabel")}</Field.Label>
									<select
										className={styles.select}
										data-cubicle-default-size
										disabled={busy}
										onChange={(event) => setSizeDraft(event.target.value as BoxSize)}
										value={effectiveSize}
									>
										{SIZES.map((s) => (
											<option key={s} value={s}>
												{s === "default" ? t("cubicleDefault") : s}
											</option>
										))}
									</select>
								</Field.Root>
								<Field.Root>
									<Field.Label>{t("baseImageLabel")}</Field.Label>
									<select
										className={styles.select}
										data-cubicle-default-image
										disabled={busy}
										onChange={(event) => setImageDraft(event.target.value as BaseImage)}
										value={effectiveImage}
									>
										{IMAGES.map((img) => (
											<option key={img || "default"} value={img}>
												{img || t("cubicleDefault")}
											</option>
										))}
									</select>
								</Field.Root>
							</div>
							{defaultsChanged ? (
								<div className={styles.actionsRow}>
									<Button disabled={busy} pending={defaults.pending} onClick={onSaveDefaults}>
										{t("saveDefaults")}
									</Button>
								</div>
							) : null}
							<ErrorLine text={defaults.error} />
						</section>
					) : null}
				</>
			) : null}
			{configured ? (
				<Stack align="stretch" gap="small">
					<div className={styles.sectionHeader}>
						<RowHeading>{t("remoteBoxesHeading")}</RowHeading>

						<Button
							disabled={busy}
							hierarchy="secondary"
							iconStart={<CloudSyncIcon />}
							onClick={onLoadRemote}
							pending={listing.pending}
						>
							{t(remoteBoxes ? "refreshBox" : "loadRemoteBoxes")}
						</Button>
					</div>
					<ErrorLine text={listing.error} />
					{remoteBoxes !== undefined ? (
						remoteBoxes.length === 0 ? (
							<Text>{t("noRemoteBoxes")}</Text>
						) : (
							<RowList>
								{remoteBoxes.map((box) => (
									<ValueRow
										key={box.id}
										label={`${box.org}/${box.name}`}
										value={
											<span className={styles.boxMeta}>
												<Chip.Root density="compact" semantic={boxStateSemantic(box.state)} variant="soft">
													<Chip.Icon>
														<CloudIcon />
													</Chip.Icon>
													<Chip.Label>{box.state}</Chip.Label>
												</Chip.Root>
												<Chip.Root density="compact" variant="outline">
													<Chip.Label>{box.size}</Chip.Label>
												</Chip.Root>
												<span className={styles.codeRow}>
													<InlineCode className={styles.codeValue}>{box.id}</InlineCode>
													<CopyButton value={box.id} />
												</span>
											</span>
										}
									/>
								))}
							</RowList>
						)
					) : null}
				</Stack>
			) : null}
		</Stack>
	);
}
