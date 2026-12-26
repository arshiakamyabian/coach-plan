// Draws finished pages into a real vector PDF: the browser does the layout, this copies each box and word to its place.
// Text is shaped with the embedded font, so Persian letters join, stay sharp at any zoom, and can be searched and copied.
const FONT_WEIGHTS = [400, 500, 700, 900];
let fontBytes;
function getFontBytes() {
  fontBytes ??= Object.fromEntries(FONT_WEIGHTS.map(w => [w, Uint8Array.from(atob(FONT_B64[w]), ch => ch.charCodeAt(0))]));
  return fontBytes;
}

const ARABIC = /^[\u0620-\u065F\u066E-\u06D3\u06D5-\u06EF\u06FA-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFC]/;
const LATIN = /^[A-Za-z\u00C0-\u024F]/;
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '«': '»', '»': '«', '<': '>', '>': '<' };
const CLOSERS = ')]}»>';

// Splits text into pieces that can be placed on their own: whole Persian words, whole Latin words, single other characters.
function pieces(text) {
  const out = [];
  for (const { segment: s, index: i } of new Intl.Segmenter('fa', { granularity: 'grapheme' }).segment(text)) {
    const type = ARABIC.test(s) ? 'ar' : LATIN.test(s) ? 'la' : /^\s/.test(s) ? 'sp' : 'one';
    const last = out.at(-1);
    if (last && last.type === type && (type === 'ar' || type === 'la')) { last.s += s; last.end += s.length; }
    else out.push({ type, s, start: i, end: i + s.length });
  }
  return out;
}

