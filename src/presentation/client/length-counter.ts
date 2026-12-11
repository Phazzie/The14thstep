// FILE: src/presentation/client/length-counter.ts
// LAYER: 4 - Presentation
// PURPOSE: Write the length counter line the browser shows under a text box (added 2026-12-11, AUDIT X1).
// ALLOWED IMPORTS: src/contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: InputLimitsCopyConfig (from a server load), the box's current text, its limit
// OUTPUTS: lengthOf(text), counterLine(copy, text, max), isOverLimit(text, max)
// STATUS: TRANSLATED
// NOTE: Advisory only. Nothing here blocks sending: the server checks the length and, before that, listens for safety in whatever was written.

import type { InputLimitsCopyConfig } from '../../contracts/config';

// SIGNATURE: lengthOf(text: string): number
// STEP 1: Count as the server's validators do: line endings as '\n', ends trimmed, UTF-16 code units (String.length).
export function lengthOf(text: string): number {
	return text.replace(/\r\n?/g, '\n').trim().length;
}

// SIGNATURE: counterLine(copy: InputLimitsCopyConfig, text: string, max: number): string
// STEP 2: Fill counterTemplate: usedToken -> lengthOf(text), maxToken -> max. Each token appears once (content-validator checks it at boot).
export function counterLine(copy: InputLimitsCopyConfig, text: string, max: number): string {
	return copy.counterTemplate.split(copy.usedToken).join(String(lengthOf(text))).split(copy.maxToken).join(String(max));
}

// SIGNATURE: isOverLimit(text: string, max: number): boolean
// STEP 3: True when the counted length is above max; the page then shows copy.overLimitLine beside the box.
export function isOverLimit(text: string, max: number): boolean {
	return lengthOf(text) > max;
}
