// FILE: tools/check-boundaries.ts
// LAYER: Tooling
// PURPOSE: Fail the build on any boundary rule from AGENTS.md.
// ALLOWED IMPORTS: node:fs, node:path, node:child_process (read-only `git show` for STEP 10), typescript (compiler API for parsing)
// FORBIDDEN IMPORTS: every src/ file as a module (it reads them as text and syntax trees only)
// INPUTS: the file tree under src/, tests/ and tools/
// OUTPUTS: exit code 0 when clean; 1 with one line per violation (file:line rule-id message)
// STATUS: TRANSLATED

// Usage: node tools/check-boundaries.ts [root] [--skeleton-repo <dir>]
//   root defaults to the current directory; --skeleton-repo names the git checkout that holds the `skeleton` tag (default: root).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

type Layer = 'contracts' | 'domain' | 'application' | 'fakes' | 'real' | 'presentation' | 'wiring' | 'tests' | 'tools' | 'other';
interface Block { sf: ts.SourceFile; lineOffset: number }
interface ImportRef { spec: string; line: number; typeOnly: boolean; dynamic: boolean; node: ts.Node }
interface Source { rel: string; layer: Layer; text: string; blocks: Block[]; imports: ImportRef[] }

const args = process.argv.slice(2);
const repoFlag = args.indexOf('--skeleton-repo');
const root = path.resolve(args.find((a, i) => !a.startsWith('--') && (repoFlag < 0 || i !== repoFlag + 1)) ?? process.cwd());
const skeletonRepo = repoFlag >= 0 ? path.resolve(args[repoFlag + 1] ?? root) : root;
const violations: string[] = [];
const warnings: string[] = [];
const report = (rel: string, line: number, rule: string, message: string): void => {
	violations.push(`${rel}:${line} ${rule} ${message}`);
};
const blank = (s: string): string => s.replace(/[^\n]/g, ' ');
const lineAt = (text: string, pos: number): number => text.slice(0, pos).split('\n').length;
const lineOf = (b: Block, n: ts.Node): number => b.sf.getLineAndCharacterOfPosition(n.getStart(b.sf)).line + 1 + b.lineOffset;
const visit = (node: ts.Node, fn: (n: ts.Node) => void): void => {
	fn(node);
	ts.forEachChild(node, (c) => visit(c, fn));
};

// STEP 1: Walk src/ and classify each file into its layer by directory (contracts, domain, application, fakes, real, presentation, wiring); classify tests/ and tools/ separately.
//         Every script extension is read (.ts .mts .cts .tsx .js .mjs .cjs .jsx), not only .ts and .js. (Changed 2026-12-10, AUDIT Gate 3 B4)
const walk = (dir: string): string[] =>
	!existsSync(path.join(root, dir))
		? []
		: readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) =>
				e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(`${dir}/${e.name}`)) : [`${dir}/${e.name}`]
			);
const layerOf = (rel: string): Layer => {
	if (rel === 'src/app.d.ts') return 'contracts';
	if (rel.startsWith('tests/')) return 'tests';
	if (rel.startsWith('tools/')) return 'tools';
	const m = /^src\/(contracts|domain|application|infrastructure\/fakes|infrastructure\/real|presentation|wiring)\//.exec(rel);
	return (m?.[1]?.replace('infrastructure/', '') as Layer | undefined) ?? 'other';
};
const allFiles = ['src', 'tests', 'tools'].flatMap(walk).sort();
const codeFiles = allFiles.filter((rel) => /\.([cm]?[jt]s|[jt]sx|svelte|sql)$/.test(rel));
const fileSet = new Set(allFiles);

