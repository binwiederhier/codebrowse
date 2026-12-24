'use strict';
// Lexers: the instant layer of syntax highlighting. Each returns, per line, a list of
// [start, end, classes] tokens; the "tk" class marks a navigation target. Shared by app.js
// and the node tests.

// ---------------------------------------------------------------- lexers

const GO_KW = new Set('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'.split(' '));
const GO_CONST = new Set(['true', 'false', 'nil', 'iota']);
const GO_BT = new Set('bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any comparable'.split(' '));
const NUM_RE = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|[0-9][0-9_]*\.?[0-9_]*(?:[eE][+-]?[0-9]+)?|\.[0-9]+(?:[eE][+-]?[0-9]+)?)i?/;
const isIdStart = c => /[A-Za-z_À-￿]/.test(c);
const isIdPart = c => /[A-Za-z0-9_À-￿]/.test(c);

function lexGo(lines) {
  const out = [];
  let st = null;
  for (const line of lines) {
    const toks = [];
    const n = line.length;
    let i = 0, prev = '';
    while (i < n) {
      if (st === 'bc') { const e = line.indexOf('*/', i); if (e < 0) { toks.push([i, n, 'cm']); i = n; } else { toks.push([i, e + 2, 'cm']); i = e + 2; st = null; } continue; }
      if (st === 'raw') { const e = line.indexOf('`', i); if (e < 0) { toks.push([i, n, 'str']); i = n; } else { toks.push([i, e + 1, 'str']); i = e + 1; st = null; } continue; }
      const c = line[i];
      if (c === '/' && line[i + 1] === '/') { toks.push([i, n, 'cm']); break; }
      if (c === '/' && line[i + 1] === '*') { st = 'bc'; toks.push([i, i + 2, 'cm']); i += 2; continue; }
      if (c === '`') { st = 'raw'; toks.push([i, i + 1, 'str']); i++; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < n && line[j] !== c) { if (line[j] === '\\') j++; j++; }
        toks.push([i, Math.min(j + 1, n), 'str']); i = j + 1; continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(line[i + 1] || ''))) {
        const m = NUM_RE.exec(line.slice(i, i + 64)); const len = m ? m[0].length : 1;
        toks.push([i, i + len, 'num']); i += len; continue;
      }
      if (isIdStart(c)) {
        let j = i + 1;
        while (j < n && isIdPart(line[j])) j++;
        const w = line.slice(i, j);
        let cls;
        if (GO_KW.has(w)) cls = 'kw';
        else if (GO_CONST.has(w)) cls = 'kw tk';
        else if (GO_BT.has(w)) cls = 'bt tk';
        else {
          let k = j; while (line[k] === ' ') k++;
          cls = (line[k] === '(' || line[k] === '[' && prev === 'func' || prev === 'func') ? 'fn tk' : 'id tk';
        }
        toks.push([i, j, cls]); prev = w; i = j; continue;
      }
      if (c !== ' ' && c !== '\t') prev = c;
      i++;
    }
    out.push(toks);
  }
  return out;
}

