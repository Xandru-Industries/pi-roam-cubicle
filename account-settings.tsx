// Settings UI for `CubicleAccount` (Global → Cubicle):
// lets Admins configure the Cubicle API key (stored in `pi.secrets`), API URL, org,
// SSH identity file, default Box size/base image, and inspect/clear the pinned SSH Gateway host key.

import { Button, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowHeading,
	RowList,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { BaseImage, BoxSize, CubicleAccount, ListedRemoteBox } from "./contract.ts";
import { messages } from "./messages.ts";

const SIZES: readonly BoxSize[] = ["small", "default", "large", "xlarge"];
const IMAGES: readonly BaseImage[] = ["", "debian-desktop", "debian-cloud", "omarchy-desktop", "ubuntu-ci"];

export function AccountSettings({ held, readOnly }: ThingSettingsProps<typeof CubicleAccount>) {
	const { t } = useMessages(messages);
	const messageText = useMessageText();
	const manage = held.can.manage;
	const configured = useWatch(manage?.configured);
	const apiUrl = useWatch(manage?.apiUrl);
	const org = useWatch(manage?.org);
	const sshIdentityFile = useWatch(manage?.sshIdentityFile);
	const defaultSize = useWatch(manage?.defaultSize);
	const defaultBaseImage = useWatch(manage?.defaultBaseImage);
	const gatewayFingerprint = useWatch(manage?.gatewayFingerprint);
	const problem = useWatch(manage?.problem);
	const problemText = problem ? messageText(problem.message) : undefined;

	const saving = useAction(manage);
	const disconnecting = useAction(manage);
	const clearing = useAction(manage);
	const listing = useAction(manage);

	const [apiKeyDraft, setApiKeyDraft] = useState("");
	const [apiUrlDraft, setApiUrlDraft] = useState<string | undefined>(undefined);
	const [orgDraft, setOrgDraft] = useState<string | undefined>(undefined);
	const [sshIdentityDraft, setSshIdentityDraft] = useState<string | undefined>(undefined);
	const [sizeDraft, setSizeDraft] = useState<BoxSize | undefined>(undefined);
	const [imageDraft, setImageDraft] = useState<BaseImage | undefined>(undefined);
	const [saved, setSaved] = useState(false);
	const [remoteBoxes, setRemoteBoxes] = useState<readonly ListedRemoteBox[] | undefined>(undefined);

	if (manage === undefined || configured === undefined) return null;

	const effectiveUrl = apiUrlDraft ?? apiUrl ?? "https://api.cubicle.sh";
	const effectiveOrg = orgDraft ?? org ?? "";
	const effectiveIdentity = sshIdentityDraft ?? sshIdentityFile ?? "";
	const effectiveSize = sizeDraft ?? defaultSize ?? "default";
	const effectiveImage = imageDraft ?? defaultBaseImage ?? "";

	const busy = saving.pending || disconnecting.pending || clearing.pending;

	const onSave = () => {
		setSaved(false);
		saving.run(async (ctx) => {
			await manage.configure(
				{
					...(apiKeyDraft.trim() === "" ? {} : { apiKey: apiKeyDraft.trim() }),
					apiUrl: effectiveUrl.trim(),
					org: effectiveOrg.trim(),
					sshIdentityFile: effectiveIdentity.trim(),
					defaultSize: effectiveSize,
					defaultBaseImage: effectiveImage,
				},
				ctx,
			);
			setApiKeyDraft("");
			setApiUrlDraft(undefined);
			setOrgDraft(undefined);
			setSshIdentityDraft(undefined);
			setSizeDraft(undefined);
			setImageDraft(undefined);
			setSaved(true);
		});
	};

	const onDisconnect = () => {
		setSaved(false);
		disconnecting.run(async (ctx) => {
			await manage.disconnect({}, ctx);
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

	return (
		<Stack align="stretch" data-cubicle-account gap="small">
			<RowList>
				<ValueRow
					label={t("accountTitle")}
					value={configured ? t("accountConfigured") : t("accountNotConfigured")}
				/>
				{org ? <ValueRow label={t("orgLabel")} value={org} /> : null}
				<ValueRow label={t("gatewayTrustLabel")} value={gatewayFingerprint || t("gatewayTrustNone")} />
			</RowList>

			<ErrorLine
				text={problemText ? (problem?.details ? `${problemText} (${problem.details})` : problemText) : undefined}
			/>

			{readOnly ? null : (
				<Stack align="stretch" gap="small">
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
						<Field.Label>{t("apiUrlLabel")}</Field.Label>
						<Input
							autoComplete="off"
							data-cubicle-api-url
							disabled={busy}
							onValueChange={setApiUrlDraft}
							value={effectiveUrl}
						/>
						<Field.Description>{t("apiUrlHint")}</Field.Description>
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

					<Field.Root>
						<Field.Label>{t("defaultSizeLabel")}</Field.Label>
						<select
							data-cubicle-default-size
							disabled={busy}
							onChange={(event) => setSizeDraft(event.target.value as BoxSize)}
							value={effectiveSize}
						>
							{SIZES.map((s) => (
								<option key={s} value={s}>
									{s}
								</option>
							))}
						</select>
					</Field.Root>

					<Field.Root>
						<Field.Label>{t("defaultBaseImageLabel")}</Field.Label>
						<select
							data-cubicle-default-image
							disabled={busy}
							onChange={(event) => setImageDraft(event.target.value as BaseImage)}
							value={effectiveImage}
						>
							{IMAGES.map((img) => (
								<option key={img || "default"} value={img}>
									{img || "(Cubicle default)"}
								</option>
							))}
						</select>
					</Field.Root>

					<Stack direction="row" gap="small">
						<Button disabled={busy} onClick={onSave}>
							{t("saveAccount")}
						</Button>
						{configured ? (
							<Button disabled={busy} onClick={onDisconnect}>
								{t("disconnectAccount")}
							</Button>
						) : null}
						{gatewayFingerprint ? (
							<Button disabled={busy} onClick={onClearTrust}>
								{t("clearGatewayTrust")}
							</Button>
						) : null}
					</Stack>

					{saved ? <Text>{t("savedNotice")}</Text> : null}
					<ErrorLine text={saving.error} />
					<ErrorLine text={disconnecting.error} />
					<ErrorLine text={clearing.error} />
				</Stack>
			)}

			{configured ? (
				<Stack align="stretch" gap="small">
					<RowHeading>{t("remoteBoxesHeading")}</RowHeading>
					<Button disabled={listing.pending} onClick={onLoadRemote}>
						{t("loadRemoteBoxes")}
					</Button>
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
										value={`${box.state} · ${box.size} · ${box.id}`}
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
