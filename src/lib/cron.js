// Standard 5-field cron expressions (minute hour day-of-month month day-of-week):
// parse, explain in plain English, and list the next run times. No dependencies.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = Object.fromEntries(MONTHS.map((m, i) => [m.slice(0, 3).toUpperCase(), i + 1]));
const DAY_NAMES = Object.fromEntries(DAYS.map((d, i) => [d.slice(0, 3).toUpperCase(), i]));

const MACROS = {
  '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *',
};

const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12, names: MONTH_NAMES },
  { name: 'day of week', min: 0, max: 7, names: DAY_NAMES },
];

class CronError extends Error {}

function num(tok, f) {
  const t = tok.toUpperCase();
  if (f.names && t in f.names) return f.names[t];
  if (!/^\d+$/.test(tok)) throw new CronError(`"${tok}" is not a valid ${f.name}.`);
  const n = Number(tok);
  if (n < f.min || n > f.max) throw new CronError(`${f.name[0].toUpperCase() + f.name.slice(1)} must be between ${f.min} and ${f.max}; got ${n}.`);
  return n;
}

function parseField(raw, f) {
  const values = new Set();
  const parts = raw.split(',');
  for (const part of parts) {
    if (!part) throw new CronError(`The ${f.name} field has an empty item.`);
    const [range, stepTxt] = part.split('/');
    let step = 1;
    if (stepTxt !== undefined) {
      if (!/^\d+$/.test(stepTxt) || Number(stepTxt) < 1) throw new CronError(`"${stepTxt}" is not a valid step in the ${f.name} field.`);
      step = Number(stepTxt);
    }
    let lo, hi;
    if (range === '*') { lo = f.min; hi = f.max === 7 ? 6 : f.max; }
    else if (range.includes('-')) {
      const [a, b] = range.split('-');
      lo = num(a, f); hi = num(b, f);
      if (lo > hi) throw new CronError(`The range ${range} in the ${f.name} field runs backwards.`);
    } else {
      lo = num(range, f);
      hi = stepTxt !== undefined ? (f.max === 7 ? 6 : f.max) : lo;
    }
    for (let v = lo; v <= hi; v += step) values.add(f.max === 7 && v === 7 ? 0 : v);
  }
  return { raw, any: raw === '*', values: [...values].sort((a, b) => a - b), set: values };
}

/** Parses an expression into fields, or throws an Error with a plain-English message. */
export function parseCron(expr) {
  let text = String(expr ?? '').trim().replace(/\s+/g, ' ');
  if (!text) throw new CronError('Type a cron expression, for example */15 * * * *.');
  if (text.startsWith('@')) {
    if (text.toLowerCase() === '@reboot') throw new CronError('@reboot runs once when the machine starts, so it has no schedule to show.');
    const m = MACROS[text.toLowerCase()];
    if (!m) throw new CronError(`${text} is not a known shortcut. Try @hourly, @daily, @weekly, @monthly or @yearly.`);
    text = m;
  }
  const parts = text.split(' ');
  if (parts.length === 6) throw new CronError('This has 6 fields. Standard cron has 5 (minute hour day month weekday); a 6th usually means seconds or a year, which this tool does not handle.');
  if (parts.length !== 5) throw new CronError(`Cron needs 5 fields (minute hour day month weekday); this has ${parts.length}.`);
  const [minute, hour, dom, month, dow] = parts.map((p, i) => parseField(p, FIELDS[i]));
  return { minute, hour, dom, month, dow, normalized: text };
}

// ---- plain English -----------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');
const joinList = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th'}`;

/** Describes one comma-separated field using its original text, e.g. "every 15 minutes", "Monday through Friday". */
function phrase(field, kind) {
  const label = (v) => (kind === 'dow' ? DAYS[v] : kind === 'month' ? MONTHS[v - 1] : kind === 'dom' ? ordinal(v) : String(v));
  const items = field.raw.split(',').map((part) => {
    const [range, step] = part.split('/');
    const unit = { minute: 'minute', hour: 'hour', dom: 'day', month: 'month', dow: 'day' }[kind];
    if (range === '*' && step) return `every ${step} ${unit}s`;
    const fld = FIELDS[{ minute: 0, hour: 1, dom: 2, month: 3, dow: 4 }[kind]];
    if (range.includes('-')) {
      const [a, b] = range.split('-').map((x) => num(x, fld) % (kind === 'dow' ? 7 : 1000));
      return step ? `every ${step} ${unit}s from ${label(a)} through ${label(b)}` : `${label(a)} through ${label(b)}`;
    }
    const v = num(range, fld) % (kind === 'dow' ? 7 : 1000);
    return step ? `every ${step} ${unit}s starting at ${label(v)}` : label(v);
  });
  return joinList(items);
}

