// Kadran: her sekmenin ana denetimi. İki biçimi var: cetvel (bir değeri çevirir) ve çark (öğeler arasında gezer).
// Fotoğraf verisini bilmez; use() ile verilen öğelerin get/set işlevleriyle konuşur.
const RAD = Math.PI / 180;
export function createDial(root, { onPick = () => {}, onTurn = () => {} } = {}) {
  const c = root.querySelector('canvas'), num = root.querySelector('input'), fan = root.querySelector('.fan'), zero = root.querySelector('.zero');
  let S = { items: [] }, i = 0, k = 1, w = 0, h = 0, t = 0, labels = []; const mem = {};
  const p = () => S.items[i], gap = () => S.thumbs ? k < .6 ? 17 : 11.5 : k < .6 ? 20 : 16, tick = () => (k < .6 ? 1.05 : .72) * RAD, dec = q => (String(q.unit).split('.')[1] || '').length;
  const say = (v, q) => q.fmt ? q.fmt(v) : (v > 0 && q.min < 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('tr-TR', { minimumFractionDigits: dec(q), maximumFractionDigits: dec(q) });
  const fit = (v, q) => +Math.min(q.max, Math.max(q.min, Math.round(v / q.unit) * q.unit)).toFixed(3);
  function pick(j) { if (j < 0 || j >= S.items.length || (j === i && !S.wheel)) return; i = mem[S.id] = j; if (S.wheel) { S.go(j); S.end(); } place(); show(); onPick(); }
  function place() {
    const g = gap(), side = Math.asin(Math.min(1, (w / 2 - 12) / (476 * k))), low = Math.acos(Math.min(1, Math.max(-1, (500 * k - h + (S.thumbs ? 104 : 62)) / (476 * k)))), vis = Math.max(1, Math.min(5, Math.floor(Math.min(side, low) / RAD / g + .12)));
    labels.forEach((b, j) => { const d = j - i, on = Math.abs(d) <= vis; b.style.transform = `rotate(${Math.max(-vis - 1, Math.min(vis + 1, d)) * g}deg) translate(-50%,${-(S.thumbs ? 490 : 476) * k}px)`; b.setAttribute('aria-pressed', !d); b.inert = !on; b.style.opacity = on ? 1 : 0; });
  }
  function show() {
    const q = p(); if (!q || !w) return; const D = devicePixelRatio || 1, v = S.wheel ? i : q.get(); if (v == null) return;
    const min = S.wheel ? 0 : q.min, max = S.wheel ? S.items.length - 1 : q.max, text = S.wheel ? S.text(i) : say(v, q);
    for (const [a, b] of Object.entries({ 'aria-label': S.wheel ? S.name : q.name, 'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': v, 'aria-valuetext': text })) c.setAttribute(a, b);
    if (document.activeElement !== num || S.wheel) num.value = text; num.setAttribute('aria-label', (S.wheel ? S.name : q.name) + ' kadran değeri'); num.readOnly = !!S.wheel; root.classList.toggle('word', !!S.thumbs);
    zero.hidden = !!S.wheel || Math.abs(v - (q.def ?? 0)) < 1e-6;
    if (c.width !== Math.round(w * D) || c.height !== Math.round(h * D)) { c.width = Math.round(w * D); c.height = Math.round(h * D); }
    const g = c.getContext('2d'), x = w / 2, y = 500 * k; g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, w, h);
    g.beginPath(); g.arc(x, y, 500 * k - 1, 0, 7); g.strokeStyle = '#8dffcf'; g.lineWidth = 2; g.stroke();
    const line = (a, r2, col, lw, al) => { const s = Math.sin(a), n = -Math.cos(a); g.beginPath(); g.moveTo(x + s * 430 * k, y + n * 430 * k); g.lineTo(x + s * r2 * k, y + n * r2 * k); g.strokeStyle = col; g.globalAlpha = al; g.lineWidth = lw; g.stroke(); };
    if (S.wheel) { if (!S.thumbs) S.items.forEach((_, j) => { const d = (j - i) * gap(); if (Math.abs(d) < 60) for (let n = 0; n < 5; n++) if (n < 1 || j < S.items.length - 1) line((d + n * gap() / 5) * RAD, n ? 416 : 396, j < i ? '#ff5c9e' : '#8dffcf', n ? 1.4 : 3, 1); }); }
    else {
      const pos = v / q.unit, home = (q.def ?? 0) / q.unit, T = tick(), lo = Math.min(pos, home), hi = Math.max(pos, home), span = 52 * RAD / T;
      for (let n = Math.ceil(Math.max(q.min / q.unit, pos - span) - 1e-6); n <= Math.min(q.max / q.unit, pos + span) + 1e-6; n++) { const m = n % 10 === 0, at = Math.abs(n - home) < .01; line((n - pos) * T, at ? 388 : m ? 398 : 412, n >= lo - .01 && n <= hi + .01 && lo !== hi ? '#ff5c9e' : '#8dffcf', at ? 4 : m ? 2.5 : 1.4, Math.abs(n - pos) > span * .84 ? .35 : 1); }
    }
    g.globalAlpha = 1; if (!S.thumbs) { g.fillStyle = '#ff5c9e'; g.beginPath(); g.moveTo(x - 7, y - 445 * k); g.lineTo(x + 7, y - 445 * k); g.lineTo(x, y - 431 * k); g.fill(); }
  }
  const put = v => { const q = p(); if (S.wheel) { const j = Math.min(S.items.length - 1, Math.max(0, Math.round(v))); if (j === i) return; i = j; S.go(j); place(); } else q.set(fit(v, q)); show(); };
  const val = () => S.wheel ? i : p().get(), unit = () => S.wheel ? 1 : p().unit, end = () => S.wheel ? S.end() : p().end(p().name), soon = () => { clearTimeout(t); const f = end; t = setTimeout(f, 350); };
  let st = null; const stop = () => { if (st) { st = null; onTurn(false); if (p()) end(); } };
  c.onpointerdown = e => { if (!p()) return; c.setPointerCapture(e.pointerId); st = { x: e.clientX, v: val() }; onTurn(true); };
  c.onpointermove = e => { if (st) put(st.v - (e.clientX - st.x) / (430 * k * (S.wheel ? gap() * RAD : tick())) * unit()); }; // cetvel parmakla birlikte kayar
  c.onpointerup = c.onpointercancel = stop;
  const reset = () => { if (p() && !S.wheel) { p().set(p().def ?? 0); show(); end(); } }; c.ondblclick = zero.onclick = reset;
  c.addEventListener('wheel', e => { e.preventDefault(); if (!p()) return; const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? -e.deltaY : e.deltaX; put(val() + Math.sign(d) * unit() * (e.shiftKey && !S.wheel ? 10 : 1)); soon(); }, { passive: false });
  c.onkeydown = e => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 10, PageDown: -10 }[e.key]; if (d && p()) { e.preventDefault(); e.stopPropagation(); put(val() + d * unit()); soon(); } };
  num.onfocus = () => S.wheel ? num.blur() : num.select(); num.onkeydown = e => { if (e.key === 'Enter') num.blur(); };
  num.onchange = () => { const v = parseFloat(num.value.replace(/[−–]/, '-').replace(',', '.')); if (Number.isFinite(v) && p() && !S.wheel) { put(v); end(); } }; num.onblur = () => show();
  return {
    // set: { id, items, start, wheel, thumbs, name, text, go, end }
    use(set) {
      const same = S.id === set.id && S.items.length === set.items.length && labels.length && S.items.every((q, j) => q.name === set.items[j].name && q.img === set.items[j].img);
      S = set; i = Math.min(set.items.length - 1, Math.max(0, set.wheel ? set.start : mem[set.id] ?? set.start ?? 0));
      if (!same) { labels = set.items.map((q, j) => { const b = document.createElement('button'); if (set.thumbs) { b.className = 'lens'; b.title = q.name; b.setAttribute('aria-label', q.name); const m = document.createElement('img'); m.alt = ''; if (q.img) m.src = q.img; b.append(m); } else { b.textContent = q.name; if (q.color) b.style.setProperty('--dot', q.color); } b.onclick = () => pick(j); return b; }); fan.replaceChildren(...labels); }
      place(); show();
    },
    show, next: d => pick(i + d), key: () => p()?.k, img: (j, src) => { const m = labels[j]?.querySelector('img'); if (m) m.src = src; },
    size(W, H, K) { w = W; h = H; k = K; place(); show(); },
  };
}
