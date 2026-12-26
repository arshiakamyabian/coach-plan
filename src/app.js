const KEY = 'barname-saz-v1';
const $ = id => document.getElementById(id);

// ---------- Saved data ----------
const str = (v, max = 3000) => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '';
const shape = (v, base, max) => Object.fromEntries(Object.keys(base).map(k => [k, str(v?.[k], max)]));
const list = (v, max) => (Array.isArray(v) ? v : []).slice(0, max);

// Rebuilds everything from known fields, so an old, damaged or foreign backup file cannot break the app.
function cleanClient(c) {
  const base = newClient(), out = { ...base };
  for (const k in base) if (typeof base[k] === 'string') out[k] = k === 'id' ? str(c?.id, 40) || base.id : c?.[k] === undefined ? base[k] : str(c[k]);
  const s = c?.start ?? {}, ok = [s.y, s.m, s.d].every(Number.isInteger) && s.y > 1300 && s.y < 1600 && s.m >= 1 && s.m <= 12 && s.d >= 1 && s.d <= 31;
  out.start = ok ? { y: s.y, m: s.m, d: s.d } : base.start;
  out.days = list(c?.days, 14).map(d => ({ ...shape(d, { title: 0, warm: 0, cool: 0 }), day: /^[0-6]$/.test(str(d?.day)) ? str(d.day) : '', ex: list(d?.ex, 40).map(e => shape(e, newExercise())) }));
  out.meals = list(c?.meals, 14).map(m => ({ ...shape(m, { name: 0, time: 0, kcal: 0 }), items: list(m?.items, 30).map(i => shape(i, newFood())) }));
  out.supps = list(c?.supps, 30).map(x => shape(x, newSupp()));
  out.track = c?.track !== false;
  return out;
}
function cleanState(j) {
  if (!j || !Array.isArray(j.clients) || !j.clients.length) throw new Error('not a backup');
  const coach = shape(j.coach, { name: 0, title: 0, phone: 0, instagram: 0, color: 0 }, 200);
  coach.logo = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(j.coach?.logo) ? j.coach.logo : '';
  if (!/^#[0-9a-f]{6}$/i.test(coach.color)) coach.color = COLORS[0][1];
  const clients = j.clients.map(cleanClient);
  return { coach, clients, cur: clients.some(c => c.id === j.cur) ? j.cur : clients[0].id };
}
function load() {
  try { const raw = localStorage.getItem(KEY); return raw ? cleanState(JSON.parse(raw)) : null; } catch { return null; }
}
let S = load();
const firstRun = !S;
if (!S) { const c = sampleClient(); S = { coach: { name: '', title: '', phone: '', instagram: '', logo: '', color: COLORS[0][1] }, clients: [c], cur: c.id }; }
const client = () => S.clients.find(c => c.id === S.cur);

let saveTimer, saveFailed = false;
function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; } catch {
    if (!saveFailed) toast('مرورگر اجازه ذخیره نمی‌دهد. پیش از بستن صفحه PDF یا فایل پشتیبان بگیرید.');
    saveFailed = true;
  }
}
addEventListener('pagehide', () => saveTimer && save());
document.addEventListener('visibilitychange', () => document.hidden && saveTimer && save());
addEventListener('storage', e => { if (e.key === KEY && e.newValue) { const n = load(); if (n) { S = n; refresh(); } } });

// ---------- Messages ----------
let toastTimer;
function toast(msg, undo) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(h('span', {}, msg), undo ? h('button', { type: 'button', onclick: () => { hideToast(); undo(); } }, 'برگرداندن') : '');
  toastTimer = setTimeout(hideToast, undo ? 8000 : 5000);
}
function hideToast() { clearTimeout(toastTimer); $('toast').replaceChildren(); }
// Runs a delete and offers to take it back.
function undoable(msg, change) {
  const before = JSON.stringify(S);
  change();
  changed();
  refresh();
  toast(msg, () => { S = JSON.parse(before); changed(); refresh(); });
}

