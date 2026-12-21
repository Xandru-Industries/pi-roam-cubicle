// Make form for `CubicleBox`: create a new Box on Cubicle or attach an existing Box by ID / name.

import { Button, Field, Input, Stack } from "@earendil-works/elanor-react";
import { type MakeProps, type MakeState, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { BaseImage, BoxSize, CubicleBoxInput } from "./contract.ts";
import { messages } from "./messages.ts";

const SIZES: readonly BoxSize[] = ["small", "default", "large", "xlarge"];
const IMAGES: readonly BaseImage[] = ["", "debian-desktop", "debian-cloud", "omarchy-desktop", "ubuntu-ci"];

export function BoxMake({ onState, blocked }: MakeProps<CubicleBoxInput>) {
	const { t } = useMessages(messages);
	const [mode, setMode] = useState<"create" | "attach">("create");
	const [boxName, setBoxName] = useState("");
	const [size, setSize] = useState<BoxSize>("default");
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
				size,
				...(baseImage === "" ? {} : { baseImage }),
				...(idleNum === undefined ? {} : { pauseOnIdleSeconds: idleNum }),
				...(trimmedEnv === "" ? {} : { environment: trimmedEnv }),
			},
		};
	}, [mode, boxName, size, baseImage, pauseOnIdle, environment, boxRef, t]);

	return (
		<Stack align="stretch" data-cubicle-box-make gap="small">
			<Stack direction="row" gap="small">
				<Button disabled={blocked} onClick={() => setMode("create")}>
					{t("modeCreate")}
				</Button>
				<Button disabled={blocked} onClick={() => setMode("attach")}>
					{t("modeAttach")}
				</Button>
			</Stack>

			{mode === "attach" ? (
				<Field.Root>
					<Field.Label>{t("boxRefLabel")}</Field.Label>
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
						<Field.Label>{t("boxNameLabel")}</Field.Label>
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
						<Field.Label>{t("sizeLabel")}</Field.Label>
						<select
							data-cubicle-box-size
							disabled={blocked}
							onChange={(event) => setSize(event.target.value as BoxSize)}
							value={size}
						>
							{SIZES.map((s) => (
								<option key={s} value={s}>
									{s}
								</option>
							))}
						</select>
					</Field.Root>

					<Field.Root>
						<Field.Label>{t("baseImageLabel")}</Field.Label>
						<select
							data-cubicle-box-image
							disabled={blocked}
							onChange={(event) => setBaseImage(event.target.value as BaseImage)}
							value={baseImage}
						>
							{IMAGES.map((img) => (
								<option key={img || "default"} value={img}>
									{img || "(Account default)"}
								</option>
							))}
						</select>
					</Field.Root>

					<Field.Root>
						<Field.Label>{t("pauseOnIdleLabel")}</Field.Label>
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
						<Field.Label>{t("environmentLabel")}</Field.Label>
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
