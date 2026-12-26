import { useComponent, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import {
	LocationPage,
	SessionLocation,
	useConversationLocation,
	useSessionAgent,
} from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentProps, isValidElement, type ReactNode } from "react";
import { messages } from "../messages.ts";
import { CubicleChatBox } from "../own.ts";
import { BoxBadge, useBoxName } from "./box-badge.tsx";
import styles from "./composer-footer.module.css";
import { ThreadLocation } from "./thread-location.tsx";

type LocationProps = ComponentProps<typeof SessionLocation>;

// Keep Pi Roam's picker (including its permissions, tooltip and keyboard controls).
export function ComposerFooter(props: ComposerFooterViewProps) {
	const { BuiltIn, location } = props;
	if (
		!isValidElement<LocationProps>(location) ||
		typeof location.type !== "function" ||
		location.type.name !== SessionLocation.name ||
		location.props.look !== "icon"
	)
		return <BuiltIn {...props} />;
	return <BuiltIn {...props} location={<BoxLocation {...location.props}>{location}</BoxLocation>} />;
}

function BoxLocation({ session, conversation, children }: LocationProps & { children: ReactNode }) {
	const where = useConversationLocation(session, conversation);
	const machine = where.kind === "ready" ? where.chosen?.machine : undefined;
	const name = useBoxName(session, machine);
	const agent = useSessionAgent(session, []);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	const open = useOpenCommandMenu();
	const page = useComponent(LocationPage);
	const { t } = useMessages(messages);
	const chatBox = useHeld(CubicleChatBox, { workspace: session }, ["step"]);
	const trigger =
		configure && page && open && where.kind === "ready" && where.chosen ? (
			<ThreadLocation
				session={session}
				key={where.key}
				conversation={where.key}
				configure={configure}
				open={open}
				value={where.chosen}
				name={name}
			/>
		) : (
			children
		);

	// Until the chat is on its Box, the badge shows the step it is at.
	const at = chatBox.kind === "ready" && !name ? chatBox.held.data.step : undefined;
	const step = at?.step === "making" || at?.step === "moving" || at?.step === "failed" ? at.step : undefined;
	const label = step ? t(`chatBox_${step}`) : name;

	if (!label) {
		return trigger;
	}
	return (
		<span className={styles.location}>
			{trigger}
			<span className={styles.label} data-cubicle-location={name ? "" : undefined} data-cubicle-step={step}>
				<BoxBadge name={label} title={at?.step === "failed" ? at.reason : undefined} />
			</span>
		</span>
	);
}
