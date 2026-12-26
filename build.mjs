// Packs src/, the two PDF libraries and the font into one file: index.html
// Run: npm run build
import { readFileSync, writeFileSync } from 'node:fs';

const at = p => new URL(p, import.meta.url);
const text = p => readFileSync(at(p), 'utf8');
const script = p => text(p).replace(/<\/script/gi, '<\\/script').replace(/\/\/# sourceMappingURL=.*$/gm, '');
const font = name => readFileSync(at(`node_modules/vazirmatn/fonts/ttf/Vazirmatn-${name}.ttf`)).toString('base64');

const fonts = { 400: font('Regular'), 500: font('Medium'), 700: font('Bold'), 900: font('Black') };

// The preview shows PDF pages inside the form's page, so the two stylesheets must never share a class name.
const classes = f => new Set(text(f).replace(/\/\*[^]*?\*\//g, '').match(/\.[a-z][\w-]*/gi));
const shared = [...classes('src/app.css')].filter(c => c !== '.page' && classes('src/plan.css').has(c));
if (shared.length) throw new Error('Class used in both app.css and plan.css: ' + shared.join(' '));

const parts = {
  APP_CSS: text('src/app.css'),
  PLAN_CSS: text('src/plan.css'),
  PDFLIB: script('node_modules/pdf-lib/dist/pdf-lib.min.js'),
  FONTKIT: script('node_modules/@pdf-lib/fontkit/dist/fontkit.umd.min.js'),
  FONTS: `const FONT_B64=${JSON.stringify(fonts)};`,
  APP_JS: ['util', 'data', 'plan', 'pdf', 'app'].map(f => script(`src/${f}.js`)).join('\n'),
};

const html = text('src/index.html').replace(/\/\*@(\w+)@\*\//g, (_, k) => {
  if (!(k in parts)) throw new Error('Unknown part ' + k);
  return parts[k];
});
writeFileSync(at('index.html'), html);
console.log(`index.html ${(html.length / 1e6).toFixed(2)} MB`);
