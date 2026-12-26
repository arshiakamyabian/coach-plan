// Turns one client into finished A4 pages (plain DOM). The preview shows these and the PDF is drawn from them.
const filled = v => String(v ?? '').trim() !== '';
const linesOf = s => String(s ?? '').split('\n').map(x => x.trim()).filter(Boolean);
const safeUrl = u => { try { const x = new URL(/^[a-z]+:/i.test(u.trim()) ? u.trim() : 'https://' + u.trim()); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : null; } catch { return null; } };

const realExercises = d => d.ex.filter(e => filled(e.n));
const realDays = c => c.days.filter(d => realExercises(d).length || filled(d.title));
const realFoods = m => m.items.filter(i => filled(i.f));
const realMeals = c => c.meals.filter(m => realFoods(m).length);
const realSupps = c => c.supps.filter(s => filled(s.n));
const dayName = (d, i) => d.day === '' ? `جلسه ${faDigits(i + 1)}` : DAYS[d.day];

// Calories per gram: protein 4, carbohydrate 4, fat 9.
function macroCalories(c) {
  const g = [num(c.p), num(c.c), num(c.f)];
  if (g.some(isNaN)) return null;
  const k = [g[0] * 4, g[1] * 4, g[2] * 9], sum = k[0] + k[1] + k[2];
  return sum ? { k, sum } : null;
}
function planDates(c) {
  const start = fromJalali(c.start), weeks = Math.round(num(c.weeks));
  if (!start) return null;
  return weeks >= 1 ? { start, weeks, end: addDays(start, weeks * 7 - 1) } : { start };
}

// User text, kept apart from the text around it. The direction is set by hand: left to "auto", a value with only
// numbers such as "۱۲، ۱۰، ۸" would run left to right and a Persian reader would see the sets in reverse order.
const iso = v => h('bdi', { dir: /[A-Za-z]/.test(v) && !PERSIAN.test(v) ? 'ltr' : 'rtl' }, v);

