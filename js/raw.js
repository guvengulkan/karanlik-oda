// Gerçek RAW işleme: LibRaw (WebAssembly) kendi Worker'ında mozaik çözer; buradan 16 bit doğrusal RGB çıkar.
import { clamp } from './model.js';
import { luma } from './color.js';

// Kalite ayarları: AHD mozaik çözme, kamera beyaz dengesi, Rec. 2020 ana renkleri (geniş alan), gama yok, otomatik parlatma yok.
// highlight 2: patlamış kanallar birbirinden kurulur ve 1.0 üstündeki pay korunur.
const SET = { outputBps: 16, useCameraWb: true, noAutoBright: true, gamm: [1, 1], outputColor: 8, userQual: 3, highlight: 2 };

export async function develop(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer()), w = new Worker(new URL('../vendor/libraw/worker.js', import.meta.url), { type: 'module' });
  const wait = new Map(); let n = 0;
  const fail = m => { for (const [, no] of wait.values()) no(new Error(m)); wait.clear(); };
  w.onmessage = ({ data: d }) => { const p = wait.get(d.id); if (p) { wait.delete(d.id); d.error ? p[1](new Error(d.error)) : p[0](d.out); } };
  w.onerror = () => fail('RAW çözücü yüklenemedi.');
  const call = (fn, args, move = []) => new Promise((ok, no) => { wait.set(n, [ok, no]); w.postMessage({ id: n++, fn, args }, move); });
  try {
    await call('open', [buf, SET], [buf.buffer]);
    const m = await call('metadata', [true]), i = await call('imageData', []);
    if (!i?.data?.length || !(i.data instanceof Uint16Array)) throw new Error('RAW verisi çözülemedi.');
    return { data: i.data, w: i.width, h: i.height, ch: i.colors || Math.round(i.data.length / i.width / i.height), gain: headroom(m), meta: m };
  } finally { w.terminate(); }
}
// highlight>0 iken LibRaw en büyük beyaz dengesi çarpanına böler; bu oran görüntüyü gerçek parlaklığına döndürür.
export function headroom(m) {
  const c = m?.color_data || m || {}, a = [c.cam_mul, c.pre_mul].find(v => v && v[0] > 0 && v[1] > 0 && v[2] > 0);
  if (!a) return 1; const v = Array.from(a).slice(0, 4).filter(x => x > 0); return clamp(Math.max(...v) / Math.min(...v), 1, 8);
}
export function reduce({ data, w, h, ch }, max) {
  const s = Math.max(1, Math.max(w, h) / max), W = Math.max(1, Math.round(w / s)), H = Math.max(1, Math.round(h / s)); if (s === 1) return { data, w, h, ch };
  const n = clamp(Math.ceil(s), 2, 4), o = new Uint16Array(W * H * 3), at = (t, i, lim) => Math.min(lim - 1, Math.floor((t + (i + .5) / n) * s));
  for (let y = 0, q = 0; y < H; y++) for (let x = 0; x < W; x++, q += 3) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < n; j++) { const Y = at(y, j, h) * w; for (let i = 0; i < n; i++) { const k = (Y + at(x, i, w)) * ch; r += data[k]; g += data[k + (ch > 1 ? 1 : 0)]; b += data[k + (ch > 2 ? 2 : 0)]; } }
    o[q] = r / (n * n); o[q + 1] = g / (n * n); o[q + 2] = b / (n * n);
  } return { data: o, w: W, h: H, ch: 3 };
}
// gl.js içindeki RAW ton eğrisinin aynısı (parlaklık için).
const enc = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055, dec = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
export const rawTone = c => { if (c > .35) c = .35 + .65 * (1 - Math.exp(-(c - .35) / .65)); const x = enc(c); return x + (x * x * (3 - 2 * x) - x) * .35; };
// Başlangıç pozlaması: kameranın kendi önizlemesiyle aynı parlaklığa en yakın EV.
export function baseEV(lin, gain, prev) {
  const Q = [.15, .3, .5, .7, .85], K = luma('rec2020'), quant = a => (a.sort((x, y) => x - y), Q.map(q => a[Math.floor(q * (a.length - 1))])), L = [];
  for (let i = 0; i < lin.data.length; i += 9) L.push((K[0] * lin.data[i] + K[1] * lin.data[i + 1] + K[2] * lin.data[i + 2]) / 65535 * gain);
  const r = quant(L); let want = null;
  if (prev) { const d = prev.getContext('2d').getImageData(0, 0, prev.width, prev.height).data, P = []; for (let i = 0; i < d.length; i += 12) P.push(enc(.2126 * dec(d[i] / 255) + .7152 * dec(d[i + 1] / 255) + .0722 * dec(d[i + 2] / 255))); want = quant(P); }
  if (!want) return +clamp(Math.log2(.16 / Math.max(r[2], 1e-4)) * .6, -1, 2.5).toFixed(2);
  let best = [1e9, 0]; for (let e = -2; e <= 4; e += .05) { const s = r.reduce((a, v, i) => a + (rawTone(v * 2 ** e) - want[i]) ** 2, 0); if (s < best[0]) best = [s, e]; } return +best[1].toFixed(2);
}
