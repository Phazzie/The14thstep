// FILE: tools/count-executable-lines.ts
// LAYER: Tooling
// PURPOSE: Enforce the 250-executable-line ceiling for every file.
// ALLOWED IMPORTS: node:fs, node:path, typescript (compiler API for comment-aware tokenizing)
// FORBIDDEN IMPORTS: every src/ file as a module
// INPUTS: the file tree under src/, tests/ and tools/; the repo-root tracker.json
// OUTPUTS: tracker.json with refreshed executableLines; exit code 1 when any file is over 250 executable lines
// STATUS: TRANSLATED

// Usage: node tools/count-executable-lines.ts [root]   (root defaults to the current directory)
// typeLines counts lines that belong only to pure type declarations (type, interface, import type, export type, declare);
// they are kept apart from executableLines and do not count toward the ceiling.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

interface Count { executableLines: number; typeLines: number; stepComments: number }
interface FileRow { kind: 'file'; path: string; layer: string; status: string; executableLines: number; typeLines: number; stepComments: number; purpose: string }
type Row = FileRow | { kind: string; path?: string };
interface Tracker { rows: Row[]; [key: string]: unknown }

const CEILING = 250;
const SPLIT_SIGNAL = 200;
const root = path.resolve(process.argv[2] ?? process.cwd());
const blank = (s: string): string => s.replace(/[^\n]/g, ' ');
const STEP_LINE = /^[ \t]*(?:\/\/|--|\*|<!--)?[ \t]*STEP \d+(?: \([^)\n]*\))?:/gm; // also `STEP 2 (C3):`

// STEP 1: List every .ts, .js, .svelte and .sql file in src/, tests/ and tools/, plus svelte.config.js.
const walk = (dir: string): string[] =>
	!existsSync(path.join(root, dir))
		? []
		: readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) =>
				e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(`${dir}/${e.name}`)) : [`${dir}/${e.name}`]
			);
const listed = ['src', 'tests', 'tools'].flatMap(walk).filter((rel) => /\.(ts|js|svelte|sql)$/.test(rel));
if (existsSync(path.join(root, 'svelte.config.js'))) listed.push('svelte.config.js');
listed.sort();

// STEP 2: Strip comments (line, block, SQL -- and Svelte/HTML comments), blank lines and lines holding only braces or brackets; count what remains as executable lines.
// Comments never become tokens of the syntax tree, so walking its leaf tokens strips them exactly (strings and templates included).
// "Only braces or brackets" also covers ( ) ; , so a closing line such as `});` does not count.
const PUNCTUATION = new Set([
	ts.SyntaxKind.OpenBraceToken, ts.SyntaxKind.CloseBraceToken, ts.SyntaxKind.OpenBracketToken, ts.SyntaxKind.CloseBracketToken,
	ts.SyntaxKind.OpenParenToken, ts.SyntaxKind.CloseParenToken, ts.SyntaxKind.SemicolonToken, ts.SyntaxKind.CommaToken,
]);
const isTypeDeclaration = (n: ts.Node): boolean => {
	if (ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n)) return true;
	if (ts.isImportDeclaration(n)) {
		const c = n.importClause;
		const named = c?.namedBindings;
		return !!c && (c.isTypeOnly || (!c.name && !!named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly)));
	}
	if (ts.isExportDeclaration(n)) return n.isTypeOnly || (!n.moduleSpecifier && !!n.exportClause && ts.isNamedExports(n.exportClause) && n.exportClause.elements.length === 0);
	return ts.canHaveModifiers(n) && !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword);
};
// Adds the 0-based line numbers (shifted by lineOffset) that hold a non-punctuation token to exec or types.
const scanScript = (text: string, js: boolean, lineOffset: number, exec: Set<number>, types: Set<number>): void => {
	const sf = ts.createSourceFile('scan.ts', text, ts.ScriptTarget.Latest, true, js ? ts.ScriptKind.JS : ts.ScriptKind.TS);
	const walkTokens = (n: ts.Node, inType: boolean): void => {
		if (n.kind >= ts.SyntaxKind.FirstJSDocNode && n.kind <= ts.SyntaxKind.LastJSDocNode) return;
		const children = n.getChildren(sf);
		const typeHere = inType || isTypeDeclaration(n);
		for (const child of children) walkTokens(child, typeHere);
		if (children.length > 0 || n.kind === ts.SyntaxKind.EndOfFileToken || PUNCTUATION.has(n.kind) || n.getStart(sf) >= n.getEnd()) return;
		const first = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
		const last = sf.getLineAndCharacterOfPosition(n.getEnd() - 1).line;
		for (let line = first; line <= last; line += 1) (typeHere ? types : exec).add(line + lineOffset);
	};
	walkTokens(sf, false);
};
const BRACKETS_ONLY = /^[\s{}[\]();,]*$/;
const countSql = (text: string, exec: Set<number>): void => {
	text.replace(/\/\*[\s\S]*?\*\//g, blank).split('\n').forEach((line, i) => {
		if (!BRACKETS_ONLY.test(line.replace(/--.*$/, ''))) exec.add(i);
	});
};

