import { SeamErrorCodes, err, ok, type SeamErrorCode } from '$lib/core/seam';
import type {
	CallbackLookup,
	CallbackRecord,
	CompletedRoster,
	CompleteMeetingInput,
	CreateCallbackInput,
	DatabasePort,
	EnsureUserProfileInput,
	GetMeetingCountAfterDateInput,
	GetOwnedMeetingInput,
	MeetingParticipantSeed,
	MeetingRecord,
	ShareRecord,
	UpdateCallbackInput,
	UserProfile
} from './contract';
import {
	validateCallbackLookup,
	validateCallbackRecord,
	validateCompleteMeetingInput,
	validateCreateCallbackInput,
	validateEnsureUserProfileInput,
	validateGetMeetingCountAfterDateInput,
	validateGetOwnedMeetingInput,
	validateCompletedRosters,
	validateRosterHistoryInput,
	validateMeetingParticipant,
	validateMeetingParticipantSeed,
	validateAppendShareInput,
	validateCreateMeetingInput,
	validateMeetingRecord,
	validateShareRecord,
	validateUpdateCallbackInput,
	validateUserProfile
} from './contract';
import type { MeetingParticipant } from '$lib/core/types';
import appendShareSample from './fixtures/appendShare.sample.json';
import createCallbackSample from './fixtures/createCallback.sample.json';
import createMeetingSample from './fixtures/createMeeting.sample.json';
import faultFixture from './fixtures/fault.json';
import getActiveCallbacksSample from './fixtures/getActiveCallbacks.sample.json';
import getHeavyMemorySample from './fixtures/getHeavyMemory.sample.json';
import getMeetingParticipantsSample from './fixtures/getMeetingParticipants.sample.json';
import getShareByIdSample from './fixtures/getShareById.sample.json';
import getUserByIdSample from './fixtures/getUserById.sample.json';

type DatabaseScenario = 'sample' | 'fault';

type DatabaseMethod =
	| 'getUserById'
	| 'createMeeting'
	| 'getOwnedMeeting'
	| 'appendShare'
	| 'saveMeetingParticipants'
	| 'getCompletedRosters'
	| 'getMeetingParticipants'
	| 'getHeavyMemory'
	| 'getShareById'
	| 'getMeetingShares'
	| 'createCallback'
	| 'getActiveCallbacks'
	| 'markCallbackReferenced'
	| 'completeMeeting'
	| 'updateCallback'
	| 'getMeetingCountAfterDate';

interface DatabaseMockOptions {
	scenarios?: Partial<Record<DatabaseMethod, DatabaseScenario>>;
	fixtures?: {
		getUserById?: UserProfile;
		createMeeting?: MeetingRecord;
		getOwnedMeeting?: MeetingRecord;
		appendShare?: ShareRecord;
		completedRosters?: CompletedRoster[];
		meetingParticipants?: MeetingParticipant[];
		getHeavyMemory?: ShareRecord[];
		getShareById?: ShareRecord;
		getMeetingShares?: ShareRecord[];
		createCallback?: CallbackRecord;
		getActiveCallbacks?: CallbackRecord[];
		markCallbackReferenced?: CallbackRecord;
		completeMeeting?: MeetingRecord;
		updateCallback?: CallbackRecord;
		getMeetingCountAfterDate?: number;
	};
}

function toSeamErrorCode(value: unknown): SeamErrorCode {
	if (typeof value !== 'string') return SeamErrorCodes.UNEXPECTED;
	if ((Object.values(SeamErrorCodes) as string[]).includes(value)) {
		return value as SeamErrorCode;
	}
	return SeamErrorCodes.UNEXPECTED;
}

function parseFaultFixture(): { code: SeamErrorCode; message: string; details?: Record<string, unknown> } {
	const fixture = faultFixture as Record<string, unknown>;
	return {
		code: toSeamErrorCode(fixture.code),
		message:
			typeof fixture.message === 'string' && fixture.message.trim().length > 0
				? fixture.message
				: 'Unknown database mock failure',
		details: typeof fixture.details === 'object' && fixture.details !== null
			? (fixture.details as Record<string, unknown>)
			: undefined
	};
}

