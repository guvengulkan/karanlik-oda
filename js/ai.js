import { normals, pack, crisp } from './relight.js';
// Yapay zekâ istemcisi: işçiye küçük bir kopya gönderir, dönen kaba maskeyi fotoğrafın kenarlarına oturtur.
let W = null, n = 0, pics = 0; const wait = new Map();
function call(job, o, onStep) {
  if (!W) { W = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' }); W.onmessage = ({ data: d }) => { const p = wait.get(d.id); if (!p) return; if (d.p) return p[2]?.(d.p); wait.delete(d.id); d.e ? p[1](new Error(d.e)) : p[0](d.r); }; W.onerror = () => { for (const [, no] of wait.values()) no(new Error('worker')); wait.clear(); W = null; }; }
  return new Promise((ok, no) => { const id = ++n; wait.set(id, [ok, no, onStep]); W.postMessage({ id, job, ...o }, o.bmp ? [o.bmp] : []); });
}
export function cancelAI() { if (!W) return; W.terminate(); W = null; for (const [, no] of wait.values()) no(new Error('iptal')); wait.clear(); }
export const KIND = { sky: 'Gökyüzü', subject: 'Konu', person: 'Kişi', skin: 'Cilt', hair: 'Saç', clothes: 'Giysi', depth: 'Derinlik' };
const SIZE = { depth: 99, subject: 5, person: 16, touch: 31 };
export const need = k => ({ sky: 'depth', depth: 'depth', subject: 'subject', touch: 'touch' }[k] || 'person');
export const sizeOf = k => SIZE[need(k)];

// pic: { canvas } → düzenlenmemiş, kırpılmamış kare. raw: aynı fotoğrafın ham sonuçları için önbellek.
export function createAI(pic, raw, onStep) {
  const id = ++pics, bmp = () => createImageBitmap(pic), get = k => raw[k] ||= bmp().then(b => call(k, { bmp: b }, onStep)).catch(e => { delete raw[k]; throw e; });
  const fine = async (m, w, h, opt) => { const r = await call('refine', { bmp: await bmp(), m, mw: w, mh: h, opt }); r.cover = r.data.reduce((a, v) => a + (v > 127), 0) / r.data.length; return r; };
  const lumAt = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(pic, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data; return Float32Array.from({ length: w * h }, (_, i) => (.2126 * d[i * 4] + .7152 * d[i * 4 + 1] + .0722 * d[i * 4 + 2]) / 255); };
  const api = {
    async matte(kind) {
      if (kind === 'depth') { const d = await get('depth'); return fine(d.data, d.w, d.h, { hard: 0, long: 1200 }); }
      if (kind === 'sky') {
        // Derinlik modeli gökyüzünü sonsuz uzak sayar. Karanlık ağaç aralarını elemek için aydınlık ve üst kenara bağlılık da aranır.
        const d = await get('depth'), { w, h } = d, L = lumAt(w, h), far = i => d.data[i] < .014, on = new Uint8Array(w * h), st = []; const top = []; for (let x = 0; x < w; x++) if (far(x)) top.push(L[x]);
        if (top.length < w * .04) return null; top.sort((a, b) => a - b); const med = top[top.length >> 1], ok = i => far(i) && L[i] > med * .3 - .02;
        for (let x = 0; x < w; x++) if (ok(x)) { on[x] = 1; st.push(x); }
        while (st.length) { const i = st.pop(), x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !on[j] && ok(j)) { on[j] = 1; st.push(j); } }
        const r = await fine(Float32Array.from(on), w, h, { eps: 1e-4 }); return r.cover < .01 ? null : r;
      }
      if (kind === 'subject') { const s = await get('subject'); if (s.peak < .5) return null; const r = await fine(s.data, s.w, s.h); return r.cover < .003 || r.cover > .92 ? null : r; }
      const p = await get('person'), n = p.w * p.h, m = new Float32Array(n), idx = { person: [1, 2, 3, 4, 5], skin: [2, 3], hair: [1], clothes: [4] }[kind], bg = p.all[0], face = p.all[3];
      let sure = 0; for (let i = 0; i < n; i++) { if (face[i] > .8 || p.all[2][i] > .85) sure++; for (const k of idx) m[i] += p.all[k][i]; if (bg[i] > .6) m[i] = 0; }
      if (sure < n * .0008) return null; const r = await fine(m, p.w, p.h, { eps: 2e-4 }); return r.cover < .0006 ? null : r;
    },
    // Yeniden ışıklandırma için yüzey: yön (iki bileşen) ve derinlik, fotoğrafın kenarlarına oturtulmuş hâlde.
    async geo() { const d = await get('depth'), N = normals(d.data, d.w, d.h), o = { hard: 0, long: 1100, eps: 2e-3 }; return pack(await fine(N.nx, d.w, d.h, o), await fine(N.ny, d.w, d.h, o), crisp(await fine(d.data, d.w, d.h, { ...o, eps: 6e-4 }))); },
    async touch(pts) { const b = await bmp(), r = await call('touch', { bmp: b, pts, pic: id }, onStep); return fine(r.data, r.w, r.h); },
    lum: lumAt, parts: () => get('person'),
  };
  return api;
}
// Ekle: birleşim; çıkar: fark.
export function join(a, b, sub) { const o = new Uint8Array(a.data.length); if (a.data.length !== b.data.length) return b; for (let i = 0; i < o.length; i++) o[i] = sub ? Math.min(a.data[i], 255 - b.data[i]) : Math.max(a.data[i], b.data[i]); return { w: a.w, h: a.h, data: o }; }
// Bir bölgenin ortanca parlaklığı (0..1, ekran ölçeğinde).
export function tone(L, m) { const v = []; for (let i = 0; i < L.length; i += 7) if (m.data[i] > 150) v.push(L[i]); v.sort((a, b) => a - b); const q = t => v.length ? v[Math.floor(t * (v.length - 1))] : .5; return { lo: q(.1), mid: q(.5), hi: q(.9) }; }
