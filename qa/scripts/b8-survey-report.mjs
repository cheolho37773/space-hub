// Condenses .cache/runs/B8/survey.jsonl into one line per finding. Usage: node qa/scripts/b8-survey-report.mjs [--all]
import { readFileSync } from 'node:fs';
const rows = readFileSync('.cache/runs/B8/survey.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l));
const out = [];
for (const r of rows) {
  const tag = `${r.cfg} ${r.id}${r.state && r.state !== 'default' ? '/' + r.state : ''}`;
  if (r.error) { out.push(`${tag}: ERROR ${r.error}`); continue; }
  const a = r.audit, f = r.focus, p = r.problems ?? {};
  const bad = [];
  if (a) {
    if (a.pageOverflow > 0) bad.push(`pageOverflow ${a.pageOverflow}px`);
    if (a.escaping.length) bad.push('escaping ' + a.escaping.join('; '));
    if (a.clipped.length) bad.push('clipped ' + a.clipped.join('; '));
    if (a.overlaps.length) bad.push('overlap ' + a.overlaps.join('; '));
    if (a.small.length && r.cfg.startsWith('390')) bad.push('small ' + a.small.join('; '));
    if (a.lowContrast.length) bad.push('contrast ' + a.lowContrast.map(c => `"${c.text}" ${c.ratio}<${c.need}`).join('; '));
    if (r.state === 'default' && r.cfg.endsWith('dark') && a.theme !== 'dark' && a.theme !== null) bad.push('theme=' + a.theme);
  }
  if (f) { if (f.noIndicator.length) bad.push('noFocusRing ' + f.noIndicator.join(', ')); if (!f.capped && f.focusables - f.reached > 0) bad.push(`unreached ${f.focusables - f.reached}/${f.focusables}: ${(f.unreachedLabels ?? []).join(', ')}`); }
  if (p.csp || p.exceptions) bad.push(`csp ${p.csp} exceptions ${p.exceptions} ${JSON.stringify(r.problemText?.exceptions ?? [])}`);
  if (p.console && r.state !== 'error') bad.push(`console ${p.console} ${JSON.stringify(r.problemText?.console ?? [])}`);
  if (r.opened !== undefined || r.state === 'dialog' || r.state === 'menu') { const d = [r.trapHeld === false && 'noTrap', r.closedByEsc === false && 'escFails', r.focusReturned === false && 'focusNotReturned(' + r.focusAfter + ')', r.focusInside === false && 'focusNotInside', r.opened === null && 'noDialog'].filter(Boolean); if (d.length) bad.push('dialog ' + d.join(',')); }
  if (bad.length || process.argv.includes('--all')) out.push(`${tag}: ${bad.join(' | ') || 'ok'}`);
}
console.log(`${rows.length} rows, ${out.length} listed`);
console.log(out.join('\n'));