export function createDatabaseMock(options: DatabaseMockOptions = {}): DatabasePort {
	const scenarios = options.scenarios ?? {};
	const fixtures = {
		getUserById: (options.fixtures?.getUserById ?? getUserByIdSample) as UserProfile,
		createMeeting: (options.fixtures?.createMeeting ?? createMeetingSample) as MeetingRecord,
		getOwnedMeeting: (options.fixtures?.getOwnedMeeting ??
			options.fixtures?.createMeeting ??
			createMeetingSample) as MeetingRecord,
		appendShare: (options.fixtures?.appendShare ?? appendShareSample) as ShareRecord,
		meetingParticipants: (options.fixtures?.meetingParticipants ??
			getMeetingParticipantsSample) as MeetingParticipant[],
		getHeavyMemory: (options.fixtures?.getHeavyMemory ?? getHeavyMemorySample) as ShareRecord[],
		getShareById: (options.fixtures?.getShareById ?? getShareByIdSample) as ShareRecord,
		getMeetingShares: (options.fixtures?.getMeetingShares ?? getHeavyMemorySample) as ShareRecord[],
		createCallback: (options.fixtures?.createCallback ?? createCallbackSample) as CallbackRecord,
		getActiveCallbacks: (options.fixtures?.getActiveCallbacks ?? getActiveCallbacksSample) as CallbackRecord[],
		markCallbackReferenced:
			(options.fixtures?.markCallbackReferenced ?? createCallbackSample) as CallbackRecord,
		completeMeeting: (options.fixtures?.completeMeeting ?? createMeetingSample) as MeetingRecord,
		updateCallback: (options.fixtures?.updateCallback ?? createCallbackSample) as CallbackRecord,
		getMeetingCountAfterDate: options.fixtures?.getMeetingCountAfterDate ?? 16
	};
	const fault = parseFaultFixture();

	return {
		async getUserById(userId) {
			if (typeof userId !== 'string' || userId.trim().length === 0) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid userId');
			}
			if (scenarios.getUserById === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!validateUserProfile(fixtures.getUserById)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates UserProfile');
			}
			return ok(fixtures.getUserById);
		},

		async ensureUserProfile(input: EnsureUserProfileInput) {
			if (!validateEnsureUserProfileInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid ensureUserProfile input');
			}
			if (scenarios.getUserById === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!validateUserProfile(fixtures.getUserById)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates UserProfile');
			}
			return ok(fixtures.getUserById);
		},

		async createMeeting(input) {
			if (!validateCreateMeetingInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid createMeeting input');
			}
			if (scenarios.createMeeting === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!validateMeetingRecord(fixtures.createMeeting)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates MeetingRecord');
			}
			return ok(fixtures.createMeeting);
		},

		async getOwnedMeeting(input: GetOwnedMeetingInput) {
			if (!validateGetOwnedMeetingInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid getOwnedMeeting input');
			}
			if (scenarios.getOwnedMeeting === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			const meeting = fixtures.getOwnedMeeting;
			if (!validateMeetingRecord(meeting)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates MeetingRecord');
			}
			if (meeting.id !== input.meetingId || meeting.userId !== input.userId) {
				return err(SeamErrorCodes.NOT_FOUND, 'Meeting not found');
			}
			return ok({ ...meeting });
		},

		async appendShare(input) {
			if (!validateAppendShareInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid appendShare input');
			}
			if (scenarios.appendShare === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!validateShareRecord(fixtures.appendShare)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates ShareRecord');
			}
			return ok(fixtures.appendShare);
		},

		async saveMeetingParticipants(input: { meetingId: string; participants: MeetingParticipantSeed[] }) {
			if (
				typeof input.meetingId !== 'string' ||
				input.meetingId.trim().length === 0 ||
				!Array.isArray(input.participants) ||
				!input.participants.every((participant) => validateMeetingParticipantSeed(participant))
			) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid saveMeetingParticipants input');
			}
			if (scenarios.saveMeetingParticipants === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!fixtures.meetingParticipants.every((participant) => validateMeetingParticipant(participant))) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates MeetingParticipant[]');
			}
			return ok(fixtures.meetingParticipants);
		},

		async getCompletedRosters(input) {
			if (!validateRosterHistoryInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid roster history input');
			}
			if (scenarios.getCompletedRosters === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			const history = options.fixtures?.completedRosters ?? [];
			if (!validateCompletedRosters(history, input)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Invalid completed rosters');
			}
			return ok(history);
		},

		async getMeetingParticipants(meetingId) {
			if (typeof meetingId !== 'string' || meetingId.trim().length === 0) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid meetingId');
			}
			if (scenarios.getMeetingParticipants === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!fixtures.meetingParticipants.every((participant) => validateMeetingParticipant(participant))) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates MeetingParticipant[]');
			}
			return ok(fixtures.meetingParticipants);
		},

		async getHeavyMemory(userId) {
			if (typeof userId !== 'string' || userId.trim().length === 0) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid userId');
			}
			if (scenarios.getHeavyMemory === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!fixtures.getHeavyMemory.every((record) => validateShareRecord(record))) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates ShareRecord[]');
			}
			return ok(fixtures.getHeavyMemory);
		},

		async getShareById(shareId) {
			if (typeof shareId !== 'string' || shareId.trim().length === 0) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid shareId');
			}
			if (scenarios.getShareById === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!validateShareRecord(fixtures.getShareById)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates ShareRecord');
			}
			return ok(fixtures.getShareById);
		},

		async getMeetingShares(meetingId) {
			if (typeof meetingId !== 'string' || meetingId.trim().length === 0) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid meetingId');
			}
			if (scenarios.getMeetingShares === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!fixtures.getMeetingShares.every((record) => validateShareRecord(record))) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates ShareRecord[]');
			}
			return ok(fixtures.getMeetingShares);
		},

		async updateMeetingPhase(meetingId) {
			if (typeof meetingId !== 'string' || meetingId.trim().length === 0) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid meetingId');
			}
			return ok(undefined);
		},

		async getMeetingPhase(meetingId) {
			if (typeof meetingId !== 'string' || meetingId.trim().length === 0) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid meetingId');
			}
			return ok(null);
		},

		async createCallback(input: CreateCallbackInput) {
			if (!validateCreateCallbackInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid createCallback input');
			}
			if (scenarios.createCallback === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!validateCallbackRecord(fixtures.createCallback)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates CallbackRecord');
			}
			return ok(fixtures.createCallback);
		},

		async getActiveCallbacks(input: CallbackLookup) {
			if (!validateCallbackLookup(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid getActiveCallbacks input');
			}
			if (scenarios.getActiveCallbacks === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!fixtures.getActiveCallbacks.every((record) => validateCallbackRecord(record))) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates CallbackRecord[]');
			}
			return ok(fixtures.getActiveCallbacks);
		},

		async markCallbackReferenced(callbackId: string) {
			if (typeof callbackId !== 'string' || callbackId.trim().length === 0) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid callbackId');
			}
			if (scenarios.markCallbackReferenced === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!validateCallbackRecord(fixtures.markCallbackReferenced)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates CallbackRecord');
			}
			return ok(fixtures.markCallbackReferenced);
		},

		async completeMeeting(input: CompleteMeetingInput) {
			if (!validateCompleteMeetingInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid completeMeeting input');
			}
			if (scenarios.completeMeeting === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!validateMeetingRecord(fixtures.completeMeeting)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates MeetingRecord');
			}
			return ok(fixtures.completeMeeting);
		},

		async updateCallback(input: UpdateCallbackInput) {
			if (!validateUpdateCallbackInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid updateCallback input');
			}
			if (scenarios.updateCallback === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			if (!validateCallbackRecord(fixtures.updateCallback)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates CallbackRecord');
			}
			return ok(fixtures.updateCallback);
		},

		async getMeetingCountAfterDate(input: GetMeetingCountAfterDateInput) {
			if (!validateGetMeetingCountAfterDateInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid getMeetingCountAfterDate input');
			}
			if (scenarios.getMeetingCountAfterDate === 'fault') {
				return err(fault.code, fault.message, fault.details);
			}
			const count = fixtures.getMeetingCountAfterDate;
			if (!Number.isInteger(count) || count < 0) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Fixture violates meeting count');
			}
			return ok(count);
		}
	};
}