const isTypeOnlyImport = (n: ts.ImportDeclaration): boolean => {
	const c = n.importClause;
	if (!c) return false;
	const named = c.namedBindings;
	return c.isTypeOnly || (!c.name && !!named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly));
};
const importsOf = (b: Block): ImportRef[] => {
	const out: ImportRef[] = [];
	visit(b.sf, (n) => {
		let spec: ts.Node | undefined;
		let typeOnly = false;
		const dynamic = ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword;
		if (ts.isImportDeclaration(n)) [spec, typeOnly] = [n.moduleSpecifier, isTypeOnlyImport(n)];
		else if (ts.isExportDeclaration(n)) [spec, typeOnly] = [n.moduleSpecifier, n.isTypeOnly];
		else if (dynamic) spec = n.arguments[0];
		else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument)) [spec, typeOnly] = [n.argument.literal, true];
		// CommonJS forms, now that .cjs/.js files are read: `import x = require('m')` and require('m'). (AUDIT Gate 3 B4)
		else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference)) [spec, typeOnly] = [n.moduleReference.expression, n.isTypeOnly];
		else if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'require') spec = n.arguments[0];
		if (spec && ts.isStringLiteralLike(spec)) out.push({ spec: spec.text, line: lineOf(b, n), typeOnly, dynamic, node: n });
	});
	return out;
};
const blocksOf = (rel: string, text: string): Block[] => {
	const kind = /\.[cm]?js$/.test(rel) ? ts.ScriptKind.JS : rel.endsWith('.jsx') ? ts.ScriptKind.JSX : rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
	if (rel.endsWith('.sql')) return [];
	if (!rel.endsWith('.svelte')) return [{ sf: ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind), lineOffset: 0 }];
	const masked = text.replace(/<!--[\s\S]*?-->/g, blank);
	return [...masked.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => ({
		sf: ts.createSourceFile(rel, m[1] ?? '', ts.ScriptTarget.Latest, true, kind),
		lineOffset: lineAt(text, (m.index ?? 0) + m[0].indexOf('>') + 1) - 1,
	}));
};
const files = new Map<string, Source>();
for (const rel of codeFiles) {
	const text = readFileSync(path.join(root, rel), 'utf8');
	const blocks = blocksOf(rel, text);
	files.set(rel, { rel, layer: layerOf(rel), text, blocks, imports: blocks.flatMap(importsOf) });
	if (layerOf(rel) === 'other') report(rel, 1, 'layer.unknown', 'file is outside every layer directory of BLUEPRINT Section 6.1');
}
const resolveSpec = (fromRel: string, spec: string): string | null => {
	if (!spec.startsWith('.')) return null;
	const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
	const candidates = [base, `${base}.ts`, `${base}.js`, `${base}.svelte`, `${base}/index.ts`, base.replace(/\.js$/, '.ts')];
	return candidates.find((c) => fileSet.has(c)) ?? base;
};

// STEP 2: Parse every import; fail rule import.direction when a target layer is not allowed by BLUEPRINT Section 6.1; a browser file in presentation (anything not *.server.ts) importing src/wiring is a failure; any src/presentation file importing src/contracts/test-controls.ts is a failure.
//         `import x = require('m')` and require('m') calls count as imports too. (Changed 2026-12-10, AUDIT Gate 3 B4)
const MAY_IMPORT: Record<Layer, Layer[]> = {
	contracts: ['contracts'],
	domain: ['contracts', 'domain'],
	application: ['contracts', 'domain', 'application'],
	fakes: ['contracts', 'fakes'],
	real: ['contracts', 'real'],
	presentation: ['contracts', 'presentation'],
	wiring: ['contracts', 'domain', 'application', 'fakes', 'real', 'wiring'],
	tests: ['contracts', 'domain', 'application', 'fakes', 'tests'],
	tools: ['tools'],
	other: [],
};
const NO_PACKAGES = new Set<Layer>(['contracts', 'domain', 'application']);
// SvelteKit server-only modules: *.server.ts and the +server.ts endpoint files.
const isServerFile = (rel: string): boolean => /(\.server|\/\+server)\.(ts|js)$/.test(rel);
// Tests "import whatever they test" (AGENTS.md 2): a src file named in the test's own ALLOWED IMPORTS header line is allowed.
const headerAllows = (f: Source, target: string): boolean =>
	(/^[ \t]*\/\/[ \t]*ALLOWED IMPORTS:(.*)$/m.exec(f.text)?.[1] ?? '').includes(path.posix.basename(target));
const testMayImport = (f: Source, target: string, to: Layer): boolean =>
	target === 'src/wiring/test-wiring.ts' || (to === 'real' && f.rel.startsWith('tests/parity/')) || (to !== 'other' && headerAllows(f, target));
