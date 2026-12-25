import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatJson, lineCol } from '../src/lib/json.js';
import { parseCsv, toCsv, jsonToCsv, csvToJson, detectDelimiter } from '../src/lib/csv.js';
import { encodeBase64, decodeBase64, bytesToBase64, base64ToBytes, encodeUrl, decodeUrl, parseUrl } from '../src/lib/encoding.js';
import { decodeJwt, verifyJwt, claimTimes } from '../src/lib/jwt.js';
import { parseCron, describeCron, nextRuns } from '../src/lib/cron.js';
import { diffLines, diffStats, toUnified } from '../src/lib/diff.js';
import { uuidV4, uuidV7, inspectUuid, md5, allHashes, parseTime, CASES, lorem, words } from '../src/lib/misc.js';
import { runRegex } from '../src/lib/regex.js';

const te = new TextEncoder();

test('JSON: format, minify, sort keys, and error line/column', () => {
  assert.equal(formatJson('{"b":1,"a":[1,2]}').output, '{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}');
  assert.equal(formatJson('{ "a" : 1 }', { mode: 'minify' }).output, '{"a":1}');
  assert.equal(formatJson('{"b":1,"a":{"d":1,"c":2}}', { mode: 'minify', sortKeys: true }).output, '{"a":{"c":2,"d":1},"b":1}');
  const bad = formatJson('{\n  "a": 1,\n  "b": ,\n}');
  assert.equal(bad.ok, false);
  assert.equal(bad.error.line, 3);
  assert.ok(bad.error.col >= 7 && bad.error.col <= 8, `col ${bad.error.col}`);
  assert.equal(formatJson('{"a":').ok, false);
  assert.deepEqual(lineCol('ab\ncd', 4), { line: 2, col: 2 });
});

test('JSON: formatting changes only the whitespace', () => {
  const src = String.raw`{"order_id":12345678901234567890,"price":1.10,"b":1,"2":"x","tag":"a","tag":"b","big":1e400,"s":"a, {b}: [\"c\"] \\","u":"\u00e9\/","e":{},"l":[ ],"n":[-0,1E5,null,true]}`;
  const min = src.replace('[ ]', '[]');
  assert.equal(formatJson(src, { mode: 'minify' }).output, min);
  assert.equal(formatJson(formatJson(src).output, { mode: 'minify' }).output, min);
  assert.equal(formatJson(src).stats.keys, 12, 'a repeated key counts twice');
  assert.equal(formatJson('{"b":1.0,"10":1,"a":{"d":2,"c":1},"2":[{"z":1,"y":2}],"b":2.0}', { mode: 'minify', sortKeys: true }).output,
    '{"10":1,"2":[{"y":2,"z":1}],"a":{"c":1,"d":2},"b":1.0,"b":2.0}');
  // Where nothing special is involved, the layout is the one of JSON.stringify.
  for (const v of [null, 'x', 3, [], {}, [[]], [{}], { a: [] }, { a: { b: [1, { c: 'é "q" \\ \n' }] }, d: [[1, 2], [3]] }]) {
    for (const [indent, arg] of [[2, 2], [4, 4], ['tab', '\t'], ['2', 2]]) assert.equal(formatJson(JSON.stringify(v), { indent }).output, JSON.stringify(v, null, arg));
    assert.equal(formatJson(JSON.stringify(v, null, 3), { mode: 'minify' }).output, JSON.stringify(v));
  }
});

test('CSV: quotes, embedded commas and newlines, round trip', () => {
  const rows = parseCsv('name,quote\r\n"Doe, Jane","She said ""hi""\nthen left"\nBob,ok');
  assert.deepEqual(rows, [['name', 'quote'], ['Doe, Jane', 'She said "hi"\nthen left'], ['Bob', 'ok']]);
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.throws(() => parseCsv('"unclosed'), /never closed/);
});

test('JSON ⇄ CSV: nested objects flatten, types are inferred', () => {
  const csv = jsonToCsv('[{"id":1,"user":{"name":"Asha"},"tags":["a","b"]},{"id":2,"extra":true}]');
  assert.equal(csv, 'id,user.name,tags,extra\r\n1,Asha,a; b,\r\n2,,,true');
  const json = JSON.parse(csvToJson('id,name,active\n1,Asha,true\n2,"Ravi, K",false'));
  assert.deepEqual(json, [{ id: 1, name: 'Asha', active: true }, { id: 2, name: 'Ravi, K', active: false }]);
  assert.deepEqual(JSON.parse(csvToJson('a,b\n1,2', { header: false, types: false })), [['a', 'b'], ['1', '2']]);
  assert.equal(JSON.parse(csvToJson('zip\n00123')).at(0).zip, '00123', 'leading zeros stay text');
  // Repeated column names are all kept, without taking the name of a real column.
  assert.deepEqual(JSON.parse(csvToJson('name,phone,phone\nAsha,111,222')), [{ name: 'Asha', phone: 111, phone_2: 222 }]);
  assert.deepEqual(JSON.parse(csvToJson('a, a ,a_2,a,,column5,column5\n1,2,3,4,5,6,7')), [{ a: 1, a_3: 2, a_2: 3, a_4: 4, column5: 5, column5_2: 6, column5_3: 7 }]);
});

