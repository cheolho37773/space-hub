// Negative control for the survey audits: injects known defects into a page and requires the audit to flag each of them.
import { attachEnvironment } from './lib/b8-env.mjs';
import { CONFIGS, openPersona } from './lib/b8-survey.mjs';
import { audit } from './lib/b8-survey-checks.mjs';
const env = attachEnvironment();
const c = await openPersona(env, CONFIGS[2], 'control');
await c.ui.go('/login'); await new Promise(r => setTimeout(r, 1200));
const base = await c.ui.ev(audit);
await c.ui.ev(() => {
  // CSP forbids inline style attributes, so styles are set through the CSSOM
  const mk = (tag, text, css, attrs = {}) => { const n = document.createElement(tag); n.textContent = text; Object.assign(n.style, css); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const d = mk('div', '', {}); d.id = 'qa-inject';
  d.append(mk('p', 'LOWCONTRAST sample text', { color: '#bbbbbb', background: '#ffffff', fontSize: '14px' }),
    mk('div', 'WIDE overflow box', { width: '600px', height: '20px', background: '#eeeeee' }),
    mk('div', 'CLIPPED text that is clearly longer than the box', { width: '80px', overflow: 'hidden', whiteSpace: 'nowrap' }),
    mk('button', 'Btn A', { position: 'relative', width: '120px', height: '40px' }),
    mk('button', 'Btn B', { position: 'relative', left: '-60px', width: '120px', height: '40px' }),
    mk('a', 't', { display: 'inline-block', width: '14px', height: '14px' }, { href: '#x' }));
  (document.querySelector('main') ?? document.body).prepend(d);
});
const after = await c.ui.ev(audit);
console.log(await c.ui.ev(() => { const n = document.querySelector('#qa-inject p'); const s = getComputedStyle(n); return [s.color, s.backgroundColor, s.opacity, s.fontSize, s.fontWeight].join(' | ') + ' ' + n.getBoundingClientRect().height; }));
console.log('injected present:', await c.ui.ev(() => !!document.getElementById('qa-inject')), 'measured', base.contrastMeasured, after.contrastMeasured, JSON.stringify(after.lowContrast), after.pageOverflow, JSON.stringify(after.escaping));
const checks = {
  contrast: after.lowContrast.some(i => i.text.includes('LOWCONTRAST')) && !base.lowContrast.some(i => i.text.includes('LOWCONTRAST')),
  pageOverflow: after.pageOverflow > base.pageOverflow || after.escaping.some(e => e.includes('WIDE')),
  clipped: after.clipped.some(e => e.includes('CLIPPED')),
  overlap: after.overlaps.some(e => e.includes('Btn')),
  small: after.small.length > base.small.length
};
console.log(JSON.stringify({ baseline: { overflow: base.pageOverflow, clipped: base.clipped.length, overlaps: base.overlaps.length, lowContrast: base.lowContrast.length }, detected: checks }));
await c.ui.close();
