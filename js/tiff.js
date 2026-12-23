// TIFF okuyucu: 8, 16 ve 32 bit; RGB, gri, paletli. Çıktı RAW ile aynı biçimde: 16 bit doğrusal, Rec. 2020 ana renkleri.
// Worker olarak yüklendiğinde de bu dosya çalışır (en alttaki dinleyici).
import { inv, mul, toPCS } from './color.js';

export function openTiff(blob) {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('./tiff.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data: d }) => { w.terminate(); d.error ? no(new Error(d.error)) : ok(d); };
    w.onerror = () => { w.terminate(); no(new Error('TIFF okuyucu yüklenemedi.')); }; w.postMessage(blob);
  });
}
class Bad extends Error {}
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };

function dirs(dv) {
  const m = dv.getUint16(0), le = m === 0x4949, v = dv.getUint16(2, le); if ((!le && m !== 0x4d4d) || (v !== 42 && v !== 43)) throw new Bad('Bu dosya geçerli bir TIFF değil.');
  if (v === 43) throw new Bad('BigTIFF biçimi açılamıyor. Dosyayı normal TIFF olarak kaydedin.');
  const out = [], seen = new Set(); let off = dv.getUint32(4, le);
  while (off && !seen.has(off) && out.length < 32) {
    seen.add(off); const n = dv.getUint16(off, le), t = {};
    for (let i = 0; i < n; i++) {
      const o = off + 2 + i * 12, type = dv.getUint16(o + 2, le), c = dv.getUint32(o + 4, le), z = SIZE[type]; if (!z) continue;
      const p = z * c > 4 ? dv.getUint32(o + 8, le) : o + 8; if (p + z * c > dv.byteLength) { if (z * c > 4 && i > 0) continue; throw new RangeError(); }
      t[dv.getUint16(o, le)] = { at: p, len: z * c, get: () => type === 3 || type === 4 || type === 13 || type === 1 ? Array.from({ length: c }, (_, k) => z === 2 ? dv.getUint16(p + k * 2, le) : z === 4 ? dv.getUint32(p + k * 4, le) : dv.getUint8(p + k)) : [] };
    }
    out.push(t); off = dv.getUint32(off + 2 + n * 12, le);
  }
  return { le, list: out };
}
/* ---------- sıkıştırma ---------- */
function lzw(s, want) {
  const o = new Uint8Array(want), pre = new Uint16Array(4097), ch = new Uint8Array(4097), ln = new Uint16Array(4097); for (let i = 0; i < 256; i++) { ch[i] = i; ln[i] = 1; }
  let q = 0, bits = 9, next = 258, old = -1, acc = 0, have = 0, p = 0;
  while (q < want) {
    while (have < bits) { if (p >= s.length) return o; acc = (acc << 8 | s[p++]) & 0xffffff; have += 8; }
    const c = acc >> (have - bits) & ((1 << bits) - 1); have -= bits;
    if (c === 257) break; if (c === 256) { bits = 9; next = 258; old = -1; continue; }
    if (old < 0) { if (c > 255) throw new RangeError(); o[q++] = c; old = c; continue; }
    if (c > next) throw new RangeError();
    const isNew = c === next, from = isNew ? old : c, n = ln[from]; let k = from; for (let i = n - 1; i >= 0; i--) { if (q + i < want) o[q + i] = ch[k]; k = pre[k]; }
    const first = o[q]; if (isNew && q + n < want) o[q + n] = first; q += n + (isNew ? 1 : 0);
    if (next < 4096) { pre[next] = old; ch[next] = first; ln[next] = ln[old] + 1; next++; }
    bits = next >= 2047 ? 12 : next >= 1023 ? 11 : next >= 511 ? 10 : 9; old = c;
  } return o;
}
function packbits(s, want) { const o = new Uint8Array(want); let p = 0, q = 0; while (p < s.length && q < want) { const n = s[p++] << 24 >> 24; if (n >= 0) { const e = Math.min(n + 1, want - q); o.set(s.subarray(p, p + e), q); p += n + 1; q += n + 1; } else if (n !== -128) { o.fill(s[p++], q, q + 1 - n); q += 1 - n; } } return o; }
async function inflate(s, want) {
  const o = new Uint8Array(want), r = new Blob([s]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(); let q = 0;
  try { while (q < want) { const { done, value } = await r.read(); if (done) break; o.set(value.subarray(0, want - q), q); q += value.length; } r.cancel().catch(() => {}); } catch (e) { if (q < want) throw new RangeError(); } return o;
}
/* ---------- ICC ---------- */
const srgb = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
function profile(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), sig = o => String.fromCharCode(...u8.subarray(o, o + 4)), t = {}, n = dv.getUint32(128), space = sig(16);
  for (let i = 0; i < n; i++) { const o = 132 + i * 12; t[sig(o)] = dv.getUint32(o + 4); }
  const s15 = o => dv.getInt32(o) / 65536, xyz = k => [8, 12, 16].map(d => s15(t[k] + d));
  const trc = k => {
    const o = t[k]; if (o === undefined) return null;
    if (sig(o) === 'curv') { const c = dv.getUint32(o + 8); if (!c) return v => v; if (c === 1) { const g = dv.getUint16(o + 12) / 256; return v => v ** g; } const a = Float64Array.from({ length: c }, (_, i) => dv.getUint16(o + 12 + i * 2) / 65535); return v => { const x = v * (c - 1), i = Math.min(c - 2, Math.floor(x)); return a[i] + (a[i + 1] - a[i]) * (x - i); }; }
    if (sig(o) !== 'para') return null;
    const f = dv.getUint16(o + 8), [g, a = 1, b = 0, c = 0, d = 0, e = 0, h = 0] = Array.from({ length: [1, 3, 4, 5, 7][f] || 1 }, (_, i) => s15(o + 12 + i * 4));
    return [v => v ** g, v => v >= -b / a ? (a * v + b) ** g : 0, v => v >= -b / a ? (a * v + b) ** g + c : c, v => v >= d ? (a * v + b) ** g : c * v, v => v >= d ? (a * v + b) ** g + e : c * v + h][f];
  };
  let name = ''; if (t.desc !== undefined) { const o = t.desc; name = sig(o) === 'desc' ? sigs(u8, o + 12, dv.getUint32(o + 8) - 1) : sig(o) === 'mluc' ? new TextDecoder('utf-16be').decode(u8.subarray(o + dv.getUint32(o + 24), o + dv.getUint32(o + 24) + dv.getUint32(o + 20))) : ''; }
  name = name.replace(/\0/g, '').replace(/ compatible$/, '').trim().slice(0, 40);
  if (space === 'GRAY') return { space, name, trc: [trc('kTRC')] };
  if (space !== 'RGB ' || !('rXYZ' in t && 'gXYZ' in t && 'bXYZ' in t)) return { space, name, trc: [null] };
  const c = ['rXYZ', 'gXYZ', 'bXYZ'].map(xyz); return { space, name, trc: ['rTRC', 'gTRC', 'bTRC'].map(trc), m: [0, 1, 2].map(r => c.map(v => v[r])) };
}
const sigs = (u8, o, n) => new TextDecoder().decode(u8.subarray(o, o + Math.max(0, n)));