// Steps restart at each hour or day. Describe uneven steps as their
// actual clock values, using the same wording as an explicit list.
function clockField(field, period) {
  if (!/^\*\/\d+$/.test(field.raw)) return field;
  const step = Number(field.raw.slice(2));
  if (step === 1) return { ...field, raw: '*', any: true };
  if (period % step !== 0) return { ...field, raw: field.values.join(',') };
  return field;
}

export function describeCron(expr) {
  const c = typeof expr === 'string' ? parseCron(expr) : expr;
  const { dom, month, dow } = c;
  const minute = clockField(c.minute, 60);
  const hour = clockField(c.hour, 24);
  const single = (f) => !f.any && f.values.length === 1 && !f.raw.includes('/') && !f.raw.includes('-');
  const plainList = (f) => !f.any && !/[/-]/.test(f.raw);
  let time;
  if (single(minute) && plainList(hour) && hour.values.length <= 6) {
    time = `At ${joinList(hour.values.map((h) => `${pad(h)}:${pad(minute.values[0])}`))}`;
  } else {
    const m = minute.any ? 'Every minute' : single(minute) ? (minute.values[0] === 0 ? 'At the start of' : `At minute ${minute.values[0]} past`) : /^\*\/\d+$/.test(minute.raw) ? `Every ${minute.raw.split('/')[1]} minutes` : `At minutes ${phrase(minute, 'minute')}`;
    let h = '';
    if (hour.any) h = single(minute) ? ' every hour' : '';
    else if (/^\*\/\d+$/.test(hour.raw)) h = `${single(minute) ? '' : ','} every ${hour.raw.split('/')[1]} hours`;
    else if (/^\d+-\d+$/.test(hour.raw)) {
      const [a, b] = hour.raw.split('-').map(Number);
      h = single(minute) ? ` every hour from ${pad(a)}:00 through ${pad(b)}:00` : `, between ${pad(a)}:00 and ${pad(b)}:59`;
    } else h = `${single(minute) ? ' hour' : ', during hour'}${hour.values.length > 1 ? 's' : ''} ${joinList(hour.values.map(String))}`;
    time = m + h;
    if (single(minute) && minute.values[0] === 0 && hour.any) time = 'At the start of every hour';
  }
  const bits = [time];
  const domTxt = dom.any ? '' : /^\*\/\d+$/.test(dom.raw) ? `every ${dom.raw.split('/')[1]} days` : `on the ${phrase(dom, 'dom')} of the month`;
  const dowTxt = dow.any ? '' : `on ${phrase(dow, 'dow')}`;
  if (domTxt && dowTxt) bits.push(`${domTxt} or ${dowTxt}`);
  else if (domTxt || dowTxt) bits.push(domTxt || dowTxt);
  if (!month.any) bits.push(`in ${phrase(month, 'month')}`);
  return bits.join(', ') + '.';
}

// ---- next run times ------------------------------------------------------------

/**
 * The next `count` times the expression fires after `from`. utc: use UTC instead of local time.
 * Uses the usual cron rule: when both day-of-month and day-of-week are restricted, either can match.
 */
export function nextRuns(expr, { from = new Date(), count = 5, utc = false } = {}) {
  const c = typeof expr === 'string' ? parseCron(expr) : expr;
  const g = utc
    ? { Y: 'getUTCFullYear', M: 'getUTCMonth', D: 'getUTCDate', W: 'getUTCDay', h: 'getUTCHours', m: 'getUTCMinutes' }
    : { Y: 'getFullYear', M: 'getMonth', D: 'getDate', W: 'getDay', h: 'getHours', m: 'getMinutes' };
  const make = (y, mo, d, h = 0, mi = 0) => (utc ? new Date(Date.UTC(y, mo, d, h, mi)) : new Date(y, mo, d, h, mi));
  const dayOk = (t) => {
    const d = c.dom.set.has(t[g.D]());
    const w = c.dow.set.has(t[g.W]());
    if (c.dom.any && c.dow.any) return true;
    if (c.dom.any) return w;
    if (c.dow.any) return d;
    return d || w;
  };
  const out = [];
  let t = new Date(Math.floor(from.getTime() / 60000) * 60000 + 60000);
  const limit = from.getTime() + 5 * 366 * 24 * 3600 * 1000;
  while (out.length < count && t.getTime() < limit) {
    if (!c.month.set.has(t[g.M]() + 1)) { t = make(t[g.Y](), t[g.M]() + 1, 1); continue; }
    if (!dayOk(t)) { t = make(t[g.Y](), t[g.M](), t[g.D]() + 1); continue; }
    if (!c.hour.set.has(t[g.h]())) { t = make(t[g.Y](), t[g.M](), t[g.D](), t[g.h]() + 1); continue; }
    if (!c.minute.set.has(t[g.m]())) { t = new Date(t.getTime() + 60000); continue; }
    out.push(new Date(t));
    t = new Date(t.getTime() + 60000);
  }
  return out;
}