test('Base64: UTF-8 text, URL-safe, binary detection; URL encoding', () => {
  assert.equal(encodeBase64('héllo ✓'), 'aMOpbGxvIOKckw==');
  assert.equal(decodeBase64('aMOpbGxvIOKckw=='), 'héllo ✓');
  assert.equal(encodeBase64('??>', { urlSafe: true }), 'Pz8-');
  assert.equal(decodeBase64('Pz8-'), '??>');
  assert.equal(decodeBase64('data:text/plain;base64,aGk='), 'hi');
  assert.throws(() => decodeBase64('/w=='), /binary/);
  assert.throws(() => decodeBase64('a$b'), /not valid Base64/);
  assert.deepEqual([...base64ToBytes(bytesToBase64(new Uint8Array([0, 255, 128])))], [0, 255, 128]);
  assert.equal(encodeUrl('a b&c=d/é'), 'a%20b%26c%3Dd%2F%C3%A9');
  assert.equal(encodeUrl('https://x.com/a b?q=1&r=é', 'uri'), 'https://x.com/a%20b?q=1&r=%C3%A9');
  assert.equal(decodeUrl('a+b%26c'), 'a b&c');
  assert.throws(() => decodeUrl('%zz'), /broken/);
  assert.deepEqual(parseUrl('https://x.com/p?a=1&b=two#h').params, [['a', '1'], ['b', 'two']]);
});

// The jwt.io example token, signed with HS256 and the secret "your-256-bit-secret".
const HS = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

test('JWT: decode, claim times, HS256 and RS256 verification', async () => {
  const d = decodeJwt('Bearer ' + HS);
  assert.equal(d.header.alg, 'HS256');
  assert.equal(d.payload.name, 'John Doe');
  assert.equal(claimTimes(d.payload).times.iat, '2018-01-18T01:30:22.000Z');
  assert.equal(await verifyJwt(HS, 'your-256-bit-secret'), true);
  assert.equal(await verifyJwt(HS, 'wrong'), false);
  assert.throws(() => decodeJwt('abc.def'), /three parts/);

  // RS256: sign with a fresh key pair, verify with its PEM public key.
  const s = globalThis.crypto.subtle;
  const kp = await s.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const b64u = (u8) => bytesToBase64(u8, { urlSafe: true });
  const input = `${b64u(te.encode('{"alg":"RS256","typ":"JWT"}'))}.${b64u(te.encode('{"sub":"1"}'))}`;
  const sig = new Uint8Array(await s.sign('RSASSA-PKCS1-v1_5', kp.privateKey, te.encode(input)));
  const spki = new Uint8Array(await s.exportKey('spki', kp.publicKey));
  const pem = `-----BEGIN PUBLIC KEY-----\n${bytesToBase64(spki).match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----`;
  assert.equal(await verifyJwt(`${input}.${b64u(sig)}`, pem), true);
  assert.equal(await verifyJwt(`${input}.${b64u(sig.map((x, i) => (i === 0 ? x ^ 1 : x)))}`, pem), false);
  await assert.rejects(verifyJwt(`${input}.${b64u(sig)}`, 'not a key'), /public key could not be read/);
});

test('cron: parse errors, descriptions and next runs (UTC)', () => {
  assert.throws(() => parseCron('* * * *'), /5 fields/);
  assert.throws(() => parseCron('0 0 * * * *'), /6 fields/);
  assert.throws(() => parseCron('60 * * * *'), /between 0 and 59/);
  assert.equal(describeCron('30 9 * * 1-5'), 'At 09:30, on Monday through Friday.');
  assert.equal(describeCron('*/45 * * * *'), 'At minutes 0 and 45.');
  assert.equal(describeCron('*/7 * * * *'), 'At minutes 0, 7, 14, 21, 28, 35, 42, 49 and 56.');
  assert.equal(describeCron('0 */5 * * *'), 'At 00:00, 05:00, 10:00, 15:00 and 20:00.');
  assert.equal(describeCron('*/1 * * * *'), 'Every minute.');
  assert.equal(describeCron('*/15 * * * *'), 'Every 15 minutes.');
  assert.equal(describeCron('0 * * * *'), 'At the start of every hour.');
  assert.equal(describeCron('0 0 1 */3 *'), 'At 00:00, on the 1st of the month, in every 3 months.');
  assert.equal(describeCron('@weekly'), 'At 00:00, on Sunday.');
  assert.equal(describeCron('0 9,17 * JAN,JUL SUN'), 'At 09:00 and 17:00, on Sunday, in January and July.');
  const from = new Date('2026-12-01T10:07:00Z'); // a Tuesday
  const iso = (e, n = 3) => nextRuns(e, { from, count: n, utc: true }).map((d) => d.toISOString().slice(0, 16));
  assert.deepEqual(iso('*/15 * * * *'), ['2026-12-01T10:15', '2026-12-01T10:30', '2026-12-01T10:45']);
  assert.deepEqual(iso('30 9 * * 1-5'), ['2026-12-02T09:30', '2026-12-03T09:30', '2026-12-04T09:30']);
  assert.deepEqual(iso('0 0 29 2 *', 1), ['2028-02-29T00:00']);
  // day-of-month OR day-of-week when both are set
  assert.deepEqual(iso('0 12 1 * 5', 3), ['2026-12-01T12:00', '2026-12-04T12:00', '2026-12-11T12:00']);
  assert.deepEqual(iso('0 0 * * 7', 1), ['2026-12-06T00:00'], '7 is Sunday too');
});