/* ---------- çözme ---------- */
export async function decodeTiff(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), { le, list } = dirs(dv), one = (t, k, d) => t[k]?.get()[0] ?? d;
  // İlk tam boy sayfa: küçük resimler atlanır. Katmanlı Photoshop dosyalarında bu, birleştirilmiş görüntüdür.
  const t = list.find(d => d[256] && !(one(d, 254, 0) & 1)) || list.find(d => d[256]); if (!t) throw new Bad('TIFF içinde fotoğraf bulunamadı.');
  const w = one(t, 256), h = one(t, 257), spp = one(t, 277, 1), bps = t[258]?.get() || [1], bits = bps[0], fmt = one(t, 339, 1), ph = one(t, 262, 2), comp = one(t, 259, 1), pred = one(t, 317, 1), planar = one(t, 284, 1) === 2 && spp > 1, float = fmt === 3;
  if (ph === 5) throw new Bad('CMYK TIFF açılamıyor. Dosyayı RGB olarak kaydedip yeniden ekleyin.');
  if (ph === 8 || ph === 9 || ph === 10) throw new Bad('Lab renkli TIFF açılamıyor. Dosyayı RGB olarak kaydedip yeniden ekleyin.');
  if (![1, 5, 8, 32946, 32773].includes(comp)) throw new Bad(comp === 6 || comp === 7 ? 'JPEG sıkıştırmalı TIFF açılamıyor. LZW, ZIP ya da sıkıştırmasız kaydedin.' : 'Bu TIFF sıkıştırması desteklenmiyor. LZW, ZIP ya da sıkıştırmasız kaydedin.');
  if (ph > 3 || bps.some(b => b !== bits) || !(float ? [16, 32] : [8, 16, 32]).includes(bits) || (fmt !== 1 && fmt !== 3 && fmt !== 4) || (ph === 2 && spp < 3) || (ph === 3 && bits !== 8)) throw new Bad('Bu TIFF türü desteklenmiyor. 8, 16 ya da 32 bit RGB veya gri olarak kaydedin.');
  if (!(w > 0 && h > 0) || spp > 32) throw new RangeError(); if (w * h > 160e6) throw new Bad('Bu TIFF çok büyük. En çok 160 megapiksel açılabilir.');

  const icc = t[34675]?.len > 128 ? profile(u8.slice(t[34675].at, t[34675].at + t[34675].len)) : null, color = ph === 2 || ph === 3;
  if (icc && (icc.trc.some(f => !f) || (color ? icc.space !== 'RGB ' : icc.space !== 'GRAY'))) { if (color || icc.space !== 'RGB ' || icc.trc.some(f => !f)) throw new Bad(`“${icc.name || 'Bu'}” renk profili desteklenmiyor. Dosyayı Adobe RGB, ProPhoto ya da sRGB olarak kaydedin.`); }
  const M = color ? mul(inv(toPCS('rec2020')), icc?.m || toPCS('srgb')) : null, N = bits === 8 ? 256 : 65536, plain = float ? v => v : srgb;
  const lut = [0, 1, 2].map(c => { const f = icc ? icc.trc[c] || icc.trc[0] : plain; return Float32Array.from({ length: N }, (_, i) => f(i / (N - 1))); });
  const pal = ph === 3 && t[320].get(), or = one(t, 274, 1), turn = or > 4 && or < 9, W = turn ? h : w, H = turn ? w : h, out = new Uint16Array(w * h * 3);
  const [o0, dx, dy] = { 2: [w - 1, -1, w], 3: [w * h - 1, -1, -w], 4: [(h - 1) * w, 1, -w], 5: [0, h, 1], 6: [h - 1, h, -1], 7: [(w - 1) * h + h - 1, -h, -1], 8: [(w - 1) * h, -h, 1] }[or] || [0, 1, w];

  const tile = !!t[322], bw = tile ? one(t, 322) : w, bh = tile ? one(t, 323) : Math.min(h, one(t, 278, h)), at = (t[tile ? 324 : 273])?.get(), len = (t[tile ? 325 : 279])?.get(), nx = Math.ceil(w / bw), ny = Math.ceil(h / bh), n = nx * ny, B = bits / 8, sp = planar ? 1 : spp, row = bw * sp * B;
  if (!at || !(bw > 0 && bh > 0) || at.length < n * (planar ? Math.min(spp, color && ph === 2 ? 3 : 1) : 1)) throw new RangeError();
  const half = v => { const e = v >> 10 & 31, f = v & 1023, s = v >> 15 ? -1 : 1; return s * (e ? e === 31 ? 65504 : 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * f / 1024); };
  async function block(i, rows) {
    const want = row * rows, L = len?.[i] ?? want; if (at[i] + (comp === 1 ? Math.min(want, L) : L) > buf.byteLength) throw new RangeError();
    const s = u8.subarray(at[i], at[i] + L); let d = comp === 1 ? new Uint8Array(want) : comp === 5 ? lzw(s, want) : comp === 32773 ? packbits(s, want) : await inflate(s, want); if (comp === 1) d.set(s.subarray(0, want));
    if (pred === 3) { const m = bw * sp, q = new Uint8Array(want); for (let y = 0; y < rows; y++) { const o = y * row; for (let x = sp; x < row; x++) d[o + x] += d[o + x - sp]; for (let x = 0; x < m; x++) for (let b = 0; b < B; b++) q[o + x * B + (le ? B - 1 - b : b)] = d[o + b * m + x]; } d = q; }
    const native = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1; if (B > 1 && le !== native) for (let k = 0; k < want; k += B) for (let a = k, b = k + B - 1; a < b; a++, b--) { const x = d[a]; d[a] = d[b]; d[b] = x; }
    const v = B === 1 ? d : B === 2 ? new Uint16Array(d.buffer) : float && pred !== 2 ? new Float32Array(d.buffer) : new Uint32Array(d.buffer);
    if (pred === 2) for (let y = 0, m = bw * sp; y < rows; y++) for (let x = sp, o = y * m; x < m; x++) v[o + x] += v[o + x - sp];
    return float && B === 4 && pred === 2 ? new Float32Array(v.buffer) : v;
  }
  const idx = float ? B === 2 ? v => { v = half(v); return v > 0 ? v < 1 ? v * 65535 + .5 | 0 : 65535 : 0; } : v => v > 0 ? v < 1 ? v * 65535 + .5 | 0 : 65535 : 0 : B === 4 ? v => v >>> 16 : v => v, clip = v => v > 0 ? v < 1 ? v * 65535 + .5 : 65535 : 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const rows = tile ? bh : Math.min(bh, h - j * bh), k = j * nx + i, P = [await block(k, rows)]; if (planar && ph === 2) P.push(await block(k + n, rows), await block(k + 2 * n, rows));
    const mx = Math.min(bw, w - i * bw), my = Math.min(rows, h - j * bh), [p0, p1 = p0, p2 = p0] = P, a1 = planar ? 0 : 1, a2 = planar ? 0 : 2;
    for (let y = 0; y < my; y++) {
      let s = y * bw * sp, o = (o0 + i * bw * dx + (j * bh + y) * dy) * 3; const st = dx * 3;
      if (ph === 2) for (let x = 0; x < mx; x++, s += sp, o += st) { const r = lut[0][idx(p0[s])], g = lut[1][idx(p1[s + a1])], b = lut[2][idx(p2[s + a2])]; out[o] = clip(M[0][0] * r + M[0][1] * g + M[0][2] * b); out[o + 1] = clip(M[1][0] * r + M[1][1] * g + M[1][2] * b); out[o + 2] = clip(M[2][0] * r + M[2][1] * g + M[2][2] * b); }
      else if (pal) for (let x = 0; x < mx; x++, s += sp, o += st) { const c = p0[s], q = [0, 1, 2].map(z => lut[z][pal[c + z * 256] >> 8]); for (let z = 0; z < 3; z++) out[o + z] = clip(M[z][0] * q[0] + M[z][1] * q[1] + M[z][2] * q[2]); }
      else for (let x = 0; x < mx; x++, s += sp, o += st) { let v = idx(p0[s]); if (ph === 0) v = N - 1 - v; out[o] = out[o + 1] = out[o + 2] = clip(lut[0][v]); }
    }
  }
  return { data: out, w: W, h: H, ch: 3, gain: 1, tif: { bits, space: icc ? icc.name : '' } };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = async ({ data }) => {
  try { const r = await decodeTiff(await data.arrayBuffer()); self.postMessage(r, [r.data.buffer]); }
  catch (e) { if (!(e instanceof Bad)) console.warn('TIFF:', e); self.postMessage({ error: e instanceof Bad ? e.message : 'TIFF dosyası bozuk ya da eksik; açılamadı.' }); }
};
