// In-page audits for the B8 screen survey. Each function runs inside the page (Runtime.evaluate) and returns plain JSON.
// Never reads input values; only geometry, computed styles and visible labels.

export function audit() {
  const vw = document.documentElement.clientWidth;
  const visible = node => { const r = node.getBoundingClientRect(); const s = getComputedStyle(node); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0; };
  const label = node => (node.getAttribute('aria-label') || node.textContent || node.getAttribute('placeholder') || node.id || node.tagName).replace(/\s+/g, ' ').trim().slice(0, 40);
  const inScroller = node => { for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (['auto', 'scroll', 'hidden', 'clip'].includes(o) && p.scrollWidth > p.clientWidth) return true; } return false; };
  const out = { path: location.pathname, vw, theme: document.documentElement.dataset.theme ?? null, bodyBg: getComputedStyle(document.body).backgroundColor };

  // 1. horizontal overflow of the page and elements that stick out to the right/left of the viewport
  out.pageOverflow = document.documentElement.scrollWidth - vw;
  out.escaping = [...document.querySelectorAll('body *')].filter(n => visible(n) && !n.closest('.skip-link') && !inScroller(n)).filter(n => { const r = n.getBoundingClientRect(); return r.right > vw + 1 || r.left < -1; }).slice(0, 6).map(n => `${n.tagName.toLowerCase()}.${String(n.className).slice(0, 30)} "${label(n)}" ${Math.round(n.getBoundingClientRect().left)}..${Math.round(n.getBoundingClientRect().right)}`);

  // 2. clipped text (hard clip without ellipsis) and ellipsis truncation
  const hard = [], ellipsis = [];
  for (const n of document.querySelectorAll('body *')) {
    if (!visible(n) || n.closest('.skip-link,.sr-only') || n.tagName === 'CAPTION') continue;
    const s = getComputedStyle(n);
    if (n.scrollWidth > n.clientWidth + 1 && n.clientWidth > 0 && ['hidden', 'clip'].includes(s.overflowX) && n.children.length < 4) {
      (s.textOverflow === 'ellipsis' ? ellipsis : hard).push(`${n.tagName.toLowerCase()}.${String(n.className).slice(0, 30)} "${label(n)}" ${n.scrollWidth}>${n.clientWidth}`);
    }
    if (n.scrollHeight > n.clientHeight + 2 && ['hidden', 'clip'].includes(s.overflowY) && n.clientHeight > 0 && n.children.length < 4 && s.display !== 'inline') hard.push(`${n.tagName.toLowerCase()}.${String(n.className).slice(0, 30)} "${label(n)}" h ${n.scrollHeight}>${n.clientHeight}`);
  }
  out.clipped = hard.slice(0, 6); out.ellipsis = ellipsis.slice(0, 4);

  // 3. overlapping controls and tiny touch targets (only controls that are really on top at their centre)
  const controls = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=menuitem]')].filter(n => visible(n) && !n.closest('.skip-link'));
  const onTop = n => {
    const r = n.getBoundingClientRect();
    return [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5]].some(([fx, fy]) => {
      const x = Math.min(Math.max(r.x + r.width * fx, 0), vw - 1), y = Math.min(Math.max(r.y + r.height * fy, 0), innerHeight - 1);
      const top = document.elementFromPoint(x, y); return !top || n.contains(top) || top.contains(n);
    });
  };
  const shown = controls.filter(onTop);
  const overlaps = [];
  for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
    const a = shown[i], b = shown[j]; if (a.contains(b) || b.contains(a) || (a.labels && [...a.labels].includes(b)) || (b.labels && [...b.labels].includes(a))) continue;
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (w > 4 && h > 4 && w * h > 0.2 * Math.min(ra.width * ra.height, rb.width * rb.height)) overlaps.push(`"${label(a)}" x "${label(b)}" ${Math.round(w)}x${Math.round(h)}`);
  }
  out.overlaps = overlaps.slice(0, 5);
  out.small = shown.filter(n => { const r = n.getBoundingClientRect(); return (r.width < 24 || r.height < 24) && n.type !== 'checkbox' && n.type !== 'radio' && !(n.tagName === 'A' && getComputedStyle(n).display === 'inline'); }).slice(0, 5).map(n => `"${label(n)}" ${Math.round(n.getBoundingClientRect().width)}x${Math.round(n.getBoundingClientRect().height)}`);

  // 4. contrast (WCAG AA): text colour vs effective background; skip disabled, hidden, gradients/images
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const background = node => {
    const layers = [];
    for (let p = node; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.backgroundImage !== 'none') return null;
      const c = parse(s.backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a === 1) break; }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 }; if (!layers.length || layers[layers.length - 1].a < 1) base = parse(getComputedStyle(document.documentElement).backgroundColor)?.a === 1 ? parse(getComputedStyle(document.documentElement).backgroundColor) : base;
    for (const l of layers.reverse()) base = over(l, base);
    return base;
  };
  const low = new Map(); let measured = 0, unknown = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const text = t.textContent.replace(/\s+/g, ' ').trim(); if (!text) continue;
    const n = t.parentElement; if (!n || !visible(n) || n.closest('.skip-link,[disabled],[aria-disabled=true],script,style')) continue;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName)) continue;
    const s = getComputedStyle(n); const bg = background(n); if (!bg) { unknown++; continue; }
    let fg = parse(s.color); if (!fg) continue; fg = over({ ...fg, a: fg.a * Number(s.opacity) }, bg);
    const ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05);
    const px = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700, large = px >= 24 || (px >= 18.66 && bold);
    measured++;
    if (ratio < (large ? 3 : 4.5)) { const key = `${text.slice(0, 28)}|${s.color}|${s.backgroundColor}`; if (!low.has(key)) low.set(key, { text: text.slice(0, 40), ratio: Math.round(ratio * 100) / 100, need: large ? 3 : 4.5, color: s.color, px }); }
  }
  out.contrastMeasured = measured; out.contrastUnknownBg = unknown; out.lowContrast = [...low.values()].sort((a, b) => a.ratio - b.ratio).slice(0, 6);
  out.controlCount = controls.length;
  out.textLen = document.body.innerText.length;
  return out;
}

