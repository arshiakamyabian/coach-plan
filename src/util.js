// ---------- DOM ----------
// Text always goes in as text nodes, so nothing a coach types can become markup.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k != null && k !== false && k !== ''));
  return el;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------- Numbers and Persian text ----------
const FA = '۰۱۲۳۴۵۶۷۸۹', AR = '٠١٢٣٤٥٦٧٨٩';
const toLatin = s => String(s ?? '').replace(/[۰-۹]/g, d => FA.indexOf(d)).replace(/[٠-٩]/g, d => AR.indexOf(d));
const faDigits = s => String(s).replace(/\d/g, d => FA[d]);

// Reads what a coach may type as a number: ۲٬۱۵۰  2,150  2.5  ۲٫۵  ۲/۵. Anything else is NaN.
function num(s) {
  const t = toLatin(s).trim().replace(/[٬،,](?=\d{3}(\D|$))/g, '').replace(/[٫٬،,/]/g, '.');
  return /^\d+(\.\d+)?$/.test(t) ? parseFloat(t) : NaN;
}
const fmt = n => n.toLocaleString('fa-IR', { maximumFractionDigits: 1 });

// Free text for the PDF: Persian digits, "8-12" becomes "۸ تا ۱۲", "12-10-8" becomes "۱۲، ۱۰، ۸".
// Latin text (RPE 8) and words with Latin letters (D3) stay as typed. No regex lookbehind: older iPhones cannot parse it.
const PERSIAN = /[\u0620-\u064A\u066E-\u06D3]/;
function fa(s) {
  const raw = toLatin(s).trim();
  if (/[A-Za-z]{2}/.test(raw) && !PERSIAN.test(raw)) return raw; // "RPE 8", "1 bowl"
  const t = raw
    .replace(/(\d)\s*[xX*×]\s*(?=\d)/g, '$1×')
    .replace(/(^|[^\d.\-–])(\d{1,3}(?:[-–]\d{1,3}){2,6})(?![\d\-–])/g, (_, a, b) => a + b.split(/[-–]/).join('، '))
    .replace(/(^|[^\d.\-–])(\d{1,5}(?:\.\d+)?)\s*[-–]\s*(\d{1,5}(?:\.\d+)?)(?!\d|\.\d|[-–]\d)/g, '$1$2 تا $3');
  return faWords(t);
}
const faWords = t => t.split(/(\s+)/).map(w => /[A-Za-z]/.test(w) ? w : faDigits(w.replace(/(\d)\.(?=\d)/g, '$1٫'))).join('');
// Adds the unit only when the coach typed a bare number or range.
function unit(v, u) {
  const t = String(v ?? '').trim();
  if (!t) return '';
  const n = num(t);
  if (!isNaN(n)) return `${fmt(n)} ${u}`;
  return /^[\d.,٬٫،/\s\-–]+$/.test(toLatin(t)) ? `${fa(t)} ${u}` : fa(t);
}
const amount = v => { const n = num(v); return isNaN(n) ? fa(v) : fmt(n); };

// ---------- Jalali calendar (via the browser's own calendar data) ----------
const jFmt = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const DAY_MS = 864e5;
function toJalali(date) {
  const p = Object.fromEntries(jFmt.formatToParts(date).map(x => [x.type, parseInt(x.value, 10)]));
  return { y: p.year, m: p.month, d: p.day };
}
function fromJalali({ y, m, d }) {
  const guess = Date.UTC(y + 621, 2, 21, 12) + ((m <= 6 ? (m - 1) * 31 : 186 + (m - 7) * 30) + d - 1) * DAY_MS;
  for (const off of [0, -1, 1, -2, 2]) {
    const t = new Date(guess + off * DAY_MS), j = toJalali(t);
    if (j.y === y && j.m === m && j.d === d) return t;
  }
  return d > 29 ? fromJalali({ y, m, d: d - 1 }) : null; // 30 Esfand in a normal year, 31 in a 30-day month
}
const today = () => { const n = new Date(); return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate(), 12)); };
const addDays = (date, n) => new Date(date.getTime() + n * DAY_MS);
const dateText = (date, year = true) => { const j = toJalali(date); return `${faDigits(j.d)} ${MONTHS[j.m - 1]}${year ? ' ' + faDigits(j.y) : ''}`; };

// ---------- Colour ----------
const INK = '#171a20';
const rgbOf = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = rgbOf(a), y = rgbOf(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lum = c => { const [r, g, b] = rgbOf(c).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };

// Everything the PDF needs from the coach's one colour. All values are solid, and text stays readable on any pick.
function palette(a) {
  const on = contrast('#ffffff', a) >= 4.5 || contrast('#ffffff', a) > contrast('#000000', a) ? '#ffffff' : '#000000'; // pure black, so mid-tones still reach 4.5:1
  const light = on === '#ffffff';
  const plate = !light ? mix(a, '#ffffff', .34) : lum(a) < .03 ? mix(a, '#ffffff', .13) : mix(a, '#000000', .2);
  let text = a;
  while (contrast(text, mix('#ffffff', a, .08)) < 4.5) text = mix(text, '#000000', .06);
  return {
    '--a': a, '--on': on, '--a-text': text,
    '--on-dim': mix(a, on, .84), '--plate': plate, '--hub': mix(plate, light ? '#000000' : '#ffffff', light ? .14 : .4),
    '--ring': mix(a, on, .34), '--soft': mix('#ffffff', a, .07), '--soft2': mix('#ffffff', a, .15),
    '--m2': mix('#ffffff', a, .56), '--m3': mix('#ffffff', a, .28),
  };
}
