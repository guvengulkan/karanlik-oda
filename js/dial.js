// Kadran: tek ayarı büyük bir cetvelle çevirir. Fotoğraf verisini bilmez; get/set ile konuşur.
const STEP = .72 * Math.PI / 180, FAN = 16; // çentik aralığı ve etiket aralığı (derece)
export const PARAMS = [
  ['bl', 'Siyahlar'], ['sh', 'Gölgeler'], ['con', 'Kontrast'], ['exp', 'Pozlama', 5], ['hi', 'Parlaklar'], ['wh', 'Beyazlar'], ['temp', 'Sıcaklık'], ['tint', 'Ton'],
  ['vib', 'Canlılık'], ['sat', 'Doygunluk'], ['tex', 'Doku'], ['cla', 'Netlik'], ['deh', 'Pus giderme'], ['vig', 'Kenarlar'],
].map(([k, name, lim = 100]) => ({ k, name, lim, unit: lim / 100 }));
const say = (v, p) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('tr-TR', { minimumFractionDigits: p.lim < 100 ? 2 : 0, maximumFractionDigits: p.lim < 100 ? 2 : 0 });

export function createDial(root, { get, set, end, onPick }) {
  const c = root.querySelector('canvas'), num = root.querySelector('input'), fan = root.querySelector('.fan'); let i = 3, s = 1, w = 0, h = 0, t = 0;
  const p = () => PARAMS[i], clamp = v => Math.min(p().lim, Math.max(-p().lim, Math.round(v / p().unit) * p().unit));
  const labels = PARAMS.map((q, j) => { const b = document.createElement('button'); b.textContent = q.name; b.onclick = () => pick(j); fan.append(b); return b; });
  function pick(j) { if (j < 0 || j >= PARAMS.length) return; i = j; place(); show(); onPick(PARAMS[j].k); }
  function place() {
    const vis = w < 600 ? 2 : 3;
    labels.forEach((b, j) => { const d = j - i, on = Math.abs(d) <= vis; b.style.transform = `rotate(${Math.max(-4, Math.min(4, d)) * FAN}deg) translate(-50%,${-476 * s}px)`; b.setAttribute('aria-pressed', !d); b.inert = !on; b.style.opacity = on ? 1 : 0; });
    c.setAttribute('aria-label', p().name); c.setAttribute('aria-valuemin', -p().lim); c.setAttribute('aria-valuemax', p().lim); num.setAttribute('aria-label', p().name + ' kadran değeri');
  }
  function show() {
    const v = get(p().k); if (v == null || !w) return; const D = devicePixelRatio || 1; if (document.activeElement !== num) num.value = say(v, p());
    c.setAttribute('aria-valuenow', v); c.setAttribute('aria-valuetext', say(v, p()));
    if (c.width !== Math.round(w * D) || c.height !== Math.round(h * D)) { c.width = Math.round(w * D); c.height = Math.round(h * D); }
    const g = c.getContext('2d'), x = w / 2, y = 500 * s; g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, w, h);
    g.beginPath(); g.arc(x, y, 500 * s - 1, 0, 7); g.strokeStyle = '#8dffcf'; g.lineWidth = 2; g.stroke();
    const pos = v / p().unit, lit = (a, b, n) => a <= Math.max(0, b) && a >= Math.min(0, b) && n;
    for (let n = Math.max(-100, Math.ceil(pos - 72)); n <= Math.min(100, pos + 72); n++) {
      const a = (n - pos) * STEP, m = n % 10 === 0, r2 = (n ? m ? 398 : 412 : 388) * s, sx = Math.sin(a), cx = -Math.cos(a), hot = lit(n, pos, pos !== 0);
      g.beginPath(); g.moveTo(x + sx * 430 * s, y + cx * 430 * s); g.lineTo(x + sx * r2, y + cx * r2); g.strokeStyle = hot ? '#ff5c9e' : '#8dffcf'; g.globalAlpha = Math.abs(n - pos) > 60 ? .35 : 1; g.lineWidth = n ? m ? 2.5 : 1.4 : 4; g.stroke();
    }
    g.globalAlpha = 1; g.fillStyle = '#ff5c9e'; g.beginPath(); g.moveTo(x - 8, y - 446 * s); g.lineTo(x + 8, y - 446 * s); g.lineTo(x, y - 432 * s); g.fill();
  }
  const put = v => { set(p().k, +clamp(v).toFixed(2)); show(); }, soon = () => { clearTimeout(t); const q = p(); t = setTimeout(() => end(q.name), 350); };
  let st = null;
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); st = { x: e.clientX, v: get(p().k) }; };
  c.onpointermove = e => { if (st) put(st.v - (e.clientX - st.x) / (430 * s * STEP) * p().unit); }; // cetvel parmakla birlikte kayar
  c.onpointerup = c.onpointercancel = () => { if (st) { st = null; end(p().name); } };
  c.ondblclick = () => { put(0); end(p().name); };
  c.addEventListener('wheel', e => { e.preventDefault(); const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? -e.deltaY : e.deltaX; put(get(p().k) + Math.sign(d) * p().unit * (e.shiftKey ? 10 : 1)); soon(); }, { passive: false });
  c.onkeydown = e => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 10, PageDown: -10 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); put(get(p().k) + d * p().unit); soon(); } };
  num.onfocus = () => num.select(); num.onkeydown = e => { if (e.key === 'Enter') num.blur(); };
  num.onchange = () => { const v = parseFloat(num.value.replace(/[−–]/, '-').replace(',', '.')); if (Number.isFinite(v)) { put(v); end(p().name); } }; num.onblur = () => show();
  return { show, pick, next: d => pick(i + d), key: () => p().k, size(W, H, k) { w = W; h = H; s = k; place(); show(); } };
}
