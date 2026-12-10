// FILE: src/contracts/index.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Re-export every contract type from one import path so inner layers never reach into individual files.
// ALLOWED IMPORTS: ./* within src/contracts only
// FORBIDDEN IMPORTS: every package; every other layer
// INPUTS: none
// OUTPUTS: every exported type in src/contracts
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

export type * from './result';
export type * from './ids';
export type * from './errors';
export type * from './character';
export type * from './intake';
export type * from './beat';
export type * from './safety';
export type * from './quality';
export type * from './transcript';
export type * from './meeting';
export type * from './memory';
export type * from './prompt';
export type * from './intents';
export type * from './snapshot';
export type * from './config';
export type * from './workflows';
export type * from './seams/meeting-store';
export type * from './seams/memory-store';
export type * from './seams/ai';
export type * from './seams/clock';
export type * from './seams/random';
export type * from './seams/identity';
export type * from './seams/broadcast';
export type * from './seams/telemetry';
export type * from './boot';
export type * from './test-controls';