function buildPages(coach, c, stage) {
  stage.replaceChildren();
  for (const [k, v] of Object.entries(palette(coach.color))) stage.style.setProperty(k, v);
  const T = (tag, cls, v) => h(tag, { class: cls }, iso(v));

  const days = realDays(c), meals = realMeals(c), supps = realSupps(c), when = planDates(c);
  const hasFood = meals.length || filled(c.kcal);
  const kind = days.length && hasFood ? 'برنامه تمرین و تغذیه' : hasFood ? 'برنامه غذایی' : 'برنامه تمرینی';
  const name = c.name.trim() || 'نام شاگرد';
  const size = (s, a, b) => s.length > b ? 'small' : s.length > a ? 'mid' : '';

  // ---- Page furniture ----
  const band = () => {
    const span = when && (when.end ? `${dateText(when.start, toJalali(when.start).y !== toJalali(when.end).y)} تا ${dateText(when.end)}` : `شروع: ${dateText(when.start)}`);
    let big, cap, top;
    if (filled(c.kcal)) [top, big, cap] = ['کالری روزانه', amount(c.kcal), 'کیلوکالری'];
    else if (when?.weeks) [top, big, cap] = ['مدت برنامه', fmt(when.weeks), 'هفته'];
    return h('header', { class: 'band' },
      h('div', { class: 'plate' }, h('div', { class: 'rim' }, h('div', { class: 'hub' },
        big && [h('div', { class: 'cap' }, top), h('div', { class: 'big ' + size(big, 6, 10) }, iso(big)), h('div', { class: 'cap' }, cap)]))),
      h('div', { class: 'coach' },
        coach.logo && h('img', { src: coach.logo, alt: '' }),
        h('div', {}, T('b', '', coach.name.trim() || 'نام مربی'), filled(coach.title) && T('span', '', fa(coach.title)))),
      h('div', { class: 'client' },
        h('div', { class: 'kind' }, kind),
        T('h1', size(name, 13, 24), name),
        filled(c.goal) && T('div', 'goal', fa(c.goal)),
        span && h('div', { class: 'when' }, span + (when.weeks ? `، ${fmt(when.weeks)} هفته` : ''))));
  };
  const run = title => h('div', { class: 'run' },
    h('div', {}, T('b', '', name)),
    h('div', {}, title + (filled(c.kcal) ? `، روزانه ${amount(c.kcal)} کیلوکالری` : '')));
  const foot = () => {
    const ig = coach.instagram.trim().replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '');
    const tel = toLatin(coach.phone).trim();
    return h('footer', { class: 'foot' },
      h('div', {}, T('b', '', coach.name.trim() || 'نام مربی'),
        tel && h('a', { href: 'tel:' + tel.replace(/[^\d+]/g, '') }, h('bdi', { dir: 'ltr' }, faDigits(tel))),
        ig && h('a', { href: 'https://instagram.com/' + encodeURIComponent(ig) }, h('bdi', { dir: 'ltr' }, '@' + ig))),
      h('div', { class: 'pg' }));
  };

  // ---- Page flow ----
  const pages = [];
  let body, title;
  const open = (sec, first) => {
    body = h('div', { class: first ? 'body first' : 'body' });
    const page = h('section', { class: 'page', 'data-sec': sec }, first ? band() : run(title), body, foot());
    stage.append(page);
    pages.push(page);
  };
  // A new section starts on a new page, unless page 1 has nothing under its header yet.
  const begin = sec => { if (pages.length === 1 && !body.children.length) body.classList.add('start'); else open(sec); };
  const edge = el => el.getBoundingClientRect().bottom;
  const used = () => body.lastElementChild ? edge(body.lastElementChild) - body.getBoundingClientRect().top : 0;
  const over = () => edge(body.lastElementChild) > edge(body) + .5;

  // Places a block. If it does not fit it moves to a new page whole; only blocks taller than a page are split by row.
  function put(el, sec, lead) {
    const add = () => body.append(...[lead, el].flat().filter(Boolean));
    const before = used();
    add();
    if (!over()) return;
    const capacity = 1123 - 56 - 24 - 66; // page minus .run, .body padding and .foot in plan.css
    const tall = [lead, el].flat().filter(Boolean).reduce((s, x) => s + x.offsetHeight + 28, 0) > capacity;
    if (before > 0 && !(tall && body.clientHeight - before > capacity * .4)) {
      [lead, el].flat().forEach(x => x?.remove());
      open(sec);
      add();
      if (!over()) return;
    }
    const rows = [...el.querySelectorAll(':scope>.row')];
    const rest = el.cloneNode(true);
    el.querySelectorAll(':scope>.tail').forEach(x => x.remove());
    let keep = rows.length;
    while (keep > 1 && over()) rows[--keep].remove();
    if (keep === rows.length && !rest.querySelector(':scope>.tail')) return; // one row fills the page: nothing left to split
    [...rest.querySelectorAll(':scope>.row')].slice(0, keep).forEach(x => x.remove());
    rest.querySelectorAll(':scope>.once').forEach(x => x.remove());
    rest.querySelectorAll('.cont').forEach(x => { x.textContent = '(ادامه)'; });
    open(sec);
    put(rest, sec);
  }
  const lead = (t, sub) => h('div', { class: 'lead' }, h('h2', {}, t), sub && h('p', {}, sub));

  // ---- Page 1 ----
  title = kind;
  open('cover', true);
  const facts = [['سن', unit(c.age, 'سال')], ['قد', unit(c.height, 'سانتی‌متر')], ['وزن فعلی', unit(c.weight, 'کیلوگرم')], ['وزن هدف', unit(c.target, 'کیلوگرم')], ['سطح', c.level]].filter(x => x[1]);
  if (facts.length) put(h('div', { class: 'facts' }, facts.map(([k, v]) => h('div', {}, h('span', {}, k), T('b', '', v)))), 'cover');

  const mk = macroCalories(c);
  const macros = [['پروتئین', c.p], ['کربوهیدرات', c.c], ['چربی', c.f]];
  if (macros.some(m => filled(m[1]))) {
    put(h('div', { class: 'macros' }, h('h3', {}, 'پروتئین، کربوهیدرات و چربی روزانه'),
      mk ? h('div', { class: 'bar' }, mk.k.map((k, i) => k > 0 && h('i', { class: 'c' + (i + 1), style: `flex:${k} 1 0` }))) : h('div', { style: 'height:8px' }),
      h('div', { class: 'mcols' }, macros.map(([n, v], i) => filled(v) && h('div', {},
        h('div', { class: 'k' }, h('i', { class: 'c' + (i + 1) }), n),
        h('div', { class: 'v' }, iso(amount(v)), h('small', {}, ' گرم')),
        mk && h('div', { class: 's' }, `${fmt(Math.round(mk.k[i] / mk.sum * 100))}٪ کالری روز`))))), 'cover');
  }

  const habits = [['آب', unit(c.water, 'لیتر')], ['پیاده‌روی', unit(c.steps, 'قدم')], ['خواب', unit(c.sleep, 'ساعت')], ['هوازی', unit(c.cardio, 'دقیقه')]].filter(x => x[1]);
  const fixed = days.some(d => d.day !== '');
  const week = !days.length ? [] : (fixed ? DAYS.map((n, i) => [n, days.filter(d => d.day === String(i))]).map(([n, l]) => [n, l.map(d => fa(d.title) || 'تمرین').join(' + ')]) : [])
    .concat(days.map((d, i) => d.day === '' ? [dayName(d, i), fa(d.title) || 'تمرین'] : null).filter(Boolean));
  const right = week.length && h('div', { class: 'week' }, h('h3', {}, fixed ? 'هفته در یک نگاه' : 'جلسه‌های تمرین'),
    h('div', { class: 'list' }, week.map(([d, w]) => h('div', { class: w ? 'on' : '' }, h('span', { class: 'd' }, d), T('span', 'w', w || 'استراحت')))));
  const left = (habits.length || filled(c.limits)) && h('div', { class: 'habits' },
    habits.length && [h('h3', {}, 'آب، خواب و فعالیت'), h('div', { class: 'list' }, habits.map(([d, w]) => h('div', {}, h('span', { class: 'd' }, d), T('span', 'w', w))))],
    filled(c.limits) && [h('h3', { style: habits.length ? 'margin-top:14px' : null }, 'مراقب باشید'), T('p', 'say', fa(c.limits))]);
  if (right || left) put(h('div', { class: 'two' }, right, left), 'cover');
  // The message belongs on page 1. When it does not fit there it opens the notes page instead of taking a page of its own.
  let say = filled(c.message) && h('div', {}, h('h3', {}, 'پیام مربی'), linesOf(c.message).map(p => T('p', 'say', fa(p))), filled(coach.name) && T('p', 'sign', coach.name.trim()));
  if (say) {
    body.append(say);
    if (over()) say.remove(); else say = null;
  }

  // ---- Training ----
  if (days.length) {
    title = 'برنامه تمرینی';
    begin('train');
    const intro = lead('برنامه تمرینی', `${fmt(days.length)} جلسه در هفته`);
    days.forEach((d, i) => {
      const ex = realExercises(d);
      const cols = [['s', 'ست', '58px', fa], ['r', 'تکرار', '112px', fa], ['w', 'وزنه', '92px', v => unit(v, 'کیلو')], ['t', 'استراحت', '92px', v => unit(v, 'ثانیه')]].filter(([k]) => ex.some(e => filled(e[k])));
      const grid = `grid-template-columns:30px 1fr ${cols.map(x => x[2]).join(' ')}`;
      const el = h('div', { class: 'day' },
        h('div', { class: 'dayhead' }, h('div', { class: 'tag' }, dayName(d, i)),
          h('div', { class: 't' }, h('span', {}, iso(fa(d.title) || 'تمرین'), ' ', h('span', { class: 'cont' }))),
          ex.length > 0 && h('div', { class: 'n' }, `${fmt(ex.length)} حرکت`)),
        filled(d.warm) && h('div', { class: 'aux top once' }, h('b', {}, 'گرم کردن'), T('span', '', fa(d.warm))),
        ex.length > 0 && h('div', { class: 'ex cols', style: grid }, h('span'), h('span', {}, 'حرکت'), cols.map(x => h('span', { class: 'c' }, x[1]))),
        ex.map((e, n) => {
          const url = filled(e.url) && safeUrl(e.url);
          return h('div', { class: 'ex row' + (n === ex.length - 1 && !filled(d.cool) ? ' last' : ''), style: grid },
            h('span', { class: 'i' }, faDigits(n + 1)),
            h('div', {}, T('div', 'x', fa(e.n)), filled(e.note) && T('div', 'o', fa(e.note)), url && h('a', { class: 'vid', href: url }, 'دیدن ویدیوی حرکت')),
            cols.map(([k, , , f]) => { const v = f(e[k]); return h('div', { class: 'c q' + (v.length > 9 ? ' long' : '') }, iso(v || '—')); }));
        }),
        filled(d.cool) && h('div', { class: 'aux tail' }, h('b', {}, 'پایان جلسه'), T('span', '', fa(d.cool))));
      put(el, 'train', i ? null : intro);
    });
  }

  // ---- Food ----
  if (meals.length) {
    title = 'برنامه غذایی';
    begin('food');
    const swaps = meals.some(m => realFoods(m).some(i => filled(i.s)));
    const g = [['پروتئین', c.p], ['کربوهیدرات', c.c], ['چربی', c.f]].filter(m => filled(m[1])).map(([n, v]) => `${n} ${unit(v, 'گرم')}`).join('، ');
    const cell = (a, b, s) => h('div', { class: 'food' }, a, b, swaps ? s : h('span'));
    const intro = [
      lead('برنامه غذایی', [filled(c.kcal) && `روزانه ${amount(c.kcal)} کیلوکالری`, g].filter(Boolean).join('، ')),
      h('div', { class: 'meal head' }, h('span', {}, 'وعده'), cell(h('span', {}, 'غذا'), h('span', {}, 'مقدار'), h('span', {}, 'جایگزین'))),
    ];
    meals.forEach((m, i) => put(h('div', { class: 'meal' },
      h('div', {}, T('div', 'name', fa(m.name) || 'وعده'),
        filled(m.time) && h('div', { class: 'm' }, 'ساعت ', iso(fa(m.time))),
        filled(m.kcal) && h('div', { class: 'm' }, iso(unit(m.kcal, 'کیلوکالری')))),
      h('div', {}, realFoods(m).map(f => cell(T('span', 'f', fa(f.f)), T('span', '', fa(f.a)), T('span', 's', fa(f.s)))))), 'food', i ? null : intro));
  }
  if (supps.length) {
    if (!meals.length) { title = 'مکمل‌ها'; begin('food'); }
    put(h('div', { class: 'supps' }, h('h3', { class: 'once' }, 'مکمل‌ها'),
      h('div', { class: 'supp cols' }, h('span', {}, 'نام'), h('span', {}, 'مقدار'), h('span', {}, 'زمان مصرف')),
      supps.map(s => h('div', { class: 'supp row' }, T('span', 'f', fa(s.n)), T('span', '', fa(s.a)), T('span', '', fa(s.t))))), 'food');
  }

  // ---- Notes and tracking ----
  const tips = linesOf(c.notes);
  const track = c.track && when?.weeks;
  title = 'راهنما و پیگیری';
  if (tips.length || track || say) begin('notes');
  if (say) put(say, 'notes');
  tips.forEach((t, i) => put(h('div', { class: 'tip' }, h('i'), T('p', '', fa(t.replace(/^[-•*]\s*/, '')))), 'notes', i ? null : lead('راهنمای اجرای برنامه')));
  if (track) {
    const table = h('div', { class: 'track' }, h('h3', { class: 'once' }, 'پیگیری هفتگی'),
      h('div', { class: 'tr cols' }, ['هفته', 'تاریخ', 'وزن', 'دور کمر', 'جلسه انجام‌شده', 'توضیح'].map(x => h('div', {}, x))),
      Array.from({ length: Math.min(when.weeks, 26) }, (_, i) => h('div', { class: 'tr row' },
        h('div', {}, faDigits(i + 1)), h('div', {}, `${dateText(addDays(when.start, i * 7), false)} تا ${dateText(addDays(when.start, i * 7 + 6), false)}`), h('div'), h('div'), h('div'), h('div'))));
    put(table, 'notes');
  }
  put(h('p', { class: 'legal' }, 'این برنامه فقط برای شخص نام‌برده نوشته شده و جای توصیه پزشک را نمی‌گیرد. اگر بیماری زمینه‌ای، بارداری یا آسیب‌دیدگی دارید یا دارو مصرف می‌کنید، پیش از شروع با پزشک مشورت کنید.'), pages.at(-1).dataset.sec);

  pages.forEach((p, i) => { p.querySelector('.pg').textContent = `صفحه ${faDigits(i + 1)} از ${faDigits(pages.length)}`; });
  return pages;
}
