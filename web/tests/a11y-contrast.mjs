// Static colour-contrast checker for the hand-written CSS (WCAG 2.2 AA, 1.4.3).
// It reads each rule's `color` and pairs it with the rule's own background, or with
// the light surfaces the text normally sits on when the rule sets none. It cannot see
// the real DOM, so it is a floor, not a replacement for a browser check.
import fs from 'node:fs';

export function hexToRgb(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join('');
  if (h.length !== 6 && h.length !== 8) return null;
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a };
}
const lin = c => { c /= 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; };
const lum = ({ r, g, b }) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b);
const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
export function contrast(fgHex, bgHex, under = '#ffffff') {
  const base = hexToRgb(under), bg = over(hexToRgb(bgHex), base), fg = over(hexToRgb(fgHex), bg);
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return (a + .05) / (b + .05);
}

// Minified CSS -> [{ selector, decl: Map, media }]
export function parseRules(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const walk = (text, media) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i); if (open < 0) break;
      const head = text.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const body = text.slice(open + 1, j - 1);
      if (head.startsWith('@media') || head.startsWith('@supports')) walk(body, head);
      else if (!head.startsWith('@')) {
        const decl = new Map();
        for (const part of body.split(';')) { const k = part.indexOf(':'); if (k > 0) decl.set(part.slice(0, k).trim(), part.slice(k + 1).trim()); }
        rules.push({ selector: head.replace(/^.*\}/, '').trim(), decl, media });
      }
      i = j;
    }
  };
  walk(css, '');
  return rules;
}

const vars = rules => { const v = {}; for (const r of rules) for (const [k, val] of r.decl) if (k.startsWith('--')) v[k] = val; return v; };
const resolve = (val, v) => { const m = /^var\((--[\w-]+)\)/.exec(val || ''); return m ? v[m[1]] : val; };
const firstHex = val => /#[0-9a-f]{3,8}\b/i.exec(val || '')?.[0];

const splitSelectors = sel => sel.split(/,(?![^(]*\))/).map(x => x.trim()).filter(Boolean);

/**
 * Effective colour per selector: later rules override earlier ones (same media context),
 * like the cascade does for an element matched by exactly that selector.
 * @param {string} file CSS path
 * @param {{ surfaces: string[] | ((selector: string) => string[]), skip?: RegExp }} opts
 *   surfaces = light backgrounds that text without its own background sits on
 * @returns failures [{ selector, media, color, background, ratio, need }]
 */
export function checkCss(file, { surfaces, skip }) {
  const rules = parseRules(fs.readFileSync(file, 'utf8'));
  const v = vars(rules), eff = new Map();
  for (const r of rules) for (const sel of splitSelectors(r.selector)) {
    const key = r.media + '|' + sel, cur = eff.get(key) || { sel, media: r.media };
    for (const k of ['color', 'background', 'background-color', 'font-size', 'font-weight']) if (r.decl.has(k)) cur[k] = r.decl.get(k);
    eff.set(key, cur);
  }
  const out = [];
  for (const e of eff.values()) {
    if (skip && skip.test(e.sel)) continue;
    if (/:disabled|::?(before|after)|::backdrop|::selection/.test(e.sel)) continue;
    const color = firstHex(resolve(e.color, v));
    if (!color) continue;
    const bgDecl = e.background ?? e['background-color'];
    const own = /gradient|url\(/.test(bgDecl || '') ? null : firstHex(resolve(bgDecl, v));
    const size = parseFloat(e['font-size']) || 0, weight = parseInt(e['font-weight']) || 400;
    const need = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
    const list = own ? [own] : typeof surfaces === 'function' ? surfaces(e.sel) : surfaces;
    for (const bg of list) {
      const ratio = contrast(color, bg);
      if (ratio < need - 1e-9) { out.push({ selector: e.sel, media: e.media, color, background: bg, ratio: Math.round(ratio * 100) / 100, need }); break; }
    }
  }
  return out;
}