// ---------- Preview ----------
let pages = [], drawTimer, live = [];
function changed() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 300);
  clearTimeout(drawTimer);
  drawTimer = setTimeout(draw, 120);
  live.forEach(f => f());
}
function draw() {
  clearTimeout(drawTimer);
  pages = buildPages(S.coach, client(), $('stage'));
  const top = $('view').scrollTop;
  $('sheets').replaceChildren(...pages.map(p => h('div', { class: 'sheet' }, p.cloneNode(true))));
  for (const [k, v] of Object.entries(palette(S.coach.color))) document.documentElement.style.setProperty(k, v);
  fit();
  $('view').scrollTop = top;
}
function fit() {
  const w = $('view').clientWidth;
  if (w) $('sheets').style.setProperty('--z', Math.min(1.1, (w - (w < 700 ? 24 : 56)) / 794));
}
new ResizeObserver(fit).observe($('view'));
function showSection(sec) {
  const i = Math.max(0, pages.findIndex(p => p.dataset.sec === sec)), sheet = $('sheets').children[i];
  if (sheet) $('view').scrollTop = sheet.offsetTop - $('sheets').offsetTop;
}

// ---------- Form pieces ----------
function bind(el, obj, key) {
  el.value = obj[key];
  el.addEventListener('input', () => { obj[key] = el.value; el.closest('.bad')?.querySelector('.err')?.remove(); el.closest('.bad')?.classList.remove('bad'); changed(); });
  return el;
}
function field(label, obj, key, o = {}) {
  const id = 'f' + uid();
  const input = bind(h(o.rows ? 'textarea' : 'input', {
    id, rows: o.rows, placeholder: o.ph, maxlength: o.max || (o.rows ? 2500 : 120), list: o.list, dir: o.ltr && 'ltr', type: o.rows ? null : o.type || 'text',
    inputmode: o.num && 'decimal', autocomplete: 'off', 'data-key': key,
  }), obj, key);
  return h('div', { class: 'fld ' + (o.cls || '') }, h('label', { for: id }, label), input);
}
const cell = (label, obj, key, o = {}) => h('label', {}, h('span', {}, label), bind(h('input', { type: 'text', 'aria-label': label, list: o.list, maxlength: o.max || 60, placeholder: o.ph, autocomplete: 'off', 'data-key': key, dir: o.ltr && 'ltr' }), obj, key));
const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
const act = (label, d, onclick, off) => h('button', { type: 'button', title: label, 'aria-label': label, onclick, disabled: off }, icon(d));
const ICON = { up: 'M12 19V6M6 12l6-6 6 6', del: 'M6 6l12 12M18 6L6 18', note: 'M4 6h16M4 12h16M4 18h9' };

// Buttons shared by every list: move up and remove.
const rowActs = (arr, i, what, extra) => h('div', { class: 'acts' }, extra,
  act(`بالا بردن ${what}`, ICON.up, () => { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); changed(); showPanel(); }, i === 0),
  act(`حذف ${what}`, ICON.del, () => undoable(`${what} حذف شد.`, () => arr.splice(i, 1))));
function append(arr, item, box) {
  arr.push(item);
  changed();
  showPanel();
  const el = $('panel').querySelector(box), rows = el.querySelectorAll('.r:not(.th,.more)');
  (rows[rows.length - 1] ?? el).querySelector('input').focus();
}
const enterAdds = add => e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); add(); } };
const liveText = f => { const el = h('p', { class: 'live' }); const up = () => { const [t, warn] = f() || ['']; el.textContent = t; el.classList.toggle('warn', !!warn); }; live.push(up); up(); return el; };
const options = (id, items) => h('datalist', { id }, items.map(v => h('option', { value: v })));
const choice = (label, opts, value, onpick, cls) => {
  const id = 'f' + uid(), s = h('select', { id }, opts.map(([v, t]) => h('option', { value: v }, t)));
  s.value = value;
  s.addEventListener('change', () => { onpick(s.value); changed(); });
  return h('div', { class: 'fld ' + (cls || '') }, h('label', { for: id }, label), s);
};