for (const f of files.values()) {
	for (const imp of f.imports) {
		const target = resolveSpec(f.rel, imp.spec);
		if (target === null) {
			if (NO_PACKAGES.has(f.layer)) report(f.rel, imp.line, 'import.direction', `${f.layer} may not import the package '${imp.spec}'`);
			continue;
		}
		const to = layerOf(target);
		if (f.layer === 'presentation' && target === 'src/contracts/test-controls.ts')
			report(f.rel, imp.line, 'import.direction', 'presentation may not import src/contracts/test-controls.ts');
		else if (f.layer === 'presentation' && to === 'wiring' && !isServerFile(f.rel))
			report(f.rel, imp.line, 'import.direction', `browser file may not import src/wiring/ (${target}); only *.server.ts files may`);
		else if (f.layer === 'presentation' && to === 'wiring' && target !== 'src/wiring/app-wiring.ts')
			report(f.rel, imp.line, 'import.direction', `presentation server files may import only src/wiring/app-wiring.ts from wiring, not ${target}`);
		else if (!(MAY_IMPORT[f.layer].includes(to) || (f.layer === 'presentation' && to === 'wiring') || (f.layer === 'tests' && testMayImport(f, target, to))))
			report(f.rel, imp.line, 'import.direction', `${f.layer} may not import ${to} (${target})`);
		// Per-import part of STEP 3: dev-wiring only from hooks.server.ts; test-wiring only from dev-wiring, harness-loader and tests.
		if (target === 'src/wiring/dev-wiring.ts' && f.rel !== 'src/wiring/hooks.server.ts')
			report(f.rel, imp.line, 'bundle.no_fakes', 'only src/wiring/hooks.server.ts may import dev-wiring.ts');
		if (target === 'src/wiring/test-wiring.ts' && f.rel.startsWith('src/') && !/^src\/wiring\/(dev-wiring|harness-loader)\.ts$/.test(f.rel))
			report(f.rel, imp.line, 'bundle.no_fakes', 'only dev-wiring.ts and harness-loader.ts may import test-wiring.ts from src/');
	}
}

// STEP 3: Rule bundle.no_fakes: follow static imports from src/wiring/hooks.server.ts, ignoring only a dynamic import of ./dev-wiring that sits inside an `if (import.meta.env.DEV)` branch; fail when that graph reaches src/infrastructure/fakes/*, src/wiring/test-wiring.ts, src/wiring/harness-loader.ts, src/wiring/dev-wiring.ts or src/contracts/test-controls.ts. Fail when any other file imports dev-wiring.ts, or when a src/ file other than dev-wiring.ts and harness-loader.ts imports test-wiring.ts.
// Type-only imports are erased from the bundle, so they are not followed.
const HOOKS = 'src/wiring/hooks.server.ts';
const NOT_IN_BUNDLE = /^(src\/infrastructure\/fakes\/|src\/wiring\/(test-wiring|harness-loader|dev-wiring)\.ts$|src\/contracts\/test-controls\.ts$)/;
const devGuarded = (imp: ImportRef): boolean => {
	if (!imp.dynamic || !/^\.\/dev-wiring(\.ts|\.js)?$/.test(imp.spec)) return false;
	for (let c: ts.Node = imp.node; c.parent; c = c.parent)
		if (ts.isIfStatement(c.parent) && c.parent.thenStatement === c && c.parent.expression.getText() === 'import.meta.env.DEV') return true;
	return false;
};
const seen = new Set<string>([HOOKS]);
const queue = [HOOKS];
for (let rel = queue.shift(); rel !== undefined; rel = queue.shift()) {
	for (const imp of files.get(rel)?.imports ?? []) {
		const target = resolveSpec(rel, imp.spec);
		if (target === null || imp.typeOnly || (rel === HOOKS && devGuarded(imp)) || seen.has(target)) continue;
		seen.add(target);
		if (NOT_IN_BUNDLE.test(target)) report(rel, imp.line, 'bundle.no_fakes', `the production graph from ${HOOKS} reaches ${target}`);
		else queue.push(target);
	}
}