const LANGS = {
  js: { line: '//', block: true, q: '"\'`', kw: 'async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof interface let new of return static super switch this throw try type typeof var void while with yield enum implements private public protected readonly as declare namespace abstract keyof never unknown true false null undefined' },
  py: { line: '#', q: '"\'', kw: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None self' },
  sh: { line: '#', q: '"\'', kw: 'if then else elif fi for while do done case esac in function return local export set unset echo exit source' },
  yaml: { line: '#', q: '"\'', kw: 'true false null yes no on off', keys: /^(\s*-?\s*)([A-Za-z0-9_.\-/"']+)(\s*:)(\s|$)/ },
  toml: { line: '#', q: '"\'', kw: 'true false', keys: /^(\s*)([A-Za-z0-9_.\-"]+)(\s*=)/ },
  proto: { line: '//', block: true, q: '"', kw: 'syntax package import option message service rpc returns stream repeated optional required enum oneof map reserved extend true false bool string bytes int32 int64 uint32 uint64 sint32 sint64 fixed32 fixed64 double float' },
  json: { q: '"', kw: 'true false null', jsonKeys: true },
  sql: { line: '--', block: true, q: '\'"', kw: 'select from where and or not insert into values update set delete create table index alter drop add column primary key foreign references on join left right inner outer group by order having limit offset as null is in exists distinct case when then else end begin commit rollback default unique constraint if returning with union all text integer bigint boolean timestamp timestamptz uuid jsonb varchar', ci: true },
  c: { line: '//', block: true, q: '"\'', kw: 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while class namespace public private protected template typename using virtual bool true false nullptr new delete this' },
  rs: { line: '//', block: true, q: '"', kw: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while' },
  css: { line: null, block: true, q: '"\'', kw: '' },
  make: { line: '#', q: '"\'', kw: 'ifeq ifneq ifdef ifndef else endif include define endef export' },
  md: { md: true },
  text: {},
};

function langOf(path) {
  const b = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (b.endsWith('.go')) return 'go';
  if (/^(makefile|gnumakefile)$|\.mk$/.test(b)) return 'make';
  if (/^dockerfile/.test(b) || /\.(sh|bash|zsh|env)$/.test(b) || b === '.envrc') return 'sh';
  const ext = b.includes('.') ? b.slice(b.lastIndexOf('.') + 1) : '';
  const map = { ts: 'js', tsx: 'js', js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', java: 'c', kt: 'kotlin', kts: 'kotlin', swift: 'c', cs: 'c', py: 'py', yml: 'yaml', yaml: 'yaml', toml: 'toml', ini: 'toml', proto: 'proto', json: 'json', sql: 'sql', c: 'c', h: 'c', cpp: 'c', cc: 'c', hpp: 'c', rs: 'rs', css: 'css', scss: 'css', md: 'md', markdown: 'md', mod: 'go.mod', work: 'go.mod', html: 'text' };
  return map[ext] || 'text';
}

function lexGeneric(lines, lang) {
  if (lang === 'go.mod') lang = 'gomod';
  const L = lang === 'gomod' ? { line: '//', q: '"', kw: 'module go require replace exclude use toolchain retract' } : (LANGS[lang] || {});
  const kw = new Set((L.kw || '').split(' ').filter(Boolean));
  const out = [];
  let inBlock = false, fence = false;
  for (const line of lines) {
    const toks = [];
    const n = line.length;
    if (L.md) {
      if (/^\s*(```|~~~)/.test(line)) { fence = !fence; toks.push([0, n, 'str']); }
      else if (fence) toks.push([0, n, 'str']);
      else if (/^#{1,6}\s/.test(line)) toks.push([0, n, 'mdh']);
      else { const re = /`[^`]+`|\[[^\]]*\]\([^)]*\)|\*\*[^*]+\*\*/g; let m; while ((m = re.exec(line))) toks.push([m.index, m.index + m[0].length, m[0][0] === '`' ? 'str' : m[0][0] === '[' ? 'fn' : 'kw']); }
      out.push(toks); continue;
    }
    let i = 0;
    if (L.keys && !inBlock) { const m = L.keys.exec(line); if (m) { toks.push([m[1].length, m[1].length + m[2].length, 'key']); i = m[1].length + m[2].length; } }
    while (i < n) {
      if (inBlock) { const e = line.indexOf('*/', i); if (e < 0) { toks.push([i, n, 'cm']); i = n; } else { toks.push([i, e + 2, 'cm']); i = e + 2; inBlock = false; } continue; }
      const c = line[i];
      if (L.line && line.startsWith(L.line, i) && (L.line !== '#' || i === 0 || /\s/.test(line[i - 1]))) { toks.push([i, n, 'cm']); break; }
      if (L.block && c === '/' && line[i + 1] === '*') { inBlock = true; continue; }
      if (L.q && L.q.includes(c)) {
        let j = i + 1;
        while (j < n && line[j] !== c) { if (line[j] === '\\') j++; j++; }
        let k = j + 1; while (line[k] === ' ') k++;
        toks.push([i, Math.min(j + 1, n), L.jsonKeys && line[k] === ':' ? 'key' : 'str']); i = j + 1; continue;
      }
      if (/[0-9]/.test(c) && (i === 0 || !isIdPart(line[i - 1]))) { const m = NUM_RE.exec(line.slice(i, i + 64)); const len = m ? m[0].length : 1; toks.push([i, i + len, 'num']); i += len; continue; }
      if (isIdStart(c)) {
        let j = i + 1; while (j < n && (isIdPart(line[j]) || line[j] === '-' && lang === 'css')) j++;
        const w = line.slice(i, j);
        if (kw.has(L.ci ? w.toLowerCase() : w)) toks.push([i, j, 'kw']);
        else if (line[j] === '(' && lang !== 'sh' && lang !== 'make') toks.push([i, j, 'fn']);
        i = j; continue;
      }
      i++;
    }
    out.push(toks);
  }
  return out;
}

const KT_KW = new Set('as break class continue do else false for fun if import in interface is null object package return super this throw true try typealias typeof val var when while'.split(' '));
// Soft keywords: only keywords in front of another word ("data class", "by lazy"), names otherwise
const KT_MOD = new Set('abstract actual annotation by companion const crossinline data enum expect external final infix inline inner internal lateinit noinline open operator out override private protected public reified sealed suspend tailrec value vararg where'.split(' '));
// Soft keywords that are only keywords in front of this character
const KT_BLOCK = { catch: '(', constructor: '(', init: '{', finally: '{' };
const KT_BT = new Set('Any Unit Nothing Boolean Byte Short Int Long Float Double Char String Number UByte UShort UInt ULong'.split(' '));
const KT_SITES = new Set('all delegate field file get param property receiver set setparam'.split(' '));

function lexKotlin(lines) {
  const out = [];
  // Open strings and "${...}" templates, innermost last: { t: 'str' | 'raw' } or { t: 'tpl', depth }.
  // Both this and the block comment depth carry over to the next line.
  const stack = [];
  let bc = 0;
  for (const line of lines) {
    const toks = [];
    const n = line.length;
    let i = 0, prev = '', onlyKw = true;
    const ident = from => { let j = from; while (j < n && isIdPart(line[j])) j++; return j; };
    const comment = start => {
      while (i < n && bc > 0) {
        if (line.startsWith('*/', i)) { bc--; i += 2; } else if (line.startsWith('/*', i)) { bc++; i += 2; } else i++;
      }
      toks.push([start, i, 'cm']);
    };
    // string lexes string content from i (the token starts at start) up to its end, a "${" or the end of the line
    const string = start => {
      const raw = stack[stack.length - 1].t === 'raw';
      while (i < n) {
        const c = line[i];
        if (c === '\\' && !raw) { i += 2; continue; }
        if (raw ? line.startsWith('"""', i) : c === '"') {
          i += raw ? 3 : 1;
          while (raw && line[i] === '"') i++;
          stack.pop(); toks.push([start, Math.min(i, n), 'str']); return;
        }
        if (c === '$' && (line[i + 1] === '{' || isIdStart(line[i + 1] || ''))) {
          if (i > start) toks.push([start, i, 'str']);
          if (line[i + 1] === '{') { toks.push([i, i + 2, 'kw']); i += 2; stack.push({ t: 'tpl', depth: 0 }); return; }
          const j = ident(i + 1);
          toks.push([i, i + 1, 'kw'], [i + 1, j, line.slice(i + 1, j) === 'this' ? 'kw' : 'id tk']);
          i = start = j; continue;
        }
        i++;
      }
      if (n > start) toks.push([start, n, 'str']);
      if (!raw) stack.pop(); // Only raw strings span lines
    };
    while (i < n) {
      const top = stack[stack.length - 1];
      if (bc > 0) { comment(i); continue; }
      if (top && top.t !== 'tpl') { string(i); continue; }
      const c = line[i];
      if (c === '/' && line[i + 1] === '/') { toks.push([i, n, 'cm']); break; }
      if (c === '/' && line[i + 1] === '*') { const start = i; bc = 1; i += 2; comment(start); continue; }
      if (c === '"') {
        const start = i, raw = line.startsWith('"""', i);
        stack.push({ t: raw ? 'raw' : 'str' }); i += raw ? 3 : 1; string(start); prev = '"'; onlyKw = false; continue;
      }
      if (c === "'") {
        let j = i + 1;
        while (j < n && line[j] !== c) { if (line[j] === '\\') j++; j++; }
        toks.push([i, Math.min(j + 1, n), 'str']); i = j + 1; prev = c; onlyKw = false; continue;
      }
      if (/[0-9]/.test(c)) {
        const m = NUM_RE.exec(line.slice(i, i + 64));
        let len = m ? m[0].length : 1;
        if (line[i + len - 1] === '.') len--; // "1.toString()", "1..5"
        while (/[fFlLuU]/.test(line[i + len] || '')) len++;
        toks.push([i, i + len, 'num']); i += len; prev = '0'; onlyKw = false; continue;
      }
      if (c === '@' && isIdStart(line[i + 1] || '')) {
        // Annotation ("@Inject", "@file:JvmName") or label reference ("return@loop")
        let j = ident(i + 1);
        if (line[j] === ':' && isIdStart(line[j + 1] || '') && KT_SITES.has(line.slice(i + 1, j))) j = ident(j + 1);
        while (line[j] === '.' && isIdStart(line[j + 1] || '')) j = ident(j + 1);
        toks.push([i, j, 'an']); i = j; prev = '@'; continue;
      }
      if (isIdStart(c) || c === '`') {
        let j;
        if (c === '`') { j = line.indexOf('`', i + 1); j = j < 0 ? n : j + 1; } else j = ident(i);
        const w = line.slice(i, j);
        if (line[j] === '@' && !isIdStart(line[j + 1] || '')) { toks.push([i, j + 1, 'an']); i = j + 1; prev = '@'; continue; } // Label: "loop@ for"
        let k = j; while (line[k] === ' ') k++;
        const next = line[k] || '', member = prev === '.';
        let cls;
        if (!member && (KT_KW.has(w) || KT_MOD.has(w) && (isIdStart(next) || next === '@') || next && KT_BLOCK[w] === next)) cls = 'kw';
        else if (!member && (w === 'get' || w === 'set') && onlyKw && (next === '(' || next === '')) cls = 'kw'; // Property accessor
        else if (KT_BT.has(w)) cls = 'bt tk';
        else cls = (next === '(' || next === '{' && member || prev === 'fun' && next !== '.') ? 'fn tk' : 'id tk';
        if (cls !== 'kw') onlyKw = false;
        toks.push([i, j, cls]); prev = w; i = j; continue;
      }
      if (top && c === '{') top.depth++;
      if (top && c === '}') {
        if (top.depth === 0) { toks.push([i, i + 1, 'kw']); stack.pop(); i++; continue; }
        top.depth--;
      }
      if (c !== ' ' && c !== '\t') { prev = c; onlyKw = false; }
      i++;
    }
    out.push(toks);
  }
  return out;
}

// lex runs the lexer for lang (see langOf) over lines.
function lex(lines, lang) {
  if (lang === 'go') return lexGo(lines);
  if (lang === 'kotlin') return lexKotlin(lines);
  return lexGeneric(lines, lang);
}

if (typeof module !== 'undefined') module.exports = { lex, lexGo, lexKotlin, lexGeneric, langOf, LANGS };
