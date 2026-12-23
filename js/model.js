// Düzenleme verisi, geometri eşlemesi, eğriler ve hazır görünümler.
export const uid = () => Math.random().toString(36).slice(2, 10);
export const clone = o => JSON.parse(JSON.stringify(o));
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const Z8 = () => [0, 0, 0, 0, 0, 0, 0, 0];

const FLAT = () => ({ hh: [], hs: [], hl: [], ls: [], ss: [] });
export const PRIM = () => ({ lift: [0, 0, 0, 0], gamma: [0, 0, 0, 0], gain: [0, 0, 0, 0], off: [0, 0, 0, 0] });   // ana, kırmızı, yeşil, mavi
export const look = () => ({
  prim: PRIM(), hc: FLAT(), lut: { id: '', mix: 100 }, off: {}, lk: null, nodes: [],
  temp: 0, tint: 0, exp: 0, con: 0, hi: 0, sh: 0, wh: 0, bl: 0,
  tex: 0, cla: 0, deh: 0, vib: 0, sat: 0, bw: false,
  curve: { m: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] },
  mix: { h: Z8(), s: Z8(), l: Z8() },
  grade: { s: [0, 0, 0], m: [0, 0, 0], h: [0, 0, 0], bal: 0 },   // ton, doygunluk, parlaklık
  sharp: 0, srad: 1, smask: 0, nrl: 0, nrc: 0,
  vig: 0, vmid: 50, vfea: 60, grain: 0, gsize: 30,
});
export const geom = () => ({
  crop: { x: 0, y: 0, w: 1, h: 1 }, ang: 0, rot: 0, fx: false, fy: false,
  dist: 0, pv: 0, ph: 0, ca: 0,
});
export const fresh = () => ({ ...look(), ...geom(), spots: [], masks: [] });
// RAW'da kamera keskinleştirmesi yoktur; hafif bir başlangıç değeri verilir.
export const freshRaw = () => ({ ...fresh(), sharp: 30, nrc: 15 });
// Düğümler: her biri kapatılabilir; kapalı düğümün ayarı durur ama uygulanmaz.
export const STAGES = {
  relight: ['rl'],
  light: ['exp', 'con', 'hi', 'sh', 'wh', 'bl', 'temp', 'tint'], prim: ['prim'], curve: ['curve'], color: ['vib', 'sat', 'bw', 'mix', 'hc'], log: ['grade'],
  lut: ['lut'], look: ['lk'], fx: ['tex', 'cla', 'deh', 'vig', 'vmid', 'vfea', 'grain', 'gsize'], detail: ['sharp', 'srad', 'smask', 'nrl', 'nrc'],
};
const DEF = look();
export const changed = (e, st) => STAGES[st].some(k => JSON.stringify(e[k] ?? DEF[k]) !== JSON.stringify(DEF[k]) && !['vmid', 'vfea', 'gsize', 'srad'].includes(k) && !(k === 'lut' && !e.lut?.id));
export function active(e) {
  if (!e.lk && !(e.off && Object.values(e.off).some(Boolean))) return e; const o = { ...e }; for (const s in e.off) if (e.off[s] && STAGES[s]) for (const k of STAGES[s]) o[k] = DEF[k]; return o.lk ? bake(o) : o;
}
// Eklenen düzeltici: temel zincirden sonra, kendi çarkı, eğrisi, maskesi ve gücüyle çalışır.
export const newNode = name => ({ id: uid(), name, off: false, op: 100, mask: null, exp: 0, con: 0, temp: 0, tint: 0, sat: 0, prim: PRIM(), curve: look().curve, hc: FLAT() });
const HUE = Math.PI / 180, flat = c => c.length === 2 && c.every(p => p[0] === p[1]);
function chain(a, b, t) { if (!b || flat(b)) return a; const f = curveFn(a), g = curveFn(b), n = flat(a) ? b.map(p => p[0]) : Array.from({ length: 17 }, (_, i) => i / 16); return n.map(x => { const y = f(x); return [x, y + (g(y) - y) * t]; }); }
function bendAdd(a, b, t, loop) { if (!b?.length) return a; const f = bendFn(a, loop), g = bendFn(b, loop); return Array.from({ length: loop ? 24 : 17 }, (_, i) => { const x = i / (loop ? 24 : 16) * .999; return [x, clamp(f(x) + (g(x) - .5) * t, 0, 1)]; }); }
// Hazır görünüm ayrı bir katmandır: temel ayarların üstüne, gücü kadar eklenir.
export function bake(e) {
  const { v, mix } = e.lk, t = mix / 100, o = { ...e, lk: null }, S = { exp: 5, sharp: 0, srad: 0, smask: 0, nrl: 0, nrc: 0 }; if (!t) return o;
  for (const k in v) if (typeof v[k] === 'number' && typeof DEF[k] === 'number' && S[k] !== 0) o[k] = clamp(e[k] + (v[k] - DEF[k]) * t, DEF[k] && !['exp'].includes(k) ? 0 : -(S[k] || 100), S[k] || 100);
  if (v.bw) o.bw = true; if (v.curve) o.curve = Object.fromEntries(['m', 'r', 'g', 'b'].map(k => [k, chain(e.curve[k], v.curve[k], t)]));
  if (v.mix) o.mix = Object.fromEntries(['h', 's', 'l'].map(k => [k, e.mix[k].map((x, i) => clamp(x + (v.mix[k]?.[i] || 0) * t, -100, 100))]));
  if (v.hc) o.hc = Object.fromEntries(Object.keys(FLAT()).map(k => [k, bendAdd(e.hc?.[k] || [], v.hc[k], t, k[0] === 'h')]));
  if (v.prim) o.prim = Object.fromEntries(Object.keys(PRIM()).map(k => [k, e.prim[k].map((x, i) => x + v.prim[k][i] * t)])); if (v.lut?.id && !e.lut?.id) o.lut = { id: v.lut.id, mix: v.lut.mix * t };
  if (v.grade) { o.grade = { bal: clamp(e.grade.bal + v.grade.bal * t, -100, 100) }; for (const k of ['s', 'm', 'h']) { const [a, r, l] = e.grade[k], [b, q, m] = v.grade[k], x = Math.cos(a * HUE) * r + Math.cos(b * HUE) * q * t, y = Math.sin(a * HUE) * r + Math.sin(b * HUE) * q * t; o.grade[k] = [(Math.atan2(y, x) / HUE + 360) % 360, Math.min(100, Math.hypot(x, y)), clamp(l + m * t, -100, 100)]; } }
  if (v.nodes?.length) o.nodes = [...(e.nodes || []), ...v.nodes]; return o;
}
// Döngüsel (renk tonu) ya da açık uçlu düz eğri; y=0,5 değişiklik yok demektir.
export function bendFn(pts, loop) {
  if (!pts?.length) return () => .5; const p = [...pts].sort((a, b) => a[0] - b[0]);
  const q = loop ? [...p.map(([x, y]) => [x - 1, y]), ...p, ...p.map(([x, y]) => [x + 1, y])] : [[-.001, p[0][1]], ...p, [1.001, p[p.length - 1][1]]]; return curveFn(q);
}
export const pick = (o, tmpl) => Object.fromEntries(Object.keys(tmpl).map(k => [k, clone(o[k] ?? tmpl[k])]));

