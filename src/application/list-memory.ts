// FILE: src/application/list-memory.ts
// LAYER: 2 - Application
// PURPOSE: Return the memory notes one viewer may see on the memory page.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/memory.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'memory' | 'catalog' | 'limits'>; viewerId: ViewerId (from the server hook, never the request)
// OUTPUTS: Promise<Result<ListMemoryValue, WorkflowErrorCode>>; errors: SERVICE_UNAVAILABLE (CORRUPT_RECORD and any other storage code), BEAT_RETRYABLE (STORAGE_TIMEOUT / STORAGE_UNAVAILABLE, retryAfterMs passed through)
// STATUS: TRANSLATED

// SIGNATURE: listMemory(deps, viewerId) -> Promise<Result<ListMemoryValue, WorkflowErrorCode>>

import type { ListMemoryValue, WorkflowDeps } from '../contracts/workflows';
import type { MemoryNote, MemoryNoteView } from '../contracts/memory';
import type { ViewerId } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';

export type ListMemoryDeps = Pick<WorkflowDeps, 'memory' | 'catalog' | 'limits'>;

export async function listMemory(deps: ListMemoryDeps, viewerId: ViewerId): Promise<Result<ListMemoryValue, WorkflowErrorCode>> {
// STEP 1: If deps.limits.maxNotesPerViewer is 0, memory is off: return ok({ notes: [] }) without calling storage.
	if (deps.limits.maxNotesPerViewer === 0) return { ok: true, value: { notes: [] } };
// STEP 2: Call deps.memory.listNotes(viewerId, deps.limits.maxNotesPerViewer). Storage filters by owner and returns at most that many, newest first; this workflow never accepts another viewer's id.
	const listed = await deps.memory.listNotes(viewerId, deps.limits.maxNotesPerViewer);
// STEP 3: Map storage errors: STORAGE_TIMEOUT or STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the same retryAfterMs; CORRUPT_RECORD or anything else -> SERVICE_UNAVAILABLE.
	if (!listed.ok) {
		const { code, retryAfterMs } = listed.error;
		const transient = code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE';
		const mapped: WorkflowErrorCode = transient ? 'BEAT_RETRYABLE' : 'SERVICE_UNAVAILABLE';
		return { ok: false, error: { code: mapped, message: code, retryAfterMs: transient ? retryAfterMs : null } };
	}
// STEP 4: Project each MemoryNote to a MemoryNoteView { id, kind, aboutName, text, createdAt }: aboutName = the display name of aboutSlug from deps.catalog (core or visitor pool), or null when aboutSlug is null or no longer in the catalog. ownerId and meetingId are dropped.
	const notes = listed.value.map((note) => toView(note, deps));
// STEP 5: Sort newest createdAt first; ties by id so the order is stable.
	const sorted = [...notes].sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
// STEP 6: Return ok({ notes }). Read-only: timesUsed and lastUsedAt are NOT changed by viewing.
	return { ok: true, value: { notes: sorted } };
}

function toView(note: MemoryNote, deps: ListMemoryDeps): MemoryNoteView {
	const slug = note.aboutSlug;
	const profile = slug === null ? undefined : [...deps.catalog.core, ...deps.catalog.visitorPool].find((candidate) => candidate.slug === slug);
	return { id: note.id, kind: note.kind, aboutName: profile?.name ?? null, text: note.text, createdAt: note.createdAt };
}
