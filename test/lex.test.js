// Tests for web/lex.js, the instant syntax highlighting. Run with: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const { lex, langOf } = require('../web/lex.js');

// toks renders the tokens of each line as [text, class] pairs
const toks = (src, lang) => {
  const lines = src.split('\n');
  return lex(lines, lang).map((ts, i) => ts.map(([s, e, cls]) => [lines[i].slice(s, e), cls]));
};
const line = (src, lang = 'kotlin') => toks(src, lang)[0];

test('maps Kotlin sources and scripts to the Kotlin lexer', () => {
  assert.strictEqual(langOf('/p/app/MainActivity.kt'), 'kotlin');
  assert.strictEqual(langOf('/p/build.gradle.kts'), 'kotlin');
  assert.strictEqual(langOf('/p/main.go'), 'go');
  assert.strictEqual(langOf('/p/Legacy.java'), 'c');
});

test('still lexes Go through the dispatcher', () => {
  assert.deepStrictEqual(line('func main() { x := 1 }', 'go'), [
    ['func', 'kw'], ['main', 'fn tk'], ['x', 'id tk'], ['1', 'num'],
  ]);
});

test('marks Kotlin keywords, declared functions and identifiers as navigation targets', () => {
  assert.deepStrictEqual(line('private fun onCreate(state: Bundle?) {'), [
    ['private', 'kw'], ['fun', 'kw'], ['onCreate', 'fn tk'], ['state', 'id tk'], ['Bundle', 'id tk'],
  ]);
  assert.deepStrictEqual(line('val repo = Repository.getInstance(this)'), [
    ['val', 'kw'], ['repo', 'id tk'], ['Repository', 'id tk'], ['getInstance', 'fn tk'], ['this', 'kw'],
  ]);
});

test('marks Kotlin constants and built-in types', () => {
  assert.deepStrictEqual(line('var n: Int = if (ok) null else 0x1F'), [
    ['var', 'kw'], ['n', 'id tk'], ['Int', 'bt tk'], ['if', 'kw'], ['ok', 'id tk'], ['null', 'kw'], ['else', 'kw'], ['0x1F', 'num'],
  ]);
  assert.deepStrictEqual(line('val f = 1.5f + 10L'), [['val', 'kw'], ['f', 'id tk'], ['1.5f', 'num'], ['10L', 'num']]);
});

test('treats a keyword after a dot or in backticks as an identifier', () => {
  assert.deepStrictEqual(line('x.value.also { `when`(it) }'), [
    ['x', 'id tk'], ['value', 'id tk'], ['also', 'fn tk'], ['`when`', 'fn tk'], ['it', 'id tk'],
  ]);
});

test('lexes Kotlin strings, chars and line comments', () => {
  assert.deepStrictEqual(line('log("a \\" b", \'c\') // done'), [
    ['log', 'fn tk'], ['"a \\" b"', 'str'], ["'c'", 'str'], ['// done', 'cm'],
  ]);
});

test('makes identifiers inside string templates navigation targets', () => {
  assert.deepStrictEqual(line('"id=$id, n=${list.size + 1}!"'), [
    ['"id=', 'str'], ['$', 'kw'], ['id', 'id tk'], [', n=', 'str'], ['${', 'kw'], ['list', 'id tk'], ['size', 'id tk'], ['1', 'num'], ['}', 'kw'], ['!"', 'str'],
  ]);
});

test('carries raw strings across lines, with templates', () => {
  assert.deepStrictEqual(toks('val q = """\n  SELECT "x" $col\n""".trimIndent()', 'kotlin'), [
    [['val', 'kw'], ['q', 'id tk'], ['"""', 'str']],
    [['  SELECT "x" ', 'str'], ['$', 'kw'], ['col', 'id tk']],
    [['"""', 'str'], ['trimIndent', 'fn tk']],
  ]);
});

test('nests Kotlin block comments', () => {
  assert.deepStrictEqual(toks('/* a /* b */ still\nc */ val x = 1', 'kotlin'), [
    [['/* a /* b */ still', 'cm']],
    [['c */', 'cm'], ['val', 'kw'], ['x', 'id tk'], ['1', 'num']],
  ]);
});

test('colors annotations and labels', () => {
  assert.deepStrictEqual(line('@Suppress("x") @file:JvmName("A") override fun f() = run loop@{ return@loop }'), [
    ['@Suppress', 'an'], ['"x"', 'str'], ['@file:JvmName', 'an'], ['"A"', 'str'], ['override', 'kw'], ['fun', 'kw'], ['f', 'fn tk'],
    ['run', 'id tk'], ['loop@', 'an'], ['return', 'kw'], ['@loop', 'an'],
  ]);
});

test('treats soft keywords as identifiers where they are used as names', () => {
  assert.deepStrictEqual(line('val data = get(value)'), [
    ['val', 'kw'], ['data', 'id tk'], ['get', 'fn tk'], ['value', 'id tk'],
  ]);
  assert.deepStrictEqual(line('data class Topic(val open: Boolean)'), [
    ['data', 'kw'], ['class', 'kw'], ['Topic', 'fn tk'], ['val', 'kw'], ['open', 'id tk'], ['Boolean', 'bt tk'],
  ]);
});