// Interactive elements that must be reachable with the keyboard (visible, enabled, not tabindex=-1).
export function focusables() {
  const visible = node => { const r = node.getBoundingClientRect(); const s = getComputedStyle(node); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  return [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[tabindex]')].filter(n => visible(n) && !n.disabled && n.getAttribute('tabindex') !== '-1' && !n.closest('[inert],[aria-hidden=true]')).map(n => (n.getAttribute('aria-label') || n.textContent || n.id || n.tagName).replace(/\s+/g, ' ').trim().slice(0, 30));
}

// Describes document.activeElement: label and whether it has a visible focus indicator.
export function activeInfo() {
  const n = document.activeElement; if (!n || n === document.body) return null;
  const repeat = !!n.dataset.qaSeen; n.dataset.qaSeen = '1';
  const s = getComputedStyle(n);
  const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 && s.outlineColor !== 'rgba(0, 0, 0, 0)';
  const shadow = s.boxShadow !== 'none';
  const r = n.getBoundingClientRect();
  return { repeat, key: n.tagName + '|' + (n.id || '') + '|' + (n.getAttribute('aria-label') || n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30) + '|' + Math.round(r.x) + ',' + Math.round(r.y), label: (n.getAttribute('aria-label') || n.textContent || n.id || n.tagName).replace(/\s+/g, ' ').trim().slice(0, 30), indicator: outline || shadow, inView: r.bottom > 0 && r.top < innerHeight, dialog: !!n.closest('[role=dialog],dialog') };
}

export function unreached() {
  const visible = node => { const r = node.getBoundingClientRect(); const s = getComputedStyle(node); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  return [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[tabindex]')]
    .filter(n => visible(n) && !n.disabled && n.getAttribute('tabindex') !== '-1' && !n.closest('[inert],[aria-hidden=true]') && !n.dataset.qaSeen && !(n.closest('dialog:not([open])')))
    .map(n => n.tagName.toLowerCase() + ':' + (n.getAttribute('aria-label') || n.labels?.[0]?.textContent || n.textContent || n.id || '').replace(/\s+/g, ' ').trim().slice(0, 30));
}
