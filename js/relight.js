// Yeniden ışıklandırma: derinlikten yüzey yönleri çıkarır ve hazır ışık kurulumlarını hesaplar. Işığın kendisi gl.js içindeki rl geçişindedir.
import { uid } from './model.js';
export const DEEP = .55;                                   // en yakın yüzeyin yüksekliği (uzun kenar = 1)
export const height = z => -.1 + z / 100 * 1.1;            // Yakınlık ayarı -> ışığın yüksekliği
export const MAXL = 4;
export const newLight = o => ({ id: uid(), x: .3, y: .25, z: 80, pow: 50, reach: 50, soft: 40, shade: 50, temp: 0, hue: 30, hs: 0, off: false, ...o });

function blur(a, w, h, r) {
  const pass = (s, n, m, st, up) => { const o = new Float32Array(s.length), k = 2 * r + 1; for (let j = 0; j < m; j++) { const at = i => s[j * up + Math.max(0, Math.min(n - 1, i)) * st]; let q = 0; for (let i = -r; i <= r; i++) q += at(i); for (let i = 0; i < n; i++) { o[j * up + i * st] = q / k; q += at(i + r + 1) - at(i - r); } } return o; };
  for (let i = 0; i < 2; i++) a = pass(pass(a, w, h, 1, w), h, w, w, 1); return a;
}
// d: göreli yakınlık (0 uzak, 1 yakın). Dönen x, y bileşenleri 0..1 arasına taşınmıştır (0,5 = eğim yok).
export function normals(d, w, h) {
  const n = w * h, L = Math.max(w, h), s = blur(d, w, h, 2), nx = new Float32Array(n), ny = new Float32Array(n), F = 1.1 * L;
  // Nesne sınırındaki uçurum yüzey eğimi değildir: iki yandaki farktan küçüğü alınır.
  const slope = (a, b) => a * b <= 0 ? 0 : Math.abs(a) < Math.abs(b) ? a : b;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, c = s[i], g = 3, x0 = Math.max(0, x - g), x1 = Math.min(w - 1, x + g), y0 = Math.max(0, y - g), y1 = Math.min(h - 1, y + g);
    const gx = slope((c - s[y * w + x0]) / Math.max(1, x - x0), (s[y * w + x1] - c) / Math.max(1, x1 - x)), gy = slope((c - s[y0 * w + x]) / Math.max(1, y - y0), (s[y1 * w + x] - c) / Math.max(1, y1 - y));
    const a = -gx * F, b = -gy * F, z = c + .1, q = Math.hypot(a, b, z); nx[i] = a / q; ny[i] = b / q;
  }
  const f = a => blur(a, w, h, 2).map(v => Math.max(0, Math.min(1, v * .5 + .5))); return { nx: f(nx), ny: f(ny) };
}
// Model nesne kenarını yumuşak bırakır; geçiş şeridindeki noktalar öne ya da arkaya katılır, yoksa ışık orada hale yapar.
export function crisp({ w, h, data }, r = 10) {
  const ext = (a, n, m, st, up, big) => { const o = new Uint8Array(a.length); for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { let v = a[j * up + i * st]; for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) { const q = a[j * up + k * st]; if (big ? q > v : q < v) v = q; } o[j * up + i * st] = v; } return o; };
  const hi = ext(ext(data, w, h, 1, w, true), h, w, w, 1, true), lo = ext(ext(data, w, h, 1, w), h, w, w, 1), o = new Uint8Array(data.length);
  for (let i = 0; i < o.length; i++) { const g = hi[i] - lo[i], k = Math.max(0, Math.min(1, (g - 14) / 14)), p = (data[i] - lo[i]) / (g || 1); o[i] = data[i] + ((p < .72 ? lo[i] : data[i]) - data[i]) * k; }
  return { w, h, data: o };
}
export function pack(nx, ny, d) { const o = new Uint8Array(d.data.length * 4); for (let i = 0; i < d.data.length; i++) { o[i * 4] = nx.data[i]; o[i * 4 + 1] = ny.data[i]; o[i * 4 + 2] = d.data[i]; o[i * 4 + 3] = 255; } return { w: d.w, h: d.h, data: o }; }

// Yakındaki kütlenin yeri ve büyüklüğü: ışık ona göre konur. on(i): nokta konuya ait mi.
export function focus({ w, h, data }) {
  const v = []; for (let i = 2; i < data.length; i += 4 * 37) v.push(data[i]); v.sort((a, b) => a - b); const cut = Math.max(20, v[Math.floor(v.length * .72)]); let n = 0, sx = 0, sy = 0, sd = 0, xx = 0, yy = 0;
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) { const d = data[(y * w + x) * 4 + 2]; if (d < cut) continue; const u = (x + .5) / w - .5, t = (y + .5) / h - .5, k = Math.exp(-(u * u + t * t) * 9); n += k; sx += x * k; sy += y * k; sd += d * k; xx += x * x * k; yy += y * y * k; }
  if (!n) return { x: .5, y: .5, d: .5, r: .2, cut: 0 }; const x = sx / n, y = sy / n, r = Math.sqrt(Math.max(0, xx / n - x * x) + Math.max(0, yy / n - y * y)) / Math.max(w, h); return { x: x / w, y: y / h, d: sd / n / 255, r, cut };
}
// Işığın konudaki etkisi hedefe ne kadar uzak: 1 yeterli, 2 iki katı gerekir. Karenin geri kalanı patlayacaksa sınırlar.
export function balance(lum, { w, h, data }, f, amb, want) {
  const a = [], b = [], base = 2 ** amb; for (let y = 1; y < h; y += 5) for (let x = 1; x < w; x += 5) { const i = y * w + x, v = lum[i] - base; b.push(v); if (data[i * 4 + 2] >= f.cut && Math.hypot((x / w - f.x), (y / h - f.y)) < .28) a.push(v); }
  const q = (l, p) => { l.sort((x, y) => x - y); return Math.max(1e-3, l[Math.floor(l.length * p)] || 0); }; return Math.min((want - base) / q(a.length > 50 ? a : b, .85), (want * 1.55 - base) / q(b, .97));
}
// Kurulumlar ekrandaki yöne göre yazılır: dx, dy konudan uzaklık (konu yarıçapı = 1); dz yüzeyden ne kadar önde (eksi: arkada); want konunun ulaşacağı parlaklık katı.
export const SETUPS = {
  side: ['Yan ışık', -1, 1.75, [{ dx: -1.4, dy: -1.6, dz: 24, pow: 55, reach: 45, soft: 25, shade: 65, temp: 10 }]],
  front: ['Yumuşak ön', -.4, 1.5, [{ dx: -.4, dy: -1.5, dz: 42, pow: 42, reach: 60, soft: 85, shade: 20 }]],
  rim: ['Kontur', -1, 1.6, [{ dx: 1.3, dy: -1.3, dz: -10, pow: 75, reach: 45, soft: 30, shade: 35, temp: -18 }, { dx: -1.1, dy: -.4, dz: 34, pow: 26, reach: 55, soft: 80, shade: 20 }]],
  gold: ['Altın saat', -.6, 1.7, [{ dx: 2, dy: -.9, dz: 14, pow: 62, reach: 80, soft: 35, shade: 50, temp: 62 }]],
  night: ['Gece lambası', -2.4, 1.3, [{ dx: .6, dy: -1.3, dz: 18, pow: 70, reach: 22, soft: 40, shade: 55, temp: 70 }]],
};
