// FILE: src/contracts/result.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the one result envelope every seam method or workflow returns instead of throwing.
// ALLOWED IMPORTS: none
// FORBIDDEN IMPORTS: every package and every other layer
// INPUTS: none (type definitions only)
// OUTPUTS: Result<T, E>, Failure<E>
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

/** Every seam and workflow returns this. Nothing crossing a boundary may throw or swallow a failure. */
export type Result<T, E extends string> =
	| { ok: true; value: T }
	| { ok: false; error: Failure<E> };

export interface Failure<E extends string> {
	code: E; // One exact uppercase code from errors.ts. Never free text. Presentation maps codes to copy.
	message: string; // Developer-facing detail for logs only. Never shown to the user verbatim. Never contains user text, prompts, or secrets. May be ''.
	retryAfterMs: number | null; // Milliseconds >= 0 the caller should wait before retrying the same request. null = do not retry automatically. 0 = retry now.
}
