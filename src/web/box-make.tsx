// Make form for `CubicleBox`: create a new Box on Cubicle or attach an existing Box by ID / name.

import { Button, Field, Input, Stack } from "@earendil-works/elanor-react";
import {
	AddIcon,
	CloudIcon,
	HistoryIcon,
	LayersIcon,
	LinkIcon,
	type MakeProps,
	type MakeState,
	MemoryIcon,
	SettingsEthernetIcon,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type BaseImage, type BoxSize, type CubicleBoxInput, IMAGES, SIZES } from "../contract.ts";
import { messages } from "../messages.ts";
import styles from "./cubicle.module.css";

export function BoxMake({ onState, blocked }: MakeProps<CubicleBoxInput>) {
	const { t } = useMessages(messages);
	const [mode, setMode] = useState<"create" | "attach">("create");
	const [boxName, setBoxName] = useState("");
	const [size, setSize] = useState<BoxSize | "">("");
	const [baseImage, setBaseImage] = useState<BaseImage>("");
	const [pauseOnIdle, setPauseOnIdle] = useState("");
	const [environment, setEnvironment] = useState("");
	const [boxRef, setBoxRef] = useState("");

	useMakeState(onState, (): MakeState<CubicleBoxInput> => {
		if (mode === "attach") {
			const trimmed = boxRef.trim();
			if (trimmed === "") return { kind: "missing", line: t("boxRefHint"), name: "" };
			return {
				kind: "ready",
				name: trimmed,
				input: { mode: "attach", boxRef: trimmed },
			};
		}
		const idleTrim = pauseOnIdle.trim();
		const idleNum = idleTrim === "" ? undefined : Number(idleTrim);
		const trimmedName = boxName.trim();
		if (idleNum !== undefined && (!Number.isInteger(idleNum) || idleNum < 60)) {
			return { kind: "missing", line: t("pauseOnIdleHint"), name: trimmedName };
		}
		const trimmedEnv = environment.trim();
		return {
			kind: "ready",
			name: trimmedName,
			input: {
				mode: "create",
				...(trimmedName === "" ? {} : { boxName: trimmedName }),
				...(size === "" ? {} : { size }),
				...(baseImage === "" ? {} : { baseImage }),
				...(idleNum === undefined ? {} : { pauseOnIdleSeconds: idleNum }),
				...(trimmedEnv === "" ? {} : { environment: trimmedEnv }),
			},
		};
	}, [mode, boxName, size, baseImage, pauseOnIdle, environment, boxRef, t]);

	return (
		<Stack align="stretch" className={styles.surface} data-cubicle-box-make gap="small">
			<div className={styles.modeBar}>
				<Button
					aria-pressed={mode === "create"}
					className={styles.modeButton}
					data-active={mode === "create"}
					disabled={blocked}
					hierarchy="tertiary"
					iconStart={<AddIcon />}
					onClick={() => setMode("create")}
				>
					{t("modeCreate")}
				</Button>
				<Button
					aria-pressed={mode === "attach"}
					className={styles.modeButton}
					data-active={mode === "attach"}
					disabled={blocked}
					hierarchy="tertiary"
					iconStart={<LinkIcon />}
					onClick={() => setMode("attach")}
				>
					{t("modeAttach")}
				</Button>
			</div>

			{mode === "attach" ? (
				<Field.Root>
					<Field.Label>
						<span className={styles.labelWithIcon}>
							<span aria-hidden="true" className={styles.labelIcon}>
								<LinkIcon />
							</span>
							{t("boxRefLabel")}
						</span>
					</Field.Label>
					<Input
						autoComplete="off"
						data-cubicle-box-ref
						disabled={blocked}
						onValueChange={setBoxRef}
						placeholder="acme/my-box or UUID"
						value={boxRef}
					/>
					<Field.Description>{t("boxRefHint")}</Field.Description>
				</Field.Root>
			) : (
				<>
					<Field.Root>
						<Field.Label>
							<span className={styles.labelWithIcon}>
								<span aria-hidden="true" className={styles.labelIcon}>
									<CloudIcon />
								</span>
								{t("boxNameLabel")}
							</span>
						</Field.Label>
						<Input
							autoComplete="off"
							data-cubicle-box-name
							disabled={blocked}
							onValueChange={setBoxName}
							placeholder="dev-box"
							value={boxName}
						/>
						<Field.Description>{t("boxNameHint")}</Field.Description>
					</Field.Root>

					<Field.Root>
						<Field.Label>
							<span className={styles.labelWithIcon}>
								<span aria-hidden="true" className={styles.labelIcon}>
									<MemoryIcon />
								</span>
								{t("sizeLabel")}
							</span>
						</Field.Label>
						<select
							className={styles.select}
							data-cubicle-box-size
							disabled={blocked}
							onChange={(event) => setSize(event.target.value as BoxSize | "")}
							value={size}
						>
							<option value="">{t("accountDefault")}</option>
							{SIZES.map((s) => (
								<option key={s} value={s}>
									{s}
								</option>
							))}
						</select>
					</Field.Root>

					<Field.Root>
						<Field.Label>
							<span className={styles.labelWithIcon}>
								<span aria-hidden="true" className={styles.labelIcon}>
									<LayersIcon />
								</span>
								{t("baseImageLabel")}
							</span>
						</Field.Label>
						<select
							className={styles.select}
							data-cubicle-box-image
							disabled={blocked}
							onChange={(event) => setBaseImage(event.target.value as BaseImage)}
							value={baseImage}
						>
							{IMAGES.map((img) => (
								<option key={img || "default"} value={img}>
									{img || t("accountDefault")}
								</option>
							))}
						</select>
					</Field.Root>

					<Field.Root>
						<Field.Label>
							<span className={styles.labelWithIcon}>
								<span aria-hidden="true" className={styles.labelIcon}>
									<HistoryIcon />
								</span>
								{t("pauseOnIdleLabel")}
							</span>
						</Field.Label>
						<Input
							autoComplete="off"
							data-cubicle-box-idle
							disabled={blocked}
							inputMode="numeric"
							onValueChange={setPauseOnIdle}
							placeholder="1800"
							value={pauseOnIdle}
						/>
						<Field.Description>{t("pauseOnIdleHint")}</Field.Description>
					</Field.Root>

					<Field.Root>
						<Field.Label>
							<span className={styles.labelWithIcon}>
								<span aria-hidden="true" className={styles.labelIcon}>
									<SettingsEthernetIcon />
								</span>
								{t("environmentLabel")}
							</span>
						</Field.Label>
						<Input
							autoComplete="off"
							data-cubicle-box-env
							disabled={blocked}
							onValueChange={setEnvironment}
							value={environment}
						/>
						<Field.Description>{t("environmentHint")}</Field.Description>
					</Field.Root>
				</>
			)}
		</Stack>
	);
}