// ---------- Panels ----------
const TABS = [['coach', 'مربی', 'cover'], ['client', 'شاگرد', 'cover'], ['kcal', 'کالری', 'cover'], ['train', 'تمرین', 'train'], ['food', 'غذا', 'food'], ['notes', 'نکته‌ها', 'notes']];
let tab = firstRun ? 'coach' : 'client';
const PANELS = {
  coach() {
    const k = S.coach;
    const custom = !COLORS.some(c => c[1] === k.color);
    const setColor = v => { k.color = v; changed(); draw(); };
    return [h('h2', {}, 'مشخصات مربی'), h('p', {}, 'یک بار پر کنید. بالا و پایین همه برنامه‌ها می‌آید.'),
      firstRun && h('div', { class: 'note' }, 'برنامه‌ای که در پیش‌نمایش می‌بینید یک نمونه ساختگی است. برای شروع، «شاگرد جدید» را بزنید یا همین نمونه را ویرایش کنید.'),
      h('div', { class: 'grid' },
        field('نام مربی', k, 'name', { max: 40 }), field('تخصص یا مدرک', k, 'title', { ph: 'مثلاً مربی بدنسازی و فیتنس', max: 60 }),
        field('شماره تماس', k, 'phone', { cls: 'w3', ltr: true, type: 'tel', max: 24 }), field('اینستاگرام', k, 'instagram', { cls: 'w3', ltr: true, ph: 'username', max: 80 }),
        h('div', { class: 'fld' }, h('span', { class: 'lab' }, 'لوگو'), h('div', { class: 'logo' }, k.logo && h('img', { src: k.logo, alt: 'لوگوی فعلی' }),
          h('label', { class: 'pickfile' }, k.logo ? 'عوض کردن لوگو' : 'انتخاب عکس لوگو', h('input', { type: 'file', accept: 'image/*', onchange: e => readLogo(e.target.files[0]) })),
          k.logo && h('button', { type: 'button', onclick: () => undoable('لوگو حذف شد.', () => { k.logo = ''; }) }, 'حذف لوگو'))),
        h('div', { class: 'fld' }, h('span', { class: 'lab' }, 'رنگ برنامه'), h('div', { class: 'colors' },
          COLORS.map(([n, v]) => h('button', { type: 'button', style: `background:${v}`, title: n, 'aria-label': n, 'aria-pressed': String(k.color === v), onclick: () => { setColor(v); showPanel(); } }, h('i'))),
          h('input', { type: 'color', value: k.color, title: 'رنگ دلخواه', 'aria-label': 'رنگ دلخواه', oninput: e => setColor(e.target.value.toLowerCase()) }),
          custom && h('span', {}, 'رنگ دلخواه')))),
      h('h3', {}, 'پشتیبان'), h('p', {}, 'همه اطلاعات فقط روی همین دستگاه و همین مرورگر ذخیره می‌شود. هر چند وقت یک بار فایل پشتیبان بگیرید.'),
      h('div', { class: 'logo' }, h('button', { type: 'button', onclick: backup }, 'گرفتن پشتیبان'),
        h('label', { class: 'pickfile' }, 'برگرداندن از فایل', h('input', { type: 'file', accept: '.json,application/json', onchange: e => restore(e.target) })))];
  },
  client() {
    const c = client(), y = toJalali(today()).y;
    const years = [...new Set([c.start.y, y - 1, y, y + 1])].sort();
    const pick = (key, label, opts) => { const s = h('select', { 'aria-label': label }, opts.map(([v, t]) => h('option', { value: v }, t))); s.value = c.start[key]; s.addEventListener('change', () => { c.start[key] = +s.value; changed(); }); return s; };
    return [h('h2', {}, 'مشخصات شاگرد'), h('p', {}, 'فقط نام لازم است. هر چیزی خالی بماند در PDF نمی‌آید.'), options('goals', GOALS),
      h('div', { class: 'grid' },
        field('نام و نام خانوادگی', c, 'name', { max: 48 }),
        field('سن', c, 'age', { cls: 'w2', num: true, max: 20 }), field('قد (سانتی‌متر)', c, 'height', { cls: 'w2', num: true, max: 20 }), choice('سطح', [['', 'انتخاب نشده'], ...LEVELS.map(v => [v, v])], c.level, v => { c.level = v; }, 'w2'),
        field('وزن فعلی (کیلوگرم)', c, 'weight', { cls: 'w3', num: true, max: 20 }), field('وزن هدف (کیلوگرم)', c, 'target', { cls: 'w3', num: true, max: 20 }),
        field('هدف برنامه', c, 'goal', { list: 'goals', ph: 'مثلاً کاهش چربی و حفظ عضله', max: 60 }),
        field('آسیب‌دیدگی، بیماری یا حساسیت غذایی', c, 'limits', { rows: 2, max: 300 }),
        h('div', { class: 'fld' }, h('span', { class: 'lab' }, 'تاریخ شروع'), h('div', { class: 'trio' },
          pick('d', 'روز', Array.from({ length: 31 }, (_, i) => [i + 1, faDigits(i + 1)])), pick('m', 'ماه', MONTHS.map((m, i) => [i + 1, m])), pick('y', 'سال', years.map(v => [v, faDigits(v)])))),
        field('مدت برنامه (هفته)', c, 'weeks', { cls: 'w3', num: true, max: 3 })),
      liveText(() => { const w = planDates(c); return w?.end && [`پایان برنامه: ${dateText(w.end)}`]; }),
      h('h3', {}, 'همین برنامه برای نفر دیگر'), h('p', {}, 'یک کپی کامل می‌سازد تا فقط تفاوت‌ها را عوض کنید.'),
      h('div', { class: 'pair' }, h('button', { type: 'button', onclick: copyClient }, 'کپی برنامه'), h('button', { type: 'button', onclick: deleteClient }, 'حذف این شاگرد'))];
  },
  kcal() {
    const c = client();
    return [h('h2', {}, 'کالری و هدف‌های روزانه'), h('p', {}, 'کالری روزانه درشت بالای صفحه اول PDF می‌آید.'),
      h('div', { class: 'grid' }, field('کالری روزانه (کیلوکالری)', c, 'kcal', { cls: 'xl', num: true, max: 14 }),
        field('پروتئین (گرم)', c, 'p', { cls: 'w2', num: true, max: 12 }), field('کربوهیدرات (گرم)', c, 'c', { cls: 'w2', num: true, max: 12 }), field('چربی (گرم)', c, 'f', { cls: 'w2', num: true, max: 12 })),
      liveText(() => {
        const m = macroCalories(c), k = num(c.kcal);
        if (!m || isNaN(k)) return;
        const diff = Math.round(m.sum - k);
        return Math.abs(diff) <= k * .05 ? [`جمع پروتئین، کربوهیدرات و چربی ${fmt(Math.round(m.sum))} کیلوکالری است و با کالری روزانه جور است.`]
          : [`جمع پروتئین، کربوهیدرات و چربی ${fmt(Math.round(m.sum))} کیلوکالری است، ${fmt(Math.abs(diff))} تا ${diff > 0 ? 'بیشتر' : 'کمتر'} از کالری روزانه.`, true];
      }),
      liveText(() => { const g = num(c.p) / num(c.weight); return isFinite(g) && [`پروتئین: ${fmt(g)} گرم برای هر کیلو وزن. بازه رایج برای ورزشکاران ۱٫۴ تا ۲ گرم است و در دوره کاهش وزن می‌تواند بالاتر برود.`]; }),
      liveText(() => num(c.kcal) < 1200 && ['کمتر از ۱٬۲۰۰ کیلوکالری در روز معمولاً فقط زیر نظر پزشک یا متخصص تغذیه توصیه می‌شود.', true]),
      h('h3', {}, 'هدف‌های هر روز'),
      h('div', { class: 'grid' }, field('آب (لیتر)', c, 'water', { cls: 'w2', num: true, max: 30 }), field('قدم روزانه', c, 'steps', { cls: 'w2', num: true, max: 30 }), field('خواب (ساعت)', c, 'sleep', { cls: 'w2', ph: '7-8', max: 30 }),
        field('تمرین هوازی', c, 'cardio', { ph: 'مثلاً 3 جلسه 30 دقیقه‌ای در هفته', max: 60 }))];
  },
  train() {
    const c = client();
    return [h('h2', {}, 'برنامه تمرین'), h('p', {}, 'برای وزنه و استراحت فقط عدد بنویسید؛ «کیلو» و «ثانیه» خودش می‌آید.', h('span', { class: 'keys' }, ' با Enter حرکت بعدی اضافه می‌شود.')), options('exs', EXERCISES),
      c.days.map((d, i) => {
        const add = () => append(d.ex, newExercise(), `#day${i} .rows`);
        return h('div', { class: 'card', id: 'day' + i },
          h('div', { class: 'cardhead' }, choice('روز', [...DAYS.map((n, k) => [String(k), n]), ['', 'روز آزاد']], d.day, v => { d.day = v; }),
            field('عنوان جلسه', d, 'title', { ph: 'مثلاً سینه و پشت‌بازو', max: 60 }), rowActs(c.days, i, 'روز تمرین')),
          h('div', { class: 'after' }, field('گرم کردن', d, 'warm', { max: 160 })),
          h('div', { class: 'rows', onkeydown: enterAdds(add) },
            h('div', { class: 'r ex-r th', 'aria-hidden': 'true' }, h('span', {}, 'حرکت'), h('span', {}, 'ست'), h('span', {}, 'تکرار'), h('span', {}, 'وزنه'), h('span', {}, 'استراحت'), h('div', { class: 'acts' })),
            d.ex.map((e, n) => {
              const more = h('div', { class: 'r more', hidden: !(e.note || e.url) }, cell('توضیح', e, 'note', { ph: 'توضیح اجرا یا سوپرست', max: 200 }), cell('لینک ویدیو', e, 'url', { ph: 'لینک ویدیو', ltr: true, max: 400 }));
              return [h('div', { class: 'r ex-r' }, cell('حرکت', e, 'n', { list: 'exs', max: 70 }), cell('ست', e, 's', { max: 12 }), cell('تکرار', e, 'r', { max: 24 }), cell('وزنه', e, 'w', { max: 20 }), cell('استراحت', e, 't', { max: 20 }),
                rowActs(d.ex, n, 'حرکت', act('توضیح و ویدیو', ICON.note, () => { more.hidden = !more.hidden; if (!more.hidden) more.querySelector('input').focus(); }))), more];
            })),
          h('button', { type: 'button', class: 'add', onclick: add }, 'افزودن حرکت'),
          h('div', { class: 'after' }, field('پایان جلسه (سرد کردن یا هوازی)', d, 'cool', { max: 160 })));
      }),
      h('button', { type: 'button', class: 'add wide', onclick: () => {
        const taken = c.days.map(d => d.day), free = [0, 2, 4, 1, 3, 5, 6].map(String).find(x => !taken.includes(x)) ?? '';
        append(c.days, newDay(free), `#day${c.days.length} .cardhead`);
      } }, 'افزودن روز تمرین')];
  },
  food() {
    const c = client();
    return [h('h2', {}, 'برنامه غذایی'), h('p', {}, 'یک روز نمونه با جایگزین برای هر غذا. وعده‌ای که خالی بماند در PDF نمی‌آید.'), options('foods', FOODS),
      liveText(() => {
        const l = realMeals(c).map(m => num(m.kcal)), sum = l.reduce((a, b) => a + b, 0), k = num(c.kcal);
        return l.length && !isNaN(sum) && [`جمع وعده‌ها: ${fmt(sum)} کیلوکالری${isNaN(k) ? '' : ` از ${fmt(k)}`}`, !isNaN(k) && Math.abs(sum - k) > k * .05];
      }),
      c.meals.map((m, i) => {
        const add = () => append(m.items, newFood(), `#meal${i} .rows`);
        return h('div', { class: 'card meal-card', id: 'meal' + i },
          h('div', { class: 'cardhead' }, field('وعده', m, 'name', { max: 30 }), field('ساعت', m, 'time', { ph: '7:30', max: 14 }), field('کالری', m, 'kcal', { num: true, max: 12 }), rowActs(c.meals, i, 'وعده')),
          h('div', { class: 'rows', onkeydown: enterAdds(add) },
            h('div', { class: 'r food-r th', 'aria-hidden': 'true' }, h('span', {}, 'غذا'), h('span', {}, 'مقدار'), h('span', {}, 'جایگزین'), h('div', { class: 'acts' })),
            m.items.map((f, n) => h('div', { class: 'r food-r' }, cell('غذا', f, 'f', { list: 'foods', max: 80 }), cell('مقدار', f, 'a', { max: 80 }), cell('جایگزین', f, 's', { max: 100 }), rowActs(m.items, n, 'غذا')))),
          h('button', { type: 'button', class: 'add', onclick: add }, 'افزودن غذا'));
      }),
      h('button', { type: 'button', class: 'add wide', onclick: () => append(c.meals, newMeal(), `#meal${c.meals.length} .cardhead`) }, 'افزودن وعده'),
      h('h3', {}, 'مکمل‌ها'),
      (() => { const add = () => append(c.supps, newSupp(), '#supps'); return [
        h('div', { id: 'supps', onkeydown: enterAdds(add) }, h('div', { class: 'r food-r th', 'aria-hidden': 'true' }, h('span', {}, 'نام'), h('span', {}, 'مقدار'), h('span', {}, 'زمان مصرف'), h('div', { class: 'acts' })),
          c.supps.map((s, n) => h('div', { class: 'r food-r' }, cell('نام', s, 'n', { max: 60 }), cell('مقدار', s, 'a'), cell('زمان مصرف', s, 't', { max: 80 }), rowActs(c.supps, n, 'مکمل')))),
        h('button', { type: 'button', class: 'add', onclick: add }, 'افزودن مکمل')]; })()];
  },
  notes() {
    const c = client();
    return [h('h2', {}, 'پیام و نکته‌ها'), h('p', {}, 'پیام در صفحه اول می‌آید و نکته‌ها در صفحه آخر.'),
      h('div', { class: 'grid' }, field('پیام شما به شاگرد', c, 'message', { rows: 4, max: 600 }), field('نکته‌های اجرا (هر خط یک نکته)', c, 'notes', { rows: 9 }),
        h('div', { class: 'fld' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.track, onchange: e => { c.track = e.target.checked; changed(); } }), 'جدول پیگیری هفتگی در آخر PDF باشد')))];
  },
};
function showPanel() {
  live = [];
  const top = $('panel').scrollTop, i = TABS.findIndex(t => t[0] === tab), next = TABS[i + 1];
  $('panel').replaceChildren(...PANELS[tab]().flat(9).filter(Boolean),
    next ? h('button', { type: 'button', class: 'next', onclick: () => openTab(next[0]) }, `بعدی: ${next[1]}`) : h('button', { type: 'button', class: 'next main', onclick: download }, 'دانلود PDF'));
  $('panel').scrollTop = top;
  $('tabs').replaceChildren(...TABS.map(([k, n]) => h('button', { type: 'button', 'aria-current': k === tab && 'step', onclick: () => openTab(k) }, n)));
}
function openTab(k) {
  tab = k;
  showPanel();
  $('panel').scrollTop = 0;
  showSection(TABS.find(t => t[0] === k)[2]);
}
function refresh() {
  $('pick').replaceChildren(...S.clients.map(c => h('option', { value: c.id }, c.name.trim() || 'شاگرد بدون نام')));
  $('pick').value = S.cur;
  showPanel();
  draw();
}

