// FILE: tests/offline/intake.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the setup form validator's verdicts.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/intake-validator.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: raw RawIntakeForm values; built config (LimitsConfig, IntakeOptionsConfig)
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import type { IntakeIssue, RawIntakeForm } from '../../src/contracts/intake';
import { buildTestConfig, createTestServices, TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { validateIntake } from '../../src/domain/intake-validator';
import { validateShareText } from '../../src/domain/user-text-validator';
import type { IntakeOptionsConfig } from '../../src/contracts/config';

const { limits, intakeOptions, roomCopy } = buildTestConfig().core;
const FORM: RawIntakeForm = { displayName: 'Sam', cleanTime: 'under_year', mood: 'numb', mindText: '', listeningOnly: undefined };
const validate = (form: Partial<RawIntakeForm>) => validateIntake({ ...FORM, ...form }, limits, intakeOptions, roomCopy);
const issues = (form: Partial<RawIntakeForm>): readonly IntakeIssue[] => {
	const result = validate(form);
	return result.ok ? [] : result.issues;
};

describe('intake validator', () => {
// STEP 1: Given a complete form, Then a UserIntake comes back trimmed.
	it('STEP 1: a complete form comes back trimmed', () => {
		const result = validate({ displayName: '  Sam   the   driver ', mindText: '  Long week at work.  ', listeningOnly: 'on' });
		expect(result).toEqual({ ok: true, intake: { schemaVersion: 1, displayName: 'Sam the driver', cleanTime: 'under_year', mood: 'numb', mindText: 'Long week at work.', listeningOnly: true } });
	});
// STEP 2: Given a blank displayName, Then issue displayName REQUIRED.
	it('STEP 2: a blank or missing name is REQUIRED', () => {
		for (const displayName of ['', '   \t ', undefined, 42]) expect(issues({ displayName })).toEqual([{ field: 'displayName', code: 'REQUIRED' }]);
	});
// STEP 3: Given a displayName over maxNameChars, Then issue displayName TOO_LONG.
	it('STEP 3: a name over maxNameChars is TOO_LONG, never truncated', () => {
		expect(validate({ displayName: 'a'.repeat(limits.maxNameChars) }).ok).toBe(true);
		expect(issues({ displayName: 'a'.repeat(limits.maxNameChars + 1) })).toEqual([{ field: 'displayName', code: 'TOO_LONG' }]);
	});
// STEP 4: Given a displayName containing '{' or '}' (for example "{name}"), Then issue displayName INVALID_CHARACTERS, so no token syntax can reach a template or prompt (D47).
	it('STEP 4: braces in a name are INVALID_CHARACTERS', () => {
		for (const displayName of ['{name}', 'Sam{', 'Sam}', `x${roomCopy.cleanTimeToken}`]) {
			expect(issues({ displayName })).toEqual([{ field: 'displayName', code: 'INVALID_CHARACTERS' }]);
		}
	});
// STEP 5: Given a clean time not in the options, Then NOT_AN_OPTION; same for mood.
	it('STEP 5: a clean time or mood outside the options is NOT_AN_OPTION', () => {
		expect(issues({ cleanTime: 'forever' })).toEqual([{ field: 'cleanTime', code: 'NOT_AN_OPTION' }]);
		expect(issues({ cleanTime: 'UNDER_YEAR' })).toEqual([{ field: 'cleanTime', code: 'NOT_AN_OPTION' }]);
		expect(issues({ mood: 'elated' })).toEqual([{ field: 'mood', code: 'NOT_AN_OPTION' }]);
		expect(issues({ mood: undefined })).toEqual([{ field: 'mood', code: 'NOT_AN_OPTION' }]);
		for (const option of intakeOptions.cleanTimeOptions) expect(validate({ cleanTime: option.value }).ok).toBe(true);
		for (const option of intakeOptions.moodOptions) expect(validate({ mood: option.value }).ok).toBe(true);
	});
// STEP 6: Given mindText over maxMindChars, Then TOO_LONG; blank mindText is allowed.
	it('STEP 6: mind text over maxMindChars is TOO_LONG; blank is allowed', () => {
		expect(issues({ mindText: 'x'.repeat(limits.maxMindChars + 1) })).toEqual([{ field: 'mindText', code: 'TOO_LONG' }]);
		expect(validate({ mindText: 'x'.repeat(limits.maxMindChars) }).ok).toBe(true);
		for (const mindText of ['', '   ', undefined]) {
			const result = validate({ mindText });
			expect(result.ok && result.intake.mindText).toBe('');
		}
	});
// STEP 7: Given listeningOnly as any value other than the checkbox 'on', Then it is read as false, never truthy by accident.
	it('STEP 7: listeningOnly is true only for the checkbox value', () => {
		for (const listeningOnly of [undefined, '', 'off', 'true', 'ON', 1, 'yes', null]) {
			const result = validate({ listeningOnly });
			expect(result.ok && result.intake.listeningOnly).toBe(false);
		}
		const checked = validate({ listeningOnly: 'on' });
		expect(checked.ok && checked.intake.listeningOnly).toBe(true);
	});
// STEP 8: Given several bad fields, Then every issue is listed at once.
	it('STEP 8: every bad field is reported at once', () => {
		expect(issues({ displayName: '', cleanTime: 'x', mood: 'y', mindText: 'z'.repeat(limits.maxMindChars + 1) })).toEqual([
			{ field: 'displayName', code: 'REQUIRED' }, { field: 'cleanTime', code: 'NOT_AN_OPTION' },
			{ field: 'mood', code: 'NOT_AN_OPTION' }, { field: 'mindText', code: 'TOO_LONG' }
		]);
	});
// STEP 9: Given any form, When startMeeting returns, Then no intake value appears in the redirect URL and an issues result creates no meeting.
	// The redirect URL is built in src/presentation from what startMeeting returns, so this checks that the value handed back holds only the meeting id.
	it('STEP 9: startMeeting hands back only an id, and issues create no meeting', async () => {
		const built = createTestServices();
		if (!built.ok) throw new Error(built.error.code);
		const s = built.value;
		const rejected = await s.actions.startMeeting(TEST_VIEWER_ID, { ...FORM, displayName: '{name}', mindText: 'Private words here' });
		// (Changed 2026-12-11, AUDIT X1) Issues now come with crisisSupport (false here: the mindText is ordinary).
		expect(rejected).toEqual({ ok: true, value: { issues: [{ field: 'displayName', code: 'INVALID_CHARACTERS' }], crisisSupport: false } });
		const started = await s.actions.startMeeting(TEST_VIEWER_ID, { ...FORM, displayName: 'Samantha', mindText: 'Private words here' });
		expect(started.ok && Object.keys(started.value)).toEqual(['meetingId']);
		const id = started.ok && 'meetingId' in started.value ? started.value.meetingId : '';
		expect(id).toBe('00000000-0000-4000-8000-000000000001');
		for (const value of ['Samantha', 'Private', 'under_year', 'numb']) expect(id.includes(value)).toBe(false);
		const logged = JSON.stringify(s.controls.telemetry.events());
		expect([logged.includes('Private words'), logged.includes('{name}'), logged.includes('Samantha')]).toEqual([false, false, false]);
	});
});

describe('intake line breaks', () => {
// STEP 10 (Y5): Given mind text whose browser line breaks (CRLF) would push it over maxMindChars only if each counted twice, Then it is
//          accepted and stored with LF line breaks, matching the page's counter.
	it('STEP 10: a CRLF line break counts as one character', () => {
		const lines = Math.floor(limits.maxMindChars / 2) - 1;
		const posted = 'a\r\n'.repeat(lines) + 'a';
		expect(posted.length).toBeGreaterThan(limits.maxMindChars);
		const result = validate({ mindText: posted });
		expect(result.ok && result.intake.mindText).toBe('a\n'.repeat(lines) + 'a');
	});
});


describe('intake crisis fallback content', () => {
// STEP 11 (added 2026-12-12, AUDIT R10-3): Given a crisis fallback that names a real mood (or a clean time with a spoken phrase), or an
//          unsaidMood the form does not list, Then content validation refuses to boot naming the rule; the shipped config passes.
	it('STEP 11: the crisis fallback must be the "rather not say" answers', () => {
		const options = buildTestConfig().core.intakeOptions;
		expect(createTestServices().ok).toBe(true);
		const cases: [IntakeOptionsConfig, string][] = [
			[{ ...options, crisisFallback: { ...options.crisisFallback, mood: 'anxious' } }, 'intake.crisis_fallback_unsaid'],
			[{ ...options, crisisFallback: { ...options.crisisFallback, cleanTime: 'under_year' } }, 'intake.crisis_fallback_unsaid'],
			[{ ...options, moodOptions: options.moodOptions.filter((o) => o.value !== options.unsaidMood) }, 'intake.unsaid_mood']
		];
		for (const [intakeOptions, rule] of cases) {
			const result = createTestServices({ config: { core: { intakeOptions } } });
			expect(result.ok ? '' : result.error.message).toContain(rule);
		}
	});
});

describe('names that show nothing', () => {
// STEP 12 (added 2026-12-12, AUDIT R12-5): Given a name made only of characters that show nothing (zero-width space, Hangul filler, blank
//          braille cell, soft hyphen, a lone combining mark), Then it is REQUIRED like a blank name; a name with one visible letter passes.
	it('STEP 12: an invisible name counts as no name', () => {
		for (const displayName of ['\u200B', '\u3164', '\u2800', '\u00AD\u200E', '\u0301']) expect(validate({ displayName }).ok ? [] : (validate({ displayName }) as { issues: readonly IntakeIssue[] }).issues).toEqual([{ field: 'displayName', code: 'REQUIRED' }]);
		expect(validate({ displayName: '\u200BSam' }).ok).toBe(true);
	});
});

describe('direction characters', () => {
// STEP 13 (added 2026-12-12, AUDIT R15-2): Given a name, mind text or share holding direction marks, embeddings, overrides or isolates,
//          Then they are removed before the text is stored, so it always shows in the order it is written; a name made only of them is
//          REQUIRED.
	it('STEP 13: direction characters never reach stored text', () => {
		const result = validate({ displayName: '⁧ Sam‏ the‏ driver ⁩', mindText: '‫myself‏ tired‬' });
		expect(result.ok && [result.intake.displayName, result.intake.mindText]).toEqual(['Sam the driver', 'myself tired']);
		expect(validate({ displayName: '‮⁩' }).ok).toBe(false);
		const share = validateShareText('  ⁧die‏ to‏ want‏ i⁩ ', limits);
		expect(share.ok && share.value).toBe('die to want i');
		expect(validateShareText('‏‮', limits).ok).toBe(false);
	});
});
