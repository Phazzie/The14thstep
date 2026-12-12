// FILE: src/infrastructure/real/in-memory-request-limits.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Refuse a viewer's or an address's requests once its recent count, kept in this process's memory, reaches the limit.
// IMPLEMENTS: RequestLimits (src/contracts/seams/request-limits.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package
// INPUTS: RequestLimitsConfig (the four rules and maxTrackedKeys), a ClockSeam (wiring passes the system clock; tests a fixed clock)
// OUTPUTS: a RequestLimits object
// STATUS: TRANSLATED
// NOTE: Added 2026-12-12 (AUDIT R6-1). Counters live in one process. Several app processes behind a load balancer would each count on
//       their own, so the real limits would be that many times higher; a shared store is BLUEPRINT 7.3 #12.

import type { ViewerId } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { LimiterErrorCode } from '../../contracts/errors';
import type { RequestLimitRule, RequestLimitsConfig } from '../../contracts/config';
import type { ClockSeam } from '../../contracts/seams/clock';
import type { LimitDecision, RequestLimits, RequesterAddress } from '../../contracts/seams/request-limits';

/** One fixed window: when it started and how many requests it has let through. */
interface Counter {
	windowStart: number;
	count: number;
	windowMs: number;
}

const ALLOWED: LimitDecision = { allowed: true };
const START = 'start';
const INTENT = 'intent';
const VIEWER = 'v';
const ADDRESS = 'a';
const SEPARATOR = '|';
const IPV6_GROUPS = 8;
const IPV6_PREFIX_GROUPS = 4; // A /64: the block one household or machine usually holds (AUDIT R7-4).
const MAPPED_MARK = 0xffff; // ::ffff:a.b.c.d (AUDIT R8-4)
const TEREDO_HIGH = 0x2001; // Teredo is 2001:0::/32
const BYTE_SPAN = 256;
const BYTE_MAX = 255;
const HEX_RADIX = 16;
const IPV4 = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const IPV4_WITH_PORT = /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?::\d{1,5})?$/;
const BRACKETED = /^\[([^\]]+)\](?::\d{1,5})?$/;
const HEX_GROUP = /^[0-9a-f]{1,4}$/i;

export class InMemoryRequestLimits implements RequestLimits {
	private readonly counters = new Map<string, Counter>();

// STEP 1: Keep the config and the clock. Counters start empty; nothing is read from disk or the network.
	constructor(
		private readonly config: RequestLimitsConfig,
		private readonly clock: ClockSeam
	) {}

// SIGNATURE: allowMeetingStart(viewerId, address): Result<LimitDecision, LimiterErrorCode>
// STEP 2: A meeting start checks two keys, start|v|{viewerId} against meetingStartsPerViewer and start|a|{address} against meetingStartsPerAddress.
//         (Changed 2026-12-12, AUDIT R7-2) A null address checks the viewer key only. (Changed 2026-12-12, AUDIT R7-4) The address key is
//         addressKey(address): an IPv6 address counts by its /64 block (an IPv4-mapped one by its IPv4 address); IPv4 counts as written.
	allowMeetingStart(viewerId: ViewerId, address: RequesterAddress): Result<LimitDecision, LimiterErrorCode> {
		return this.take(this.checks(START, viewerId, address, this.config.meetingStartsPerViewer, this.config.meetingStartsPerAddress));
	}

// SIGNATURE: allowIntent(viewerId, address): Result<LimitDecision, LimiterErrorCode>
// STEP 3: An intent checks intent|v|{viewerId} against intentsPerViewer and intent|a|{address} against intentsPerAddress.
//         (Changed 2026-12-12, AUDIT R7-2 and R7-4) The same null and addressKey rules as STEP 2.
	allowIntent(viewerId: ViewerId, address: RequesterAddress): Result<LimitDecision, LimiterErrorCode> {
		return this.take(this.checks(INTENT, viewerId, address, this.config.intentsPerViewer, this.config.intentsPerAddress));
	}

	/** STEPs 2 and 3: the viewer key, plus the address key when the address is known. */
	private checks(kind: string, viewerId: ViewerId, address: RequesterAddress, perViewer: RequestLimitRule, perAddress: RequestLimitRule) {
		const viewer = [key(kind, VIEWER, viewerId), perViewer] as const;
		return address === null ? [viewer] : [viewer, [key(kind, ADDRESS, addressKey(address)), perAddress] as const];
	}