test('diff: additions, deletions, options and unified output', () => {
  const rows = diffLines('a\nb\nc\nd', 'a\nB\nc\nd\ne');
  assert.deepEqual(rows.map((r) => r.type[0] + r.text), ['sa', 'db', 'aB', 'sc', 'sd', 'ae']);
  assert.deepEqual(diffStats(rows), { added: 2, removed: 1 });
  assert.equal(diffStats(diffLines('a\nb', 'A\nb', { ignoreCase: true })).added, 0);
  assert.equal(diffStats(diffLines('a  b', 'a b', { ignoreWhitespace: true })).added, 0);
  assert.match(toUnified(rows), /^ a\n-b\n\+B/);
  assert.equal(diffLines('x', 'x').every((r) => r.type === 'same'), true);
});

test('hashes against known vectors', async () => {
  assert.equal(md5(te.encode('')), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5(te.encode('The quick brown fox jumps over the lazy dog')), '9e107d9d372bb6826bd81d3542a419d6');
  assert.equal(md5(te.encode('a'.repeat(1000))), 'cabe45dcc9ae5b66ba86600cca6b8ba8');
  const h = await allHashes(te.encode('abc'));
  assert.equal(h['SHA-1'], 'a9993e364706816aba3e25717850c26c9cd0d89d');
  assert.equal(h['SHA-256'], 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(h.MD5, '900150983cd24fb0d6963f7d28e17f72');
});

test('UUIDs, timestamps, case conversion, lorem', () => {
  const v4 = uuidV4(), v7 = uuidV7(Date.UTC(2026, 11, 1));
  assert.match(v4, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(v7, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(inspectUuid(v7), { version: 7, time: '2026-12-01T00:00:00.000Z' });
  assert.ok(uuidV7(1) < uuidV7(2), 'v7 sorts by time');
  assert.equal(inspectUuid('nope'), null);

  assert.equal(parseTime('1735689600').toISOString(), '2025-01-01T00:00:00.000Z');
  assert.equal(parseTime('1735689600000').toISOString(), '2025-01-01T00:00:00.000Z');
  assert.equal(parseTime('2025-01-01T00:00:00Z').getTime(), 1735689600000);
  assert.throws(() => parseTime('not a date'), /could not be read/);

  assert.deepEqual(words('parseHTTPResponse_code-value'), ['parse', 'HTTP', 'Response', 'code', 'value']);
  assert.equal(CASES.camelCase('Hello world-foo'), 'helloWorldFoo');
  assert.equal(CASES.snake_case('helloWorldFoo'), 'hello_world_foo');
  assert.equal(CASES.CONSTANT_CASE('max retry count'), 'MAX_RETRY_COUNT');
  assert.equal(CASES['Title Case']('the quick-brown fox'), 'The Quick-Brown Fox');

  assert.match(lorem({ unit: 'words', count: 5 }), /^lorem ipsum( \w+){3}$/);
  assert.equal(lorem({ unit: 'paragraphs', count: 3 }).split('\n\n').length, 3);
});

test('regex: groups, named groups, flags, replace, empty matches, errors', () => {
  const r = runRegex({ pattern: '(\\w+)@(?<host>\\w+)\\.com', flags: 'g', text: 'a@x.com, b@y.com', replace: '$<host>' });
  assert.equal(r.matches.length, 2);
  assert.equal(r.matches[1].groups[0].text, 'b');
  assert.equal(r.matches[0].named[0].text, 'x');
  assert.equal(r.replaced, 'x, y');
  assert.equal(runRegex({ pattern: 'A', flags: 'gi', text: 'aAa' }).matches.length, 3);
  assert.equal(runRegex({ pattern: 'x*', flags: 'g', text: 'ab' }).matches.length, 3, 'empty matches do not loop forever');
  assert.equal(runRegex({ pattern: '(', flags: 'g', text: '' }).ok, false);
});
