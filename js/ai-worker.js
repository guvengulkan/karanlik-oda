// Yapay zekâ işçisi: modeller bu siteden iner, tarayıcıda çalışır, fotoğraf hiçbir yere gönderilmez.
// Modeller yayımlandıkları hâliyle kullanılır: Depth Anything V2 (derinlik), U²-Net (konu), MediaPipe (kişi bölümleri, dokunarak seçme).
const V = new URL('../vendor/ai/', import.meta.url).href;
let ortP, mpP; const ses = {}, seg = {};
const tell = (id, p) => self.postMessage({ id, p });
async function fetchModel(name, id) {
  const url = V + name, c = await caches?.open('ko-ai-1').catch(() => null), hit = await c?.match(url); if (hit) return new Uint8Array(await hit.arrayBuffer());
  const r = await fetch(url); if (!r.ok) throw new Error('indirilemedi'); const all = +r.headers.get('content-length') || 0, rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; if (all) tell(id, { down: Math.min(1, n / all), mb: all / 1e6 }); }
  const b = new Uint8Array(n); let q = 0; for (const x of parts) { b.set(x, q); q += x.length; } c?.put(url, new Response(b)).catch(() => {}); return b;
}
const ort = () => ortP ||= import(V + 'ort.wasm.min.mjs').then(o => { o.env.wasm.wasmPaths = V; o.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1; return o; });
const session = (n, id) => ses[n] ||= (async () => { const o = await ort(), b = await fetchModel(n, id); tell(id, { run: 1 }); return o.InferenceSession.create(b, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); })().catch(e => { delete ses[n]; throw e; });
const vision = () => mpP ||= import(V + 'vision_bundle.mjs').then(async m => ({ m, f: await m.FilesetResolver.forVisionTasks(V.slice(0, -1), true) }));
const canvas = (bmp, w, h) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h); return [c, g.getImageData(0, 0, w, h)]; };
const MEAN = [.485, .456, .406], STD = [.229, .224, .225];
function tensor(o, im) { const { data: d, width: w, height: h } = im, n = w * h, f = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) f[c * n + i] = (d[i * 4 + c] / 255 - MEAN[c]) / STD[c]; return new o.Tensor('float32', f, [1, 3, h, w]); }
const RUN = {
  // Göreli yakınlık: 0 uzak, 1 yakın. zero: gökyüzü gibi sonsuz uzaklık için ham değer oranı.
  async depth({ bmp }, id) {
    const o = await ort(), s = await session('derinlik.onnx', id), k = 518 / Math.max(bmp.width, bmp.height), r = v => Math.max(14, Math.round(v * k / 14) * 14), w = r(bmp.width), h = r(bmp.height);
    const out = await s.run({ image: tensor(o, canvas(bmp, w, h)[1]) }), d = out.depth.data, dims = out.depth.dims; let mx = 1e-6; for (const v of d) if (v > mx) mx = v;
    return { w: dims[2], h: dims[1], data: Float32Array.from(d, v => Math.max(0, v / mx)) };
  },
  async subject({ bmp }, id) {
    const o = await ort(), s = await session('konu.onnx', id), out = await s.run({ [s.inputNames[0]]: tensor(o, canvas(bmp, 320, 320)[1]) }), d = out[s.outputNames[0]].data; let a = 1e9, b = -1e9; for (const v of d) { if (v < a) a = v; if (v > b) b = v; }
    return { w: 320, h: 320, peak: b, data: Float32Array.from(d, v => (v - a) / (b - a || 1)) };
  },
  async person({ bmp }, id) {
    const { m, f } = await vision(); const s = await (seg.p ||= fetchModel('kisi.tflite', id).then(b => (tell(id, { run: 1 }), m.ImageSegmenter.createFromOptions(f, { baseOptions: { modelAssetBuffer: b, delegate: 'CPU' }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true }))));
    const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height)), [c] = canvas(bmp, Math.round(bmp.width * k), Math.round(bmp.height * k)), r = s.segment(c), M = r.confidenceMasks, out = M.map(x => x.getAsFloat32Array().slice()), w = M[0].width, h = M[0].height; r.close(); return { w, h, all: out };
  },
  // pts: [x, y, çıkar mı]; aynı karede görüntü bir kez kodlanır, sonraki dokunuşlar yalnız hafif çözücüyü çalıştırır.
  async touch({ bmp, pts, pic }, id) {
    const { m, f } = await vision(); const s = await (seg.t ||= fetchModel('dokun.task', id).then(b => (tell(id, { run: 1 }), m.InteractiveSegmenter.createFromOptions({ ...f, wasmLoaderPath: f.wasmLoaderPath + '?t' }, { baseOptions: { modelAssetBuffer: b, delegate: 'CPU' } }))).catch(e => { seg.t = null; throw e; }));
    if (s.pic !== pic) { const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height)); s.setImage(canvas(bmp, Math.round(bmp.width * k), Math.round(bmp.height * k))[0]); s.pic = pic; }
    const q = s.segment(pts.map(([x, y, no]) => ({ brushMode: no ? 2 : 1, point: [{ x, y }], isCompleted: true }))), out = { w: q.width, h: q.height, data: q.getAsFloat32Array().slice() }; q.close?.(); return out;
  },
};
// Kılavuzlu filtre: kaba maskeyi fotoğrafın kendi kenarlarına oturtur.
function box(a, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const k = y * w; let s = 0; for (let x = -r; x <= r; x++) s += a[k + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[k + x] = s / (2 * r + 1); s += a[k + Math.min(w - 1, x + r + 1)] - a[k + Math.max(0, x - r)]; } }
  const s = new Float32Array(w); for (let y = -r; y <= r; y++) { const k = Math.min(h - 1, Math.max(0, y)) * w; for (let x = 0; x < w; x++) s[x] += t[k + x]; }
  for (let y = 0; y < h; y++) { const k = y * w, p = Math.min(h - 1, y + r + 1) * w, q = Math.max(0, y - r) * w; for (let x = 0; x < w; x++) { o[k + x] = s[x] / (2 * r + 1); s[x] += t[p + x] - t[q + x]; } } return o;
}
function up(m, mw, mh, w, h) { const o = new Float32Array(w * h); for (let y = 0; y < h; y++) { const v = Math.max(0, Math.min(mh - 1, (y + .5) * mh / h - .5)), y0 = Math.floor(v), y1 = Math.min(mh - 1, y0 + 1), fy = v - y0; for (let x = 0; x < w; x++) { const u = Math.max(0, Math.min(mw - 1, (x + .5) * mw / w - .5)), x0 = Math.floor(u), x1 = Math.min(mw - 1, x0 + 1), fx = u - x0; o[y * w + x] = (m[y0 * mw + x0] * (1 - fx) + m[y0 * mw + x1] * fx) * (1 - fy) + (m[y1 * mw + x0] * (1 - fx) + m[y1 * mw + x1] * fx) * fy; } } return o; }
function refine(bmp, m, mw, mh, { long = 1536, hard = 1, eps = 4e-4 } = {}) {
  const k = Math.min(1, long / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k)), d = canvas(bmp, w, h)[1].data, n = w * h;
  const I = new Float32Array(n); for (let i = 0; i < n; i++) I[i] = (d[i * 4] * .35 + d[i * 4 + 1] * .4 + d[i * 4 + 2] * .25) / 255;
  const p = up(m, mw, mh, w, h), r = Math.max(2, Math.round(Math.max(w, h) / Math.max(mw, mh) * 2.2)), mul = (a, b) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o; };
  const mI = box(I, w, h, r), mp = box(p, w, h, r), Ip = box(mul(I, p), w, h, r), II = box(mul(I, I), w, h, r), a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { a[i] = (Ip[i] - mI[i] * mp[i]) / (II[i] - mI[i] * mI[i] + eps); b[i] = mp[i] - a[i] * mI[i]; }
  const A = box(a, w, h, r), B = box(b, w, h, r), o = new Uint8Array(n); for (let i = 0; i < n; i++) { let v = A[i] * I[i] + B[i]; if (hard) { v = Math.min(1, Math.max(0, (v - .12) / .76)); v = v * v * (3 - 2 * v); } o[i] = Math.min(255, Math.max(0, v * 255 + .5)); } return { w, h, data: o };
}
Object.assign(RUN, { async refine({ bmp, m, mw, mh, opt }) { return refine(bmp, m, mw, mh, opt); } });
let chain = Promise.resolve();
self.onmessage = ({ data }) => { chain = chain.then(async () => { try { const t = performance.now(), r = await RUN[data.job](data, data.id); r.ms = performance.now() - t; self.postMessage({ id: data.id, r }, (r.all || [r.data]).map(x => x.buffer)); } catch (e) { console.warn('AI', data.job, e); self.postMessage({ id: data.id, e: String(e?.message || e) }); } data.bmp?.close?.(); }); };
