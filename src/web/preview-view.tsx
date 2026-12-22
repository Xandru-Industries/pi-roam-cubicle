// Live browser preview view (`CubiclePreviewView`) for a port running inside a `CubicleBox`.
// Embeds the Cubicle Preview URL directly in an iframe beside the chat, with path navigation,
// reload, and an open-in-new-tab link.

import { Button, Chip, IconButton, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	OpenInNewIcon,
	RefreshIcon,
	type ThingViewProps,
	useAction,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { CubiclePreview } from "../contract.ts";
import { messages } from "../messages.ts";
import styles from "./cubicle.module.css";
import { CubicleLogo } from "./cubicle-logo.tsx";

/** Members read on first answer for `CubiclePreviewView`. */
export const PREVIEW_READ = ["port", "path", "url", "problem"] as const;

/** The live browser preview view (`CubiclePreviewView`). */
export function PreviewScreen({ held }: ThingViewProps<typeof CubiclePreview, typeof PREVIEW_READ>) {
	const { t } = useMessages(messages);
	const messageText = useMessageText();
	const { port, path, url, problem } = held.data;
	const read = held.can.read;
	const edit = held.can.edit;
	const refreshing = useAction(read);
	const navigating = useAction(edit);
	const [pathDraft, setPathDraft] = useState<string | undefined>(undefined);
	const [reloadKey, setReloadKey] = useState(0);
	const autoRefreshed = useRef(false);

	// After a Pi restart, in-memory `browserUrl` is empty: automatically mint a fresh link once.
	useEffect(() => {
		if (url !== "" || read === undefined || autoRefreshed.current) return;
		autoRefreshed.current = true;
		refreshing.run((ctx) => read.refresh({}, ctx));
	}, [url, read, refreshing]);

	const effectivePath = pathDraft ?? path;
	const problemText = problem ? messageText(problem.message) : undefined;

	const onNavigate = (event: FormEvent) => {
		event.preventDefault();
		if (edit === undefined) return;
		const next = effectivePath.trim() || "/";
		navigating.run(async (ctx) => {
			await edit.navigate({ path: next }, ctx);
			setPathDraft(undefined);
		});
	};

	const onReload = () => {
		if (url === "" && read !== undefined) {
			refreshing.run((ctx) => read.refresh({}, ctx));
			return;
		}
		setReloadKey((n) => n + 1);
	};

	return (
		<div className={`${styles.surface} ${styles.previewShell}`} data-cubicle-preview-view={port} data-main-foot="">
			<div className={styles.previewBar}>
				<div className={styles.previewBrand}>
					<CubicleLogo />
					<Chip.Root density="compact" variant="outline">
						<Chip.Label>:{port}</Chip.Label>
					</Chip.Root>
				</div>

				<form className={styles.previewPathForm} onSubmit={onNavigate}>
					<Input
						aria-label={t("previewPathPlaceholder")}
						autoComplete="off"
						className={styles.previewPathInput}
						data-cubicle-preview-path
						disabled={edit === undefined || navigating.pending}
						onValueChange={setPathDraft}
						placeholder={t("previewPathPlaceholder")}
						value={effectivePath}
					/>
					{edit !== undefined && pathDraft !== undefined && pathDraft !== path ? (
						<Button density="compact" disabled={navigating.pending} hierarchy="secondary" type="submit">
							{t("previewGo")}
						</Button>
					) : null}
				</form>

				<div className={styles.previewActions}>
					<IconButton
						aria-label={t("previewReload")}
						data-cubicle-preview-reload
						disabled={refreshing.pending}
						onClick={onReload}
						title={t("previewReload")}
					>
						<RefreshIcon />
					</IconButton>
					{url ? (
						<a
							aria-label={t("previewOpenTab")}
							className={styles.previewOpenLink}
							data-cubicle-preview-open-tab
							href={url}
							rel="noopener noreferrer"
							target="_blank"
							title={t("previewOpenTab")}
						>
							<OpenInNewIcon />
						</a>
					) : null}
				</div>
			</div>

			{url ? (
				<iframe
					allow="clipboard-read; clipboard-write"
					className={styles.previewFrame}
					data-cubicle-preview-frame
					key={`${url}:${reloadKey}`}
					src={url}
					title={`Cubicle Preview :${port}`}
				/>
			) : (
				<div className={styles.previewEmpty}>
					<Stack align="center" gap="small">
						<Text>{refreshing.pending ? t("previewConnecting") : t("previewUnavailable")}</Text>
						<ErrorLine
							text={
								refreshing.error ??
								(problemText
									? problem?.details
										? `${problemText} (${problem.details})`
										: problemText
									: undefined)
							}
						/>
						{read !== undefined ? (
							<Button
								disabled={refreshing.pending}
								hierarchy="primary"
								iconStart={<RefreshIcon />}
								onClick={() => refreshing.run((ctx) => read.refresh({}, ctx))}
								pending={refreshing.pending}
							>
								{t("previewRefreshLink")}
							</Button>
						) : null}
					</Stack>
				</div>
			)}
		</div>
	);
}