// ---------- Clients ----------
$('pick').addEventListener('change', e => { S.cur = e.target.value; changed(); refresh(); });
function addClient(c) { S.clients.push(c); S.cur = c.id; tab = 'client'; changed(); refresh(); $('panel').scrollTop = 0; $('panel').querySelector('[data-key=name]').focus(); }
$('add').addEventListener('click', () => addClient(newClient()));
function copyClient() { addClient({ ...JSON.parse(JSON.stringify(client())), id: uid(), name: '', start: toJalali(today()) }); toast('برنامه کپی شد. نام شاگرد تازه را بنویسید.'); }
const deleteClient = () => undoable(`برنامه ${client().name.trim() || 'شاگرد بدون نام'} حذف شد.`, () => {
  const i = S.clients.findIndex(c => c.id === S.cur);
  S.clients.splice(i, 1);
  if (!S.clients.length) S.clients.push(newClient());
  S.cur = S.clients[Math.max(0, i - 1)].id;
});
document.addEventListener('input', e => {
  if ($('toast').querySelector('button')) hideToast(); // undo would also drop what is being typed now
  if (tab === 'client' && e.target.dataset.key === 'name') $('pick').selectedOptions[0].textContent = client().name.trim() || 'شاگرد بدون نام';
});

// ---------- Logo and backup ----------
async function readLogo(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const n = 360, w = img.naturalWidth || n, hh = img.naturalHeight || n, k = n / Math.max(w, hh), cv = h('canvas', { width: n, height: n }), g = cv.getContext('2d');
    g.fillStyle = '#fff'; // white tile, so a dark or transparent logo stays visible on any colour
    g.fillRect(0, 0, n, n);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (n - w * k) / 2, (n - hh * k) / 2, w * k, hh * k);
    S.coach.logo = cv.toDataURL('image/png');
    changed();
    refresh();
  } catch { toast('این فایل عکس باز نشد. یک عکس PNG یا JPG انتخاب کنید.'); } finally { URL.revokeObjectURL(url); }
}
function give(file) {
  const url = URL.createObjectURL(file), a = h('a', { href: url, download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 6e4);
}
function backup() {
  const j = toJalali(today());
  give(new File([JSON.stringify(S)], `barname-saz-${j.y}-${j.m}-${j.d}.json`, { type: 'application/json' }));
}
async function restore(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  let next;
  try { next = cleanState(JSON.parse(await file.text())); } catch { toast('این فایل، پشتیبان برنامه‌ساز نیست.'); return; }
  undoable(`${fmt(next.clients.length)} برنامه از فایل برگشت و جای اطلاعات قبلی را گرفت.`, () => { S = next; });
}

// ---------- PDF ----------
function problem() {
  if (!S.coach.name.trim()) return ['coach', 'name', 'نام مربی را بنویسید. بالای PDF می‌آید.'];
  const c = client();
  if (!c.name.trim()) return ['client', 'name', 'نام شاگرد را بنویسید.'];
  if (realMeals(c).length && !filled(c.kcal)) return ['kcal', 'kcal', 'کالری روزانه را بنویسید. برنامه غذایی به آن نیاز دارد.'];
  if (!realDays(c).length && !realMeals(c).length) return ['train', 'n', 'دست‌کم یک حرکت تمرینی یا یک غذا بنویسید.'];
}
async function createFile() {
  const p = problem();
  if (p) {
    document.body.classList.remove('peek');
    $('peek').textContent = 'پیش‌نمایش';
    openTab(p[0]);
    const input = $('panel').querySelector(`[data-key=${p[1]}]`), wrap = input?.closest('.fld');
    if (wrap) { wrap.classList.add('bad'); wrap.append(h('div', { class: 'err' }, p[2])); }
    toast(p[2]);
    input?.focus();
    return null;
  }
  draw();
  const c = client();
  const bytes = await makePdf(pages, { title: `برنامه ${c.name.trim()}`, author: S.coach.name.trim(), subject: 'برنامه تمرین و تغذیه' });
  return new File([bytes], `برنامه ${c.name.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim()}.pdf`, { type: 'application/pdf' });
}
async function withFile(use) {
  if ($('save').disabled) return;
  $('save').disabled = $('share').disabled = true;
  $('save').textContent = 'در حال ساخت…';
  try { const f = await createFile(); if (f) await use(f); } catch (e) {
    if (e?.name !== 'AbortError') { console.error(e); toast('PDF ساخته نشد. صفحه را دوباره باز کنید و باز امتحان کنید؛ اطلاعات شما ذخیره است.'); }
  } finally {
    $('save').disabled = $('share').disabled = false;
    $('save').textContent = 'دانلود PDF';
  }
}
const download = () => withFile(f => { give(f); toast(`PDF ساخته شد: «${f.name}»`); });
$('save').addEventListener('click', download);
$('share').addEventListener('click', () => withFile(f => navigator.share({ files: [f], title: f.name })));
$('share').hidden = !(navigator.canShare && matchMedia('(pointer:coarse)').matches && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }));
$('peek').addEventListener('click', () => {
  const on = document.body.classList.toggle('peek');
  $('peek').textContent = on ? 'برگشت به فرم' : 'پیش‌نمایش';
  $('peek').setAttribute('aria-pressed', String(on));
  fit();
  if (on) showSection(TABS.find(t => t[0] === tab)[2]);
});

// ---------- Start ----------
(async () => {
  await Promise.all(Object.entries(getFontBytes()).map(async ([weight, data]) => document.fonts.add(await new FontFace('VZ', data.slice().buffer, { weight }).load())));
  refresh();
})();
