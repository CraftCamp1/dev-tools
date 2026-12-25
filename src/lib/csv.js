// CSV parsing and writing (RFC 4180 quoting), and JSON ⇄ CSV conversion. Pure functions.

/** Guesses the delimiter from the first line: comma, semicolon, tab or pipe. */
export function detectDelimiter(text) {
  const first = String(text).split(/\r?\n/, 1)[0] || '';
  const counts = [',', ';', '\t', '|'].map((d) => [d, first.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

/** Parses CSV into an array of rows (arrays of strings). Handles quotes, escaped quotes and newlines in fields. */
export function parseCsv(text, delimiter = detectDelimiter(text)) {
  const s = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [], field = '', i = 0, quoted = false;
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { quoted = true; i++; continue; }
    if (c === delimiter) { row.push(field); field = ''; i++; continue; }
    if (c === '\r' && s[i + 1] === '\n') i++;
    if (c === '\n' || c === '\r') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (quoted) throw new Error('A quoted field is never closed. Check for a missing " character.');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

const needsQuotes = (v, d) => /["\r\n]/.test(v) || v.includes(d) || /^\s|\s$/.test(v);
export function toCsv(rows, delimiter = ',') {
  return rows.map((r) => r.map((v) => {
    const s = v == null ? '' : String(v);
    return needsQuotes(s, delimiter) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(delimiter)).join('\r\n');
}

/** Flattens nested objects to dot paths: { a: { b: 1 } } → { 'a.b': 1 }. Arrays of primitives become "x; y". */
export function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else if (Array.isArray(v)) out[key] = v.every((x) => x === null || typeof x !== 'object') ? v.join('; ') : JSON.stringify(v);
    else out[key] = v;
  }
  return out;
}

/** JSON text (an array of objects, or one object) → CSV text. */
export function jsonToCsv(text, { delimiter = ',', flat = true } = {}) {
  let data = JSON.parse(text);
  if (!Array.isArray(data)) data = [data];
  if (!data.length) return '';
  const objs = data.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? (flat ? flatten(x) : x) : { value: x }));
  const headers = [];
  for (const o of objs) for (const k of Object.keys(o)) if (!headers.includes(k)) headers.push(k);
  const cell = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : v);
  return toCsv([headers, ...objs.map((o) => headers.map((h) => cell(o[h])))], delimiter);
}

const infer = (v) => {
  if (v === '') return '';
  if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(v) && v.length < 16) return Number(v);
  if (v === 'true' || v === 'false') return v === 'true';
  if (v === 'null') return null;
  return v;
};

/** Column names for the JSON keys. An empty one becomes column3; a repeated one gets a free number: phone, phone_2. */
function columnNames(header) {
  const names = header.map((x, i) => x.trim() || `column${i + 1}`);
  const taken = new Set(names), used = new Set();
  return names.map((n) => {
    let name = n;
    if (used.has(n)) {
      for (let c = 2; taken.has(name); c++) name = `${n}_${c}`;
      taken.add(name);
    }
    used.add(name);
    return name;
  });
}

/** CSV text → JSON text. With header, rows become objects; without, arrays. */
export function csvToJson(text, { header = true, types = true, delimiter, indent = 2 } = {}) {
  const rows = parseCsv(text, delimiter || detectDelimiter(text));
  if (!rows.length) return '[]';
  const conv = types ? infer : (v) => v;
  let data;
  if (header) {
    const [h, ...body] = rows;
    const names = columnNames(h);
    data = body.map((r) => Object.fromEntries(names.map((n, i) => [n, conv(r[i] ?? '')])));
  } else data = rows.map((r) => r.map(conv));
  return JSON.stringify(data, null, indent);
}