// STEP 3: For .svelte files count only the script block and template logic, not plain markup text.
// Template logic is any markup line holding a { } expression or block ({#if}, {:else}, {/each}, {@html}, attr={value}).
const countSvelte = (text: string, exec: Set<number>, types: Set<number>): void => {
	const masked = text.replace(/<!--[\s\S]*?-->/g, blank);
	let markup = masked.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, blank);
	for (const m of masked.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/g)) {
		const start = (m.index ?? 0) + (m[1] ?? '').length;
		scanScript(m[2] ?? '', false, masked.slice(0, start).split('\n').length - 1, exec, types);
		markup = markup.slice(0, m.index ?? 0) + blank(m[0]) + markup.slice((m.index ?? 0) + m[0].length);
	}
	markup.split('\n').forEach((line, i) => {
		if (/\{[^}]*\}|\{[#:/@]/.test(line)) exec.add(i);
	});
};
const countFile = (rel: string): Count => {
	const text = readFileSync(path.join(root, rel), 'utf8');
	const [exec, types] = [new Set<number>(), new Set<number>()];
	if (rel.endsWith('.sql')) countSql(text, exec);
	else if (rel.endsWith('.svelte')) countSvelte(text, exec, types);
	else scanScript(text, rel.endsWith('.js'), 0, exec, types);
	// A line with both kinds of token is executable.
	const typeOnly = [...types].filter((line) => !exec.has(line)).length;
	return { executableLines: exec.size, typeLines: typeOnly, stepComments: text.match(STEP_LINE)?.length ?? 0 };
};
const counts = new Map(listed.map((rel) => [rel, countFile(rel)]));

// STEP 4: Read tracker.json; for each tracked file set executableLines to the count; add any new file with status skeleton and flag files missing from disk.
// typeLines and stepComments are refreshed with it; status and purpose of a tracked row are never touched.
const trackerPath = path.join(root, 'tracker.json');
const tracker = JSON.parse(readFileSync(trackerPath, 'utf8')) as Tracker;
const isFileRow = (r: Row): r is FileRow => r.kind === 'file';
const layerOf = (rel: string): string => {
	if (rel === 'src/app.d.ts') return 'contracts';
	if (rel === 'svelte.config.js') return 'wiring';
	const m = /^(?:src\/(?:infrastructure\/)?([a-z]+)|(tests)\/([a-z]+)|(tools))\//.exec(rel);
	return m?.[1] ?? m?.[4] ?? (m?.[2] ? `tests-${m[3] ?? ''}` : 'other');
};
const purposeOf = (rel: string): string =>
	/^[ \t]*(?:\/\/|--|\*|<!--)?[ \t]*PURPOSE:[ \t]*(.*)$/m.exec(readFileSync(path.join(root, rel), 'utf8'))?.[1]?.trim() ?? '';
const tracked = new Set(tracker.rows.filter(isFileRow).map((r) => r.path));
for (const row of tracker.rows.filter(isFileRow)) {
	const count = counts.get(row.path);
	if (count) Object.assign(row, count);
	else if (!existsSync(path.join(root, row.path))) console.log(`MISSING ${row.path}: tracked in tracker.json but not on disk`);
}
for (const rel of listed.filter((p) => !tracked.has(p))) {
	const row: FileRow = { kind: 'file', path: rel, layer: layerOf(rel), status: 'skeleton', ...(counts.get(rel) as Count), purpose: purposeOf(rel) };
	// Insert after the last file row that sorts before it, so file rows stay in path order.
	let at = tracker.rows.findIndex(isFileRow);
	tracker.rows.forEach((r, i) => {
		if (isFileRow(r) && r.path < rel) at = i + 1;
	});
	tracker.rows.splice(Math.max(at, 0), 0, row);
	console.log(`NEW ${rel}: added to tracker.json with status skeleton`);
}

// STEP 5: Mark a file over 200 lines with warning split_signal and over 250 with error over_ceiling.
const fileRows = tracker.rows.filter(isFileRow);
const over = fileRows.filter((r) => r.executableLines > CEILING);
for (const r of fileRows.filter((x) => x.executableLines > SPLIT_SIGNAL))
	console.log(r.executableLines > CEILING
		? `${r.path}:1 error over_ceiling ${r.executableLines} executable lines (ceiling ${CEILING})`
		: `${r.path}:1 warning split_signal ${r.executableLines} executable lines (split signal at ${SPLIT_SIGNAL})`);

// STEP 6: Write tracker.json back with a refreshed updatedAt and per-layer totals, keeping key order stable so diffs stay small. Never change a file's status field; that moves only by hand with its STATUS line.
// The tracker's existing timestamp key is generatedAt, so that key is the one refreshed (no second timestamp key is added).
// Per-layer totals go in a top-level "totals" object placed right after the timestamp; rows keep their order and key order.
const totals: Record<string, { files: number; executableLines: number; typeLines: number }> = {};
for (const r of [...fileRows].sort((a, b) => a.layer.localeCompare(b.layer))) {
	const t = (totals[r.layer] ??= { files: 0, executableLines: 0, typeLines: 0 });
	[t.files, t.executableLines, t.typeLines] = [t.files + 1, t.executableLines + r.executableLines, t.typeLines + r.typeLines];
}
const stamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const out: Record<string, unknown> = {};
for (const [key, value] of Object.entries(tracker)) {
	if (key === 'totals') continue;
	const isStamp = key === 'generatedAt' || key === 'updatedAt';
	out[key] = isStamp ? stamp : value;
	if (isStamp) out.totals = totals;
}
if (!('totals' in out)) out.totals = totals;
writeFileSync(trackerPath, JSON.stringify(out, null, 1));

// STEP 7: Print a table of the ten largest files; exit 1 if any file is over 250.
const largest = [...fileRows].sort((a, b) => b.executableLines - a.executableLines || a.path.localeCompare(b.path)).slice(0, 10);
console.log(`\n${'executable'.padStart(10)} ${'type'.padStart(5)}  file`);
for (const r of largest) console.log(`${String(r.executableLines).padStart(10)} ${String(r.typeLines).padStart(5)}  ${r.path}`);
console.log(`\ncount-executable-lines: ${counts.size} files counted, ${over.length} over the ${CEILING}-line ceiling; tracker.json updated`);
process.exit(over.length > 0 ? 1 : 0);