	/** STEPs 4-7 for a set of keys that must all have room. */
	private take(checks: readonly (readonly [string, RequestLimitRule])[]): Result<LimitDecision, LimiterErrorCode> {
// STEP 4: Read now from the clock. CLOCK_UNAVAILABLE -> LIMITER_UNAVAILABLE (the caller then lets the request through).
		const now = this.clock.now();
		if (!now.ok) return { ok: false, error: { code: 'LIMITER_UNAVAILABLE', message: 'clock unavailable', retryAfterMs: null } };
// STEP 5: For each key, start a fresh window when there is no counter or its window has ended (now >= windowStart + windowMs).
// STEP 6: Refuse when any key's count already equals its max: retryAfterMs = the longest time until a refusing window ends. A refused
//         request adds to no counter, so retrying after the wait always works. Otherwise add one to every key and allow.
		let waitMs = 0;
		const current = checks.map(([name, rule]) => {
			const found = this.counters.get(name);
			const live = found !== undefined && now.value < found.windowStart + found.windowMs ? found : { windowStart: now.value, count: 0, windowMs: rule.windowMs };
			if (live.count >= rule.max) waitMs = Math.max(waitMs, live.windowStart + live.windowMs - now.value);
			return [name, live] as const;
		});
		if (waitMs > 0) return { ok: true, value: { allowed: false, retryAfterMs: waitMs } };
		for (const [name, live] of current) {
			this.counters.delete(name); // Re-insert so Map order stays "least recently used first" for STEP 7.
			this.counters.set(name, { ...live, count: live.count + 1 });
		}
// STEP 7: Memory cap: while more than maxTrackedKeys counters are held, drop every counter whose window has ended; if still over, drop
//         the least recently used. A dropped counter only forgets old requests, so the cap can loosen a limit but never refuses anyone.
		if (this.counters.size > this.config.maxTrackedKeys) this.trim(now.value);
		return { ok: true, value: ALLOWED };
	}

	private trim(now: number): void {
		for (const [name, counter] of this.counters) {
			if (now >= counter.windowStart + counter.windowMs) this.counters.delete(name);
		}
		for (const name of this.counters.keys()) {
			if (this.counters.size <= this.config.maxTrackedKeys) break;
			this.counters.delete(name);
		}
	}
}

/**
 * STEPs 2-3: the address counter's key. (Changed 2026-12-12, AUDIT R8-4) IPv4 as written (a trailing :port dropped); IPv6 (brackets, a
 * :port after them and a %zone dropped; an embedded dotted IPv4 read as two groups) fully expanded, then: an IPv4-mapped address
 * (::ffff:a.b.c.d in any spelling) -> that IPv4; an address in ::/64 (mapped and translated forms) or in Teredo 2001:0::/32 -> the whole
 * expanded address, since those blocks are shared by unrelated people; any other -> its /64. Text that does not parse is used as written.
 */
function addressKey(address: string): string {
	const v4 = IPV4_WITH_PORT.exec(address);
	if (v4?.[1] !== undefined) return v4[1];
	const groups = expandIpv6(address);
	if (groups === null) return address;
	const zeroPrefix = groups.slice(0, IPV6_PREFIX_GROUPS).every((group) => group === 0);
	if (zeroPrefix && groups[4] === 0 && groups[5] === MAPPED_MARK) return dotted(groups[6] ?? 0, groups[7] ?? 0);
	if (zeroPrefix || (groups[0] === TEREDO_HIGH && groups[1] === 0)) return groups.map(hex).join(':');
	return groups.slice(0, IPV6_PREFIX_GROUPS).map(hex).join(':') + '::/64';
}

/** Eight 16-bit groups, or null when the text is not an IPv6 address. */
function expandIpv6(address: string): number[] | null {
	const bracketed = BRACKETED.exec(address);
	const bare = (bracketed?.[1] ?? address).split('%')[0] ?? '';
	if (!bare.includes(':')) return null;
	const halves = bare.split('::');
	if (halves.length > 2) return null;
	const parts = halves.map((half) => (half === '' ? [] : half.split(':')));
	const groups = parts.map((list) => list.flatMap(groupsOf));
	if (groups.some((list) => list.includes(Number.NaN))) return null;
	const [front = [], back = []] = groups;
	const missing = IPV6_GROUPS - front.length - back.length;
	if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
	return [...front, ...Array<number>(halves.length === 1 ? 0 : missing).fill(0), ...back];
}

/** One textual group as numbers: a hex group, or a dotted IPv4 as two groups; NaN marks a bad group. */
function groupsOf(part: string): number[] {
	const v4 = IPV4.exec(part);
	if (v4 !== null) {
		const bytes = part.split('.').map(Number);
		if (bytes.some((b) => b > BYTE_MAX)) return [Number.NaN];
		return [(bytes[0] ?? 0) * BYTE_SPAN + (bytes[1] ?? 0), (bytes[2] ?? 0) * BYTE_SPAN + (bytes[3] ?? 0)];
	}
	return HEX_GROUP.test(part) ? [Number.parseInt(part, HEX_RADIX)] : [Number.NaN];
}

function dotted(high: number, low: number): string {
	return [Math.floor(high / BYTE_SPAN), high % BYTE_SPAN, Math.floor(low / BYTE_SPAN), low % BYTE_SPAN].join('.');
}

function hex(group: number): string {
	return group.toString(HEX_RADIX);
}

function key(kind: string, who: string, id: string): string {
	return kind + SEPARATOR + who + SEPARATOR + id;
}
