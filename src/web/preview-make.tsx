import { Field, Input, Stack } from "@earendil-works/elanor-react";
import { type MakeProps, type MakeState, useMakeState, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { CubicleBox, type CubicleBoxId, type CubiclePreviewInput } from "../contract.ts";
import { messages } from "../messages.ts";
import styles from "./cubicle.module.css";

export function PreviewMake({ workspace, blocked, onState, prefill }: MakeProps<CubiclePreviewInput>) {
	const { t } = useMessages(messages);
	const list = useThings(workspace, { kind: CubicleBox });
	const boxes = list.kind === "ready" ? list.rows.filter((row) => row.available && !row.hidden && row.letIn) : [];
	const [selected, setSelected] = useState<string | undefined>(prefill?.box);
	const [portText, setPortText] = useState(String(prefill?.port ?? 3000));
	const box = selected ?? boxes[0]?.thing;
	const available = boxes.some((row) => row.thing === box);
	useMakeState(onState, (): MakeState<CubiclePreviewInput> => {
		if (!box || !available) return { kind: "missing", line: t("previewBoxRequired") };
		const port = Number(portText);
		if (!/^\d+$/.test(portText) || port < 1 || port > 65535)
			return { kind: "missing", line: t("previewPortRequired") };
		return { kind: "ready", name: `${t("previewViewTitle")} :${port}`, input: { box: box as CubicleBoxId, port } };
	}, [box, available, portText, t]);
	return (
		<Stack align="stretch" gap="small">
			<Field.Root>
				<Field.Label>{t("boxTitle")}</Field.Label>
				<select
					className={styles.select}
					disabled={blocked}
					value={box ?? ""}
					onChange={(event) => setSelected(event.target.value)}
				>
					{boxes.map((row) => (
						<option key={row.thing} value={row.thing}>
							{row.name}
						</option>
					))}
				</select>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("previewPort")}</Field.Label>
				<Input disabled={blocked} value={portText} onValueChange={setPortText} />
				<Field.Description>{t("previewRotateHint")}</Field.Description>
			</Field.Root>
		</Stack>
	);
}
