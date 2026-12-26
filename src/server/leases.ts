// Each made Box's agent clock (TDD D7), in server memory: a Box may pause 5 minutes after the agent's last work
// (PRD D5). The person's 20-minute clock arrives in slice 12.2, leases in slice 13.

export type IdleWindows = { agentMs: number };

/** Amp's window, or a shorter one from `CUBICLE_AGENT_IDLE_SECONDS`. */
export function idleWindows({ CUBICLE_AGENT_IDLE_SECONDS: agent } = process.env): IdleWindows {
	return { agentMs: Number(agent ?? 5 * 60) * 1000 };
}

/** Clocks keyed by Cubicle Box ID; `now` reads the time. */
export function idleClocks(windows: IdleWindows, now = Date.now) {
	const agent = new Map<string, number>();

	return {
		agentWorked: (boxId: string) => void agent.set(boxId, now()),
		/**
		 * Whether Box `boxId` is past its window. Its first sight counts as the agent's work, so nothing pauses right after
		 * the server starts or a Box is made (R2.3).
		 */
		idle(boxId: string) {
			const last = agent.get(boxId) ?? now();
			agent.set(boxId, last);

			return now() - last >= windows.agentMs;
		},
	};
}

export type IdleClocks = ReturnType<typeof idleClocks>;