async function makePdf(pages, meta) {
  const P = PDFLib, W = 595.28, H = 841.89, K = W / 794;
  const bytes = getFontBytes();
  const doc = await P.PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(meta.title, { showInWindowTitleBar: true });
  doc.setAuthor(meta.author);
  doc.setSubject(meta.subject);
  doc.setLanguage('fa-IR');
  doc.catalog.getOrCreateViewerPreferences().setReadingDirection(P.ReadingDirection.R2L);

  const fonts = {};
  for (const w of FONT_WEIGHTS) fonts[w] = { pdf: await doc.embedFont(bytes[w], { subset: true }), kit: fontkit.create(bytes[w]) };
  const nearest = w => FONT_WEIGHTS.reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a);
  const images = new Map();
  for (const img of pages.flatMap(p => [...p.querySelectorAll('img')])) if (!images.has(img.src)) images.set(img.src, await doc.embedPng(img.src));

  const drawn = new Map(); // pictures of characters the font lacks, each embedded once

  const n = P.PDFNumber.of;
  const rgb = css => { const m = css.match(/[\d.]+/g).map(Number); return m.length > 3 && m[3] === 0 ? null : m.slice(0, 3).map(v => v / 255); };

  for (const el of pages) {
    const page = doc.addPage([W, H]);
    const box = el.getBoundingClientRect();
    const X = x => (x - box.left) * K, Y = y => H - (y - box.top) * K;
    const op = (...o) => page.pushOperators(...o);
    const fontKeys = {}, links = [], missing = [];

    const roundRect = (x0, y0, x1, y1, r) => {
      const C = .5523, [a, b, c, d] = r.map(v => Math.min(v, (x1 - x0) / 2, (y1 - y0) / 2)); // top-left, top-right, bottom-right, bottom-left
      const m = (x, y) => P.moveTo(X(x), Y(y)), l = (x, y) => P.lineTo(X(x), Y(y));
      const q = (...v) => P.appendBezierCurve(X(v[0]), Y(v[1]), X(v[2]), Y(v[3]), X(v[4]), Y(v[5]));
      const o = [m(x0 + a, y0), l(x1 - b, y0)];
      if (b) o.push(q(x1 - b + b * C, y0, x1, y0 + b - b * C, x1, y0 + b));
      o.push(l(x1, y1 - c));
      if (c) o.push(q(x1, y1 - c + c * C, x1 - c + c * C, y1, x1 - c, y1));
      o.push(l(x0 + d, y1));
      if (d) o.push(q(x0 + d - d * C, y1, x0, y1 - d + d * C, x0, y1 - d));
      o.push(l(x0, y0 + a));
      if (a) o.push(q(x0, y0 + a - a * C, x0 + a - a * C, y0, x0 + a, y0));
      return [...o, P.closePath()];
    };
    const radii = (cs, r) => ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(k => { const v = cs[`border${k}Radius`]; return v.includes('%') ? parseFloat(v) / 100 * Math.min(r.width, r.height) : parseFloat(v) || 0; });

    const drawBox = (cs, r) => {
      const bg = rgb(cs.backgroundColor), rad = radii(cs, r);
      if (bg) op(P.setFillingRgbColor(...bg), ...roundRect(r.left, r.top, r.right, r.bottom, rad), P.fill());
      const side = ['Top', 'Right', 'Bottom', 'Left'].map(k => ({ w: cs[`border${k}Style`] === 'none' ? 0 : parseFloat(cs[`border${k}Width`]), c: cs[`border${k}Color`] }));
      if (side.every(s => s.w > 0 && s.w === side[0].w && s.c === side[0].c)) {
        const h = side[0].w / 2;
        op(P.setStrokingRgbColor(...rgb(side[0].c)), P.setLineWidth(side[0].w * K), ...roundRect(r.left + h, r.top + h, r.right - h, r.bottom - h, rad.map(v => Math.max(0, v - h))), P.stroke());
        return;
      }
      const strips = [[r.left, r.top, r.right, r.top + side[0].w], [r.right - side[1].w, r.top, r.right, r.bottom], [r.left, r.bottom - side[2].w, r.right, r.bottom], [r.left, r.top, r.left + side[3].w, r.bottom]];
      side.forEach((s, i) => { const c = s.w > 0 && rgb(s.c); if (c) op(P.setFillingRgbColor(...c), ...roundRect(...strips[i], [0, 0, 0, 0]), P.fill()); });
    };

    const drawText = (node, cs) => {
      const text = node.data;
      if (!text.trim()) return;
      const size = parseFloat(cs.fontSize), weight = nearest(+cs.fontWeight), color = rgb(cs.color), font = fonts[weight];
      const kit = font.kit, scale = size / kit.unitsPerEm;
      const up = Math.round(kit.ascent * scale), down = Math.round(-kit.descent * scale);
      const range = document.createRange();
      const rectsOf = p => { range.setStart(node, p.start); range.setEnd(node, p.end); return [...range.getClientRects()].filter(r => r.width > 0); };
      let list = pieces(text).filter(p => p.type !== 'sp').map(p => ({ ...p, r: rectsOf(p) })).filter(p => p.r.length);
      // A word broken over two lines is placed letter by letter.
      list = list.flatMap(p => p.r.every(r => Math.abs(r.top - p.r[0].top) < 2) ? [p]
        : [...p.s].reduce((a, s) => { const start = a.length ? a.at(-1).end : p.start; a.push({ type: 'one', s, start, end: start + s.length }); return a; }, []).map(q => ({ ...q, r: rectsOf(q) })).filter(q => q.r.length));

      list.forEach((p, i) => {
        const left = Math.min(...p.r.map(r => r.left)), right = Math.max(...p.r.map(r => r.right)), { top, height } = p.r[0];
        const base = Math.abs(height - up - down) < .6 ? top + up : top + height * up / (up + down);
        let s = p.s;
        if (MIRROR[s]) { // brackets flip in right-to-left text; the neighbour's position shows which way this one runs
          const next = list[CLOSERS.includes(s) ? i - 1 : i + 1], same = next && Math.abs(next.r[0].top - top) < 2;
          const rtl = same ? (next.r[0].left < left) !== CLOSERS.includes(s) : cs.direction === 'rtl';
          if (rtl) s = MIRROR[s];
        }
        if ([...s].some(ch => !kit.hasGlyphForCodePoint(ch.codePointAt(0)))) { missing.push({ s, left, base, size, cs, w: right - left }); return; }
        const shaped = kit.layout(s), hex = font.pdf.encodeText(s).asString();
        const width = shaped.positions.reduce((a, q) => a + q.xAdvance, 0) * scale;
        fontKeys[weight] ??= page.node.newFontDictionary('V' + weight, font.pdf.ref);
        let pen = left + (right - left - width) / 2;
        const out = [P.beginText(), P.setFillingRgbColor(...color), P.setFontAndSize(fontKeys[weight], size * K)];
        const plain = shaped.positions.every((q, g) => !q.xOffset && !q.yOffset && q.xAdvance === shaped.glyphs[g].advanceWidth);
        if (plain) out.push(P.setTextMatrix(1, 0, 0, 1, X(pen), Y(base)), P.showText(P.PDFHexString.of(hex)));
        else shaped.positions.forEach((q, g) => {
          out.push(P.setTextMatrix(1, 0, 0, 1, X(pen + q.xOffset * scale), Y(base - q.yOffset * scale)), P.showText(P.PDFHexString.of(hex.slice(g * 4, g * 4 + 4))));
          pen += q.xAdvance * scale;
        });
        op(...out, P.endText());
      });
    };

    const walk = node => {
      const cs = getComputedStyle(node), r = node.getBoundingClientRect();
      if (cs.display === 'none' || !node.getClientRects().length) return;
      if (cs.display !== 'inline') drawBox(cs, r);
      if (node.tagName === 'A' && node.href) links.push([r, node.href]);
      const clip = cs.overflowX !== 'visible' || (node.tagName === 'IMG' && radii(cs, r)[0]);
      if (clip) op(P.pushGraphicsState(), ...roundRect(r.left, r.top, r.right, r.bottom, radii(cs, r)), P.clip(), P.endPath());
      if (node.tagName === 'IMG') page.drawImage(images.get(node.src), { x: X(r.left), y: Y(r.bottom), width: r.width * K, height: r.height * K });
      for (const kid of node.childNodes) kid.nodeType === 1 ? walk(kid) : kid.nodeType === 3 && drawText(kid, cs);
      if (clip) op(P.popGraphicsState());
    };
    walk(el);

    // Characters the font does not have (emoji, other scripts) are drawn by the browser and placed as small pictures.
    for (const m of missing) {
      const z = 5, pad = m.size * .3, key = [m.s, m.size, m.cs.fontWeight, m.cs.color].join();
      if (drawn.has(key)) { const d = drawn.get(key); page.drawImage(d.img, { x: X(m.left - pad), y: Y(m.base + m.size * .6), width: d.w, height: d.h }); continue; }
      const cv = document.createElement('canvas');
      cv.width = Math.ceil((m.w + pad * 2) * z); cv.height = Math.ceil(m.size * 2 * z);
      const g = cv.getContext('2d');
      g.scale(z, z);
      g.font = `${m.cs.fontWeight} ${m.size}px VZ, sans-serif`;
      g.fillStyle = m.cs.color;
      g.textAlign = 'left';
      g.fillText(m.s, pad, m.size * 1.4);
      const img = await doc.embedPng(cv.toDataURL('image/png'));
      drawn.set(key, { img, w: cv.width / z * K, h: cv.height / z * K });
      page.drawImage(img, { x: X(m.left - pad), y: Y(m.base + m.size * .6), width: cv.width / z * K, height: cv.height / z * K });
    }

    if (links.length) page.node.set(P.PDFName.of('Annots'), doc.context.obj(links.map(([r, url]) => doc.context.register(doc.context.obj({
      Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0], Rect: [n(X(r.left)), n(Y(r.bottom)), n(X(r.right)), n(Y(r.top))],
      A: { Type: 'Action', S: 'URI', URI: P.PDFHexString.of([...new TextEncoder().encode(url)].map(b => b.toString(16).padStart(2, '0')).join('')) },
    })))));
  }
  return doc.save();
}
