import type { CallbackRecord, ShareRecord } from '$lib/seams/database/contract';
import { referencedCallbacks } from './callback-lifecycle';
import { detectCrisisContent, detectHeavyDisclosureContent } from './meeting';

const HANDOFF_PROBABILITY = 0.25;

export function safeForHandoff(share: ShareRecord): boolean {
	return (
		!share.isUserShare &&
		share.significanceScore < 7 &&
		!detectCrisisContent(share.content) &&
		!detectHeavyDisclosureContent(share.content)
	);
}

/** Only the immediately preceding public line is eligible. Never search past a user turn. */
export function handoffSource(
	turn: {
		meetingId: string;
		characterId: string;
		presentCharacterIds: string[];
		sequenceOrder: number;
		shares: ShareRecord[];
	},
	roll: number
): (ShareRecord & { characterId: string }) | undefined {
	if (!(roll >= 0 && roll < HANDOFF_PROBABILITY)) return;
	const line = turn.shares.at(-1);
	if (!line || line.meetingId !== turn.meetingId || line.sequenceOrder >= turn.sequenceOrder)
		return;
	if (!line.characterId || line.characterId === turn.characterId) return;
	if (!turn.presentCharacterIds.includes(line.characterId) || !safeForHandoff(line)) return;
	if (line.interactionType !== 'standard' && line.interactionType !== 'callback') return;
	return { ...line, characterId: line.characterId };
}

/** The archive can identify a joke, never supply new words to another speaker. */
export function witnessedCallback(
	source: ShareRecord,
	candidates: CallbackRecord[],
	shares: ShareRecord[]
): CallbackRecord | undefined {
	if (!safeForHandoff(source)) return;
	return candidates.find(
		(candidate) =>
			candidate.characterId === source.characterId &&
			candidate.scope === 'character' &&
			candidate.status === 'active' &&
			candidate.callbackType !== 'self_deprecation' &&
			source.content.includes(candidate.originalText) &&
			referencedCallbacks([candidate], source.content).length > 0 &&
			!shares.some(
				(line) =>
					line.isUserShare &&
					(line.id === candidate.originShareId ||
						referencedCallbacks([candidate], line.content).length > 0)
			)
	);
}