// STEP 4: In domain and application: fail rule literal.string for string literals that are not error codes from errors.ts or discriminators declared in contracts; fail literal.digit for numeric literals other than 0, 1, -1.
//         A regular expression literal is checked too: a digit 2-9 in its source outside an escape (a quantifier such as {5} or a literal
//         digit) fails literal.digit, URL-looking text fails literal.string. (Changed 2026-12-10, AUDIT Gate 3 B6)
const allowedStrings = new Set<string>();
if (!files.has('src/contracts/errors.ts')) warnings.push('WARN literal.string src/contracts/errors.ts not found; no error codes are allowed');
// A contract field typed `keyof X` declares X's property names as values too (e.g. IntakeIssue.field: keyof RawIntakeForm).
const keyofTargets = new Set<string>();
const propertyNames = new Map<string, string[]>();
const contractBlocks = [...files.values()].filter((f) => f.layer === 'contracts').flatMap((f) => f.blocks);
for (const b of contractBlocks)
	visit(b.sf, (n) => {
		if (ts.isLiteralTypeNode(n) && ts.isStringLiteral(n.literal)) allowedStrings.add(n.literal.text);
		// A template literal type (e.g. VisitorSlug = `visitor-${string}`) declares its fixed parts as discriminators too.
		if (ts.isTemplateLiteralTypeNode(n)) [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].filter((t) => t !== '').forEach((t) => allowedStrings.add(t));
		if (ts.isTypeOperatorNode(n) && n.operator === ts.SyntaxKind.KeyOfKeyword && ts.isTypeReferenceNode(n.type)) keyofTargets.add(n.type.typeName.getText());
		if ((ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) && ts.isIdentifier(n.name))
			visit(n, (m) => ts.isPropertySignature(m) && propertyNames.set(n.name.text, [...(propertyNames.get(n.name.text) ?? []), m.name.getText()]));
	});