export const LOCAL = { exp: 0, con: 0, hi: 0, sh: 0, temp: 0, tint: 0, sat: 0, cla: 0, tex: 0, deh: 0 };
export const newMask = type => ({ id: uid(), type, inv: false, lo: 0, hi2: 100, ...LOCAL, strokes: [], col: [0, 0], op: 100 });

// Çıktı (0..1) -> kaynak (0..1). gl.js içindeki GLSL srcUV() ile birebir aynı olmalı.
export function mapper(e, W, H, full) {
  const [Rw, Rh] = e.rot % 2 ? [H, W] : [W, H], hd = Math.hypot(Rw, Rh) / 2;
  const c = full ? { x: 0, y: 0, w: 1, h: 1 } : e.crop;
  const a = e.ang * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
  const pv = e.pv / 100 * .5, ph = e.ph / 100 * .5, di = e.dist / 100 * .3;
  const at = (nx, ny, z) => {
    let x = (nx - .5) * Rw / z, y = (ny - .5) * Rh / z;
    const w = 1 + pv * y / hd + ph * x / hd; x /= w; y /= w;
    [x, y] = [co * x + si * y, -si * x + co * y];
    const k = 1 + di * (x * x + y * y) / (hd * hd); x *= k; y *= k;
    if (e.fx) x = -x; if (e.fy) y = -y;
    const u = x / Rw + .5, v = y / Rh + .5;
    return e.rot === 1 ? [v, 1 - u] : e.rot === 2 ? [1 - u, 1 - v] : e.rot === 3 ? [1 - v, u] : [u, v];
  };
  // Köşelerde boşluk kalmayacak en küçük yakınlaştırma.
  const ok = z => {
    for (let i = 0; i <= 12; i++) for (const [x, y] of [[i / 12, 0], [i / 12, 1], [0, i / 12], [1, i / 12]]) {
      const [u, v] = at(x, y, z);
      if (u < -1e-5 || v < -1e-5 || u > 1.00001 || v > 1.00001) return false;
    }
    return true;
  };
  let zoom = 1;
  if (!ok(1)) { let lo = 1, hi = 8; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; ok(m) ? hi = m : lo = m; } zoom = hi; }
  const fwd = (x, y) => at(c.x + x * c.w, c.y + y * c.h, zoom);
  const inv = (u, v) => {
    let x = .5, y = .5;
    for (let i = 0; i < 10; i++) {
      const [a0, b0] = fwd(x, y), h = 1e-4, [ax, bx] = fwd(x + h, y), [ay, by] = fwd(x, y + h);
      const m = (ax - a0) / h, n = (ay - a0) / h, p = (bx - b0) / h, q = (by - b0) / h, d = m * q - n * p;
      if (!d) break;
      const du = u - a0, dv = v - b0;
      x += (q * du - n * dv) / d; y += (m * dv - p * du) / d;
      if (Math.abs(du) + Math.abs(dv) < 1e-7) break;
    }
    return [x, y];
  };
  return { fwd, inv, zoom, Rw, Rh, c, co, si, pv, ph, di, w: Math.max(1, Math.round(Rw * c.w)), h: Math.max(1, Math.round(Rh * c.h)) };
}

