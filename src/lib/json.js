// JSON formatting with readable error positions. Pure functions; tested in Node.

/** Line and column (1-based) of a character offset. */
export function lineCol(text, offset) {
  let line = 1, col = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\n') { line++; col = 1; } else col++;
  }
  return { line, col };
}

/**
 * Finds where JSON first goes wrong, with a plain-English reason. Browsers word JSON.parse errors
 * differently and newer ones leave the position out, so this small scanner finds it itself.
 */
export function locateError(text) {
  let i = 0;
  const n = text.length;
  const fail = (reason, at = i) => { throw { reason, at }; };
  const ws = () => { while (i < n && ' \t\n\r'.includes(text[i])) i++; };
  const describe = (c) => (c === undefined ? 'the end of the text' : `"${c}"`);
  const value = () => {
    ws();
    const c = text[i];
    if (c === '{') return object();
    if (c === '[') return array();
    if (c === '"') return string();
    if (c === '-' || (c >= '0' && c <= '9')) return number();
    for (const lit of ['true', 'false', 'null']) if (text.startsWith(lit, i)) { i += lit.length; return; }
    if (c === "'") fail('Strings must use double quotes ("), not single quotes.');
    if (c === undefined) fail('The JSON ends too early. Check for a missing closing bracket or quote.');
    fail(`Expected a value but found ${describe(c)}.`);
  };
  const string = () => {
    i++;
    while (i < n) {
      const c = text[i];
      if (c === '"') { i++; return; }
      if (c === '\\') { i += text[i + 1] === 'u' ? 6 : 2; continue; }
      if (c === '\n') fail('A string runs onto a new line. Close it with " or write the line break as \\n.');
      i++;
    }
    fail('A string is never closed. Check for a missing ".');
  };
  const number = () => {
    const m = text.slice(i).match(/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/);
    if (!m) fail('This number is not valid JSON.');
    i += m[0].length;
  };
  const object = () => {
    i++; ws();
    if (text[i] === '}') { i++; return; }
    for (;;) {
      ws();
      if (text[i] === '}') fail('There is a trailing comma before }. JSON does not allow it.');
      if (text[i] !== '"') fail(text[i] === "'" ? 'Keys must use double quotes ("), not single quotes.' : `Expected a key in double quotes but found ${describe(text[i])}.`);
      string(); ws();
      if (text[i] !== ':') fail(`Expected ":" after the key but found ${describe(text[i])}.`);
      i++; value(); ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === '}') { i++; return; }
      fail(text[i] === undefined ? 'The JSON ends too early: an object is missing its closing }.' : `Expected "," or "}" but found ${describe(text[i])}.`);
    }
  };
  const array = () => {
    i++; ws();
    if (text[i] === ']') { i++; return; }
    for (;;) {
      ws();
      if (text[i] === ']') fail('There is a trailing comma before ]. JSON does not allow it.');
      value(); ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === ']') { i++; return; }
      fail(text[i] === undefined ? 'The JSON ends too early: an array is missing its closing ].' : `Expected "," or "]" but found ${describe(text[i])}.`);
    }
  };
  try {
    value(); ws();
    if (i < n) fail(`Unexpected ${describe(text[i])} after the end of the JSON.`);
    return null;
  } catch (e) {
    if (e && typeof e.at === 'number') return { message: e.reason, ...lineCol(text, e.at) };
    throw e;
  }
}

/** Turns a JSON.parse error into { message, line, col }. */
export function explainError(text, err) {
  const found = locateError(text);
  if (found) return found;
  return { message: String(err?.message || err), line: null, col: null };
}

/** The parts of valid JSON as they are written: strings, numbers, words and the signs { } [ ] : and , */
function tokenize(text) {
  const out = [];
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (c === ' ' || c === '\n' || c === '\t' || c === '\r') { i++; continue; }
    let end = i + 1;
    if (c === '"') {
      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      end++;
    } else if (!'{}[]:,'.includes(c)) {
      while (end < text.length && !' \n\t\r{}[]:,'.includes(text[end])) end++;
    }
    out.push(text.slice(i, end));
    i = end;
  }
  return out;
}

/** The same tokens with the keys of every object in alphabetical order. Repeated keys keep their order. */
function sortTokens(tokens) {
  let i = 0;
  const value = () => {
    const t = tokens[i++];
    if (t === '[') {
      const items = [];
      while (tokens[i] !== ']') { items.push(value()); if (tokens[i] === ',') i++; }
      i++;
      return ['[', ...items.flatMap((x, n) => (n ? [',', x] : [x])), ']'];
    }
    if (t === '{') {
      const entries = [];
      while (tokens[i] !== '}') {
        const key = tokens[i];
        i += 2;
        entries.push({ key, name: JSON.parse(key), value: value() });
        if (tokens[i] === ',') i++;
      }
      i++;
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      return ['{', ...entries.flatMap((e, n) => [...(n ? [','] : []), e.key, ':', e.value]), '}'];
    }
    return t;
  };
  return [value()].flat(Infinity);
}

/** Writes tokens with line breaks and indentation, laid out as JSON.stringify does. */
function layOut(tokens, pad) {
  let out = '', depth = 0;
  const line = () => `\n${pad.repeat(depth)}`;
  tokens.forEach((t, i) => {
    if (t === '{' || t === '[') { depth++; out += t; if (tokens[i + 1] !== (t === '{' ? '}' : ']')) out += line(); }
    else if (t === '}' || t === ']') { depth--; out += (tokens[i - 1] === (t === '}' ? '{' : '[') ? '' : line()) + t; }
    else if (t === ',') out += t + line();
    else out += t === ':' ? ': ' : t;
  });
  return out;
}

/**
 * Only the whitespace changes: numbers, strings and keys are written back exactly as they came in.
 * JSON.stringify would round long numbers, drop repeated keys and move keys such as "2" to the front.
 * mode: 'format' | 'minify'. indent: number of spaces or 'tab'.
 * Returns { ok: true, output, stats } or { ok: false, error: { message, line, col } }.
 */
export function formatJson(text, { mode = 'format', indent = 2, sortKeys = false } = {}) {
  const src = String(text ?? '').replace(/^﻿/, '');
  if (!src.trim()) return { ok: false, error: { message: 'Paste some JSON first.', line: null, col: null } };
  let value;
  try { value = JSON.parse(src); } catch (e) { return { ok: false, error: explainError(src, e) }; }
  let tokens = tokenize(src);
  if (sortKeys) tokens = sortTokens(tokens);
  const output = mode === 'minify' ? tokens.join('') : layOut(tokens, indent === 'tab' ? '\t' : ' '.repeat(Number(indent)));
  // Count keys in the text, so a repeated key counts as often as it is written.
  return { ok: true, output, stats: { ...stats(value), keys: tokens.filter((t) => t === ':').length } };
}

export function stats(value) {
  let keys = 0, depth = 0;
  const walk = (v, d) => {
    depth = Math.max(depth, d);
    if (Array.isArray(v)) v.forEach((x) => walk(x, d + 1));
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) { keys++; walk(v[k], d + 1); }
  };
  walk(value, 0);
  const type = Array.isArray(value) ? `array of ${value.length}` : value === null ? 'null' : typeof value;
  return { type, keys, depth };
}