// Format tokens, decided 2026-12-10 (AUDIT.md Gate 3): structural separators and protocol values, not copy or tunables.
// ':' and its id-format pieces build BeatIds exactly as contracts/ids.ts documents them; '\n', ' ', ': ' join or normalise
// text; the straight quotes are what curly quotes fold to; 'on' is the HTML checkbox value (contracts/intake.ts); 'room'
// is the BeatId subject ids.ts names. Anything else still needs a config slice.
for (const token of [':', ': ', '\n', '\n\n', ' ', "'", '"', 'on', 'room', 'expand:', ':crisis_support:', ':crisis_choice:', ':heavy_ack:', ':skip:']) allowedStrings.add(token);
for (const name of keyofTargets) for (const key of propertyNames.get(name) ?? []) allowedStrings.add(key.replace(/^['"]|['"]$/g, ''));
const literalText = (n: ts.Node): string | null =>
	ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) ? n.text : null;
// Not runtime text: module specifiers, strings in type positions (X['field'], Extract<..., 'a'>) and typeof tags (typeof x === 'string').
const TYPEOF_TAGS = new Set(['string', 'number', 'boolean', 'object', 'undefined', 'function', 'bigint', 'symbol']);
const isTypeofTag = (n: ts.Node): boolean =>
	ts.isStringLiteralLike(n) && TYPEOF_TAGS.has(n.text) && ts.isBinaryExpression(n.parent) && [n.parent.left, n.parent.right].some((s) => ts.isTypeOfExpression(s));
const isNotRuntimeText = (n: ts.Node): boolean =>
	ts.isLiteralTypeNode(n.parent) || isTypeofTag(n) ||
	ts.isImportDeclaration(n.parent) || ts.isExportDeclaration(n.parent) || ts.isExternalModuleReference(n.parent) || ts.isImportAttribute(n.parent) ||
	(ts.isLiteralTypeNode(n.parent) && ts.isImportTypeNode(n.parent.parent)) ||
	(ts.isCallExpression(n.parent) && n.parent.expression.kind === ts.SyntaxKind.ImportKeyword);
const MARKUP = /<\/?[a-zA-Z][\w-]*(\s[^<>]*)?\/?>|\{[#:/@][a-z]/;
const show = (s: string): string => JSON.stringify(s.length > 40 ? `${s.slice(0, 40)}...` : s);

// STEP 5: In domain and application: fail rule determinism for Date.now, new Date, Math.random, crypto, setTimeout, setInterval.
//         Aliased forms count too: globalThis.Math.random, Math['random'], Date['now'], `const { random } = Math`, and Math (or a global
//         host such as globalThis) passed on whole, after which Math.random cannot be ruled out. (Changed 2026-12-10, AUDIT Gate 3 B5)
const HOSTS = /^(globalThis|window|self|global)$/;
const BANNED_GLOBALS = new Set(['Date', 'crypto', 'setTimeout', 'setInterval']);
// The key a member access reads: x.k or x['k']; null for a computed key.
const keyOf = (n: ts.Node): string | null =>
	ts.isPropertyAccessExpression(n) ? n.name.text : ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) ? n.argumentExpression.text : null;
const isAccessOf = (n: ts.Node): boolean => (ts.isPropertyAccessExpression(n.parent) || ts.isElementAccessExpression(n.parent)) && n.parent.expression === n;
// The global a node reads as a value: `G`, `globalThis.G` or `globalThis['G']` (window, self, global alike). Names in declaration,
// member-name, type, import or `declare global` positions are not reads.
const globalRead = (n: ts.Node): string | null => {
	if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && ts.isIdentifier(n.expression) && HOSTS.test(n.expression.text)) return keyOf(n);
	if (!ts.isIdentifier(n)) return null;
	const p = n.parent;
	const named = ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isPropertyDeclaration(p) || ts.isMethodDeclaration(p) || ts.isBindingElement(p) || ts.isVariableDeclaration(p) || ts.isParameter(p);
	const notRead = (ts.isPropertyAccessExpression(p) && p.name === n) || (named && p.name === n) || (ts.isBindingElement(p) && p.propertyName === n) ||
		ts.isQualifiedName(p) || ts.isTypeReferenceNode(p) || ts.isImportSpecifier(p) || ts.isImportClause(p) || ts.isTypeQueryNode(p) || ts.isModuleDeclaration(p);
	return notRead ? null : n.text;
};
// What is read from a global: ['k'] for g.k / g['k'], the keys of `const { k } = g`, ['*'] for anything else (computed key, rest, alias).
const readsFrom = (n: ts.Node): string[] => {
	const p = n.parent;
	if (isAccessOf(n)) return [keyOf(p) ?? '*'];
	if (!ts.isVariableDeclaration(p) || p.initializer !== n || !ts.isObjectBindingPattern(p.name)) return ['*'];
	return p.name.elements.map((e) => {
		const k = e.propertyName ?? e.name;
		return e.dotDotDotToken || !(ts.isIdentifier(k) || ts.isStringLiteral(k)) ? '*' : k.text;
	});
};
// A global host read whole or destructured into one of `names` (e.g. `const { process } = globalThis`); a host before a member access is judged at that access.
const hostLeaks = (n: ts.Node, g: string, names: (r: string) => boolean): boolean => HOSTS.test(g) && !isAccessOf(n) && readsFrom(n).some((r) => r === '*' || names(r));
const determinismHit = (n: ts.Node): string | null => {
	const g = globalRead(n);
	if (g === null) return null;
	const reads = readsFrom(n);
	const shown = isAccessOf(n) ? n.parent.getText() : ts.isNewExpression(n.parent) ? `new ${g}` : n.parent.getText();
	if (g === 'Math' && reads.includes('random')) return shown;
	if (g === 'Math' && reads.includes('*')) return `${shown} (Math passed on whole, so Math.random cannot be ruled out)`;
	if (BANNED_GLOBALS.has(g)) return isAccessOf(n) || ts.isNewExpression(n.parent) ? shown : g;
	return hostLeaks(n, g, (r) => r === 'Math' || BANNED_GLOBALS.has(r)) ? `${shown} (a global host passed on whole or destructured)` : null;
};

// STEP 6: In domain and application: fail rule no.new for any new expression except new Map / new Set; fail rule no.markup for HTML or Svelte markup in strings.
//         STEPs 4-6 run on every script file of domain and application, whatever its extension. (Changed 2026-12-10, AUDIT Gate 3 B4)
// Regex escapes (\d, \p{L}, \u0041, \x41, a backreference) carry no tunable number; identity escapes such as \/ and \. read as their character.
const regexPlain = (source: string): string =>
	source.slice(1, source.lastIndexOf('/')).replace(/\\u\{[\da-f]+\}|\\u[\da-f]{4}|\\x[\da-f]{2}|\\c[a-z]|\\[a-z\d]/gi, '').replace(/\\(.)/g, '$1');
const URLISH = /\b(?:https?|wss?|ftp):\/\/|\bwww\.|\b[a-z\d-]+\.(?:com|org|net|io|gov|edu|app|dev)\b/i;
for (const f of files.values()) {
	if (f.layer !== 'domain' && f.layer !== 'application') continue;
	for (const b of f.blocks)
		visit(b.sf, (n) => {
			const text = literalText(n);
			if (text !== null && !isNotRuntimeText(n) && (text !== '' || ts.isStringLiteralLike(n))) {
				if (!allowedStrings.has(text)) report(f.rel, lineOf(b, n), 'literal.string', `${show(text)} is not an error code or a contract discriminator; take it from a config slice`);
				if (MARKUP.test(text)) report(f.rel, lineOf(b, n), 'no.markup', `${show(text)} holds HTML or Svelte markup`);
			}
			if ((ts.isNumericLiteral(n) || ts.isBigIntLiteral(n)) && ![0, 1].includes(Number(n.text.replace(/[_n]/g, ''))))
				report(f.rel, lineOf(b, n), 'literal.digit', `numeric literal ${n.text} is not allowed (only 0, 1, -1); take it from a config slice`);
			const plain = ts.isRegularExpressionLiteral(n) ? regexPlain(n.text) : '';
			const regexDigits = [...new Set(plain.match(/[2-9]/g) ?? [])];
			if (regexDigits.length > 0) report(f.rel, lineOf(b, n), 'literal.digit', `regular expression ${show(n.getText())} holds the digit(s) ${regexDigits.join(', ')}; take the number from a config slice`);
			if (URLISH.test(plain)) report(f.rel, lineOf(b, n), 'literal.string', `regular expression ${show(n.getText())} holds URL-looking text; take it from a config slice`);
			const hit = determinismHit(n);
			if (hit) report(f.rel, lineOf(b, n), 'determinism', `${hit} is not allowed; time comes from ClockSeam, randomness from RandomSeam`);
			if (ts.isNewExpression(n) && !/^(Map|Set)$/.test(n.expression.getText()))
				report(f.rel, lineOf(b, n), 'no.new', `new ${n.expression.getText()} is not allowed (only new Map / new Set)`);
		});
}

// STEP 7: Anywhere in src/ outside src/wiring/environment.ts: fail rule env.read for process.env, import.meta.env (except the DEV check in src/wiring/hooks.server.ts) or $env imports.
//         Aliased forms count too: process['env'], globalThis.process.env, `const { env } = process`, process or import.meta passed on
//         whole, and `const { process } = globalThis`. (Changed 2026-12-10, AUDIT Gate 3 B5)
for (const f of files.values()) {
	if (!f.rel.startsWith('src/') || f.rel === 'src/wiring/environment.ts') continue;
	for (const imp of f.imports) if (imp.spec.startsWith('$env/')) report(f.rel, imp.line, 'env.read', `imports ${imp.spec}; only src/wiring/environment.ts reads the environment`);
	for (const b of f.blocks)
		visit(b.sf, (n) => {
			const meta = ts.isMetaProperty(n) && n.keywordToken === ts.SyntaxKind.ImportKeyword;
			const g = meta ? 'import.meta' : globalRead(n);
			if (g === null) return;
			const envRead = (g === 'process' || g === 'import.meta') && readsFrom(n).some((r) => r === 'env' || r === '*');
			const devCheck = meta && f.rel === HOOKS && keyOf(n.parent) === 'env' && keyOf(n.parent.parent) === 'DEV';
			if ((envRead && !devCheck) || hostLeaks(n, g, (r) => r === 'process'))
				report(f.rel, lineOf(b, n), 'env.read', `${n.parent.getText()} is read outside src/wiring/environment.ts`);
		});
}

// STEP 8: Fail rule banned.filename for files named utils, helpers, common, misc, shared or lib, and rule banned.prompt for "include a physical action" or a sentence-count pattern inside src/wiring/content/prompt-copy.data.ts.
const BANNED_NAMES = new Set(['utils', 'helpers', 'common', 'misc', 'shared', 'lib']);
for (const rel of allFiles) {
	const parts = rel.split('/');
	const stem = (parts[parts.length - 1] ?? '').split('.')[0] ?? '';
	const dir = parts.slice(0, -1).find((p) => BANNED_NAMES.has(p));
	if (BANNED_NAMES.has(stem) || dir) report(rel, 1, 'banned.filename', `the name '${dir ?? stem}' is banned (AGENTS.md 3); name the file for its one job`);
}
const SENTENCE_COUNT = /\b(?:exactly\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|single)[\s-]+sentences?\b/i;
const promptCopy = files.get('src/wiring/content/prompt-copy.data.ts');
for (const b of promptCopy?.blocks ?? [])
	visit(b.sf, (n) => {
		const text = literalText(n);
		if (text !== null && /include a physical action/i.test(text)) report(b.sf.fileName, lineOf(b, n), 'banned.prompt', 'prompt copy says "include a physical action"');
		if (text !== null && SENTENCE_COUNT.test(text)) report(b.sf.fileName, lineOf(b, n), 'banned.prompt', `prompt copy states a sentence count: ${show(text)}`);
	});

// STEP 9: Fail rule header.missing when a src/, tests/ or tools/ file (.ts, .js, .svelte and .sql alike) lacks FILE, LAYER, PURPOSE, ALLOWED IMPORTS, FORBIDDEN IMPORTS, INPUTS, OUTPUTS or STATUS, or has no numbered STEP comment; fail rule purpose.two_jobs when PURPOSE contains the word "and", "plus", "then" or "while".
//         .mts .cts .tsx .mjs .cjs and .jsx files are held to the same header rule. (Changed 2026-12-10, AUDIT Gate 3 B4)
// Header lines may sit behind //, --, * or <!-- (Svelte headers live inside one HTML comment). A hyphenated compound such as compare-and-set is not the word "and".
const LEAD = String.raw`^[ \t]*(?:\/\/|--|\*|<!--)?[ \t]*`;
const STEP_LINE = new RegExp(`${LEAD}STEP \\d+(?: \\([^)\\n]*\\))?:`, 'gm'); // also `STEP 2 (C3):`
const HEADER_KEYS = ['FILE', 'LAYER', 'PURPOSE', 'ALLOWED IMPORTS', 'FORBIDDEN IMPORTS', 'INPUTS', 'OUTPUTS', 'STATUS'];
for (const f of files.values()) {
	for (const key of HEADER_KEYS) if (!new RegExp(`${LEAD}${key}:`, 'm').test(f.text)) report(f.rel, 1, 'header.missing', `no ${key}: line in the header`);
	// Contract files are type definitions locked at Gate 1; their skeletons carry no STEP comments, so they need none.
	if (f.layer !== 'contracts' && !(f.text.match(STEP_LINE)?.length ?? 0)) report(f.rel, 1, 'header.missing', 'no numbered STEP comment');
	const purpose = new RegExp(`${LEAD}PURPOSE:(.*)$`, 'm').exec(f.text);
	const word = /(?<![\w-])(and|plus|then|while)(?![\w-])/i.exec(purpose?.[1] ?? '');
	if (purpose && word) report(f.rel, lineAt(f.text, purpose.index), 'purpose.two_jobs', `PURPOSE contains "${word[1]}", so it names two jobs:${purpose[1]}`);
}

// STEP 10: Fail rule step.removed when a TRANSLATED file has fewer STEP comments than its skeleton commit.
// The skeleton commit is the git tag `skeleton`; TESTED files are past TRANSLATED, so they are checked too. A file absent from the tag is new and skipped.
const gitShow = (rev: string): string | null => {
	try {
		return execFileSync('git', ['-C', skeletonRepo, 'show', rev], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 24 });
	} catch {
		return null;
	}
};
if (gitShow('skeleton:') === null) warnings.push(`WARN step.removed SKIPPED: cannot read git tag 'skeleton' in ${skeletonRepo}; this rule was not checked`);
else
	for (const f of files.values()) {
		if (!new RegExp(`${LEAD}STATUS:\\s*(TRANSLATED|TESTED)`, 'm').test(f.text)) continue;
		const skeleton = gitShow(`skeleton:${f.rel}`);
		const [now, then] = [f.text.match(STEP_LINE)?.length ?? 0, skeleton?.match(STEP_LINE)?.length ?? 0];
		if (skeleton !== null && now < then) report(f.rel, 1, 'step.removed', `${now} STEP comments, the skeleton had ${then}; STEP comments are permanent`);
	}

// STEP 11: Print every violation, then exit with the right code.
const sorted = [...new Set(violations)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
for (const v of [...sorted, ...warnings]) console.log(v);
console.log(`check-boundaries: ${files.size} files checked, ${sorted.length} violation(s)${warnings.length ? `, ${warnings.length} warning(s)` : ''}`);
process.exit(sorted.length > 0 ? 1 : 0);