// Monoton kübik (Fritsch–Carlson): eğri noktalar arasında taşma yapmaz.
export function curveFn(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0]), n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-6, p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  for (let i = 0; i < n - 1; i++) {
    if (!d[i]) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return x => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0; while (x > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return clamp((2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * p[i + 1][1] + (t3 - t2) * h * m[i + 1], 0, 1);
  };
}

export const PRESETS = [
  ['Doğal canlı', { vib: 28, con: 12, sh: 18, hi: -18, cla: 8 }],
  ['Altın saat', { temp: 26, tint: 4, hi: -22, sh: 20, vib: 18, grade: { s: [265, 14, 0], m: [40, 8, 0], h: [55, 26, 0], bal: 10 } }],
  ['Mavi saat', { temp: -28, con: 14, sh: 12, vib: 14, grade: { s: [250, 30, 0], m: [0, 0, 0], h: [70, 14, 0], bal: -10 } }],
  ['Soluk film', { con: -14, sat: -14, grain: 26, gsize: 34, temp: 6, curve: { m: [[0, .09], [.25, .25], [.75, .77], [1, .94]] }, grade: { s: [190, 16, 0], m: [0, 0, 0], h: [60, 14, 0], bal: 0 } }],
  ['Sıcak portre', { temp: 9, hi: -26, sh: 22, tex: -14, vib: 10, mix: { h: [0, 4, -8, 0, 0, 0, 0, 0], s: [-6, -4, -12, -22, 0, 0, 0, 0], l: [4, 12, 6, 0, 0, 0, 0, 0] } }],
  ['Turkuaz turuncu', { con: 16, vib: 12, mix: { h: [0, -6, -14, 34, 0, -26, 0, 0], s: [0, 16, 0, -30, 10, 4, -20, -20], l: Z8() }, grade: { s: [215, 34, 0], m: [0, 0, 0], h: [55, 28, 0], bal: 0 } }],
  ['Ağartmalı baskı', { sat: -48, con: 42, cla: 28, hi: -12, grain: 14 }],
  ['Sisli sabah', { con: -20, deh: -26, sh: 20, sat: -16, temp: -8, grade: { s: [230, 14, 6], m: [0, 0, 0], h: [80, 8, 0], bal: 0 } }],
  ['Derin manzara', { deh: 26, cla: 22, vib: 24, hi: -34, sh: 26, tex: 14, vig: -14 }],
  ['Klasik siyah beyaz', { bw: true, con: 24, cla: 14, grain: 16, mix: { h: Z8(), s: Z8(), l: [12, 22, 10, -8, -10, -32, -12, 0] } }],
  ['Sert siyah beyaz', { bw: true, con: 58, cla: 38, bl: -26, wh: 14, vig: -26, grain: 34, gsize: 42, mix: { h: Z8(), s: Z8(), l: [30, 34, 20, 0, -34, -64, -24, 0] } }],
  ['Sepya', { bw: true, con: 6, curve: { m: [[0, .05], [.5, .52], [1, .96]] }, grade: { s: [55, 26, 0], m: [65, 22, 0], h: [80, 18, 0], bal: 0 } }],
].map(([name, v]) => ({ name, v }));

export const withLook = (edit, v, name = '', mix = 100) => ({ ...edit, lk: v ? { name, v: clone(v), mix } : null, off: { ...edit.off, look: false } });
// Ayarları doğrudan yazar (örnek kareler ve eski kayıt denetimi için).
export const merge = (edit, v) => { const l = look(); for (const k in v) if (k in l) l[k] = k === 'curve' ? { ...l.curve, ...clone(v.curve) } : clone(v[k]); return { ...edit, ...l }; };
// Saklanacak derece: maskeye bağlı düzelticiler kareye özgüdür, alınmaz.
export const gradeOf = e => pick({ ...e, nodes: (e.nodes || []).filter(n => !n.mask) }, look());
