// Ölçüm ekranları: geçit (RGB), dalga, vektörskop, histogram. Değerler dışa aktarılacak sRGB görüntüden ölçülür.
const S = {}; const fit = (c, w, h) => { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } };
export const SCOPES = [['parade', 'Geçit'], ['wave', 'Dalga'], ['vector', 'Vektör'], ['histo', 'Histogram']];
const LB = '500 10.5px Saira,Arial';
export function drawScope(c, kind, px, bins, o = {}) {
  const D = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; if (!w || !h) return; fit(c, Math.round(w * D), Math.round(h * D)); const g = c.getContext('2d'); g.setTransform(D, 0, 0, D, 0, 0); g.fillStyle = '#111'; g.fillRect(0, 0, w, h); if (!px) return;
  const L = 26, T = 9, B = 9, ph = h - T - B, pw = w - L - 6, line = (y, s) => { g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.strokeStyle = s; g.lineWidth = 1; g.stroke(); };
  if (kind === 'vector') return vector(g, px, w, h, o.gain ?? 1);
  if (kind === 'histo') {
    let mx = 1; for (const b of bins.slice(0, 3)) for (let i = 2; i < 254; i++) mx = Math.max(mx, b[i]); g.strokeStyle = '#2e2e2e'; for (let i = 0; i <= 4; i++) { const x = 8 + (w - 16) * i / 4; g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - 16); g.stroke(); }
    g.globalCompositeOperation = 'lighter'; bins.slice(0, 3).forEach((b, k) => { g.beginPath(); g.moveTo(8, h - 16); for (let i = 0; i < 256; i++) { const s = (b[Math.max(0, i - 1)] + b[i] * 2 + b[Math.min(255, i + 1)]) / 4; g.lineTo(8 + i / 255 * (w - 16), h - 16 - Math.min(1, s / mx) ** .6 * (h - 16 - T)); } g.lineTo(w - 8, h - 16); g.fillStyle = ['#7a2b2b', '#24642e', '#2b4080'][k]; g.fill(); g.strokeStyle = ['#e0605a', '#58c468', '#6a90ff'][k]; g.lineWidth = 1.2; g.stroke(); }); g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#8c8c8c'; g.font = LB; ['0', '25', '50', '75', '100'].forEach((t, i) => { g.textAlign = i ? i === 4 ? 'right' : 'center' : 'left'; g.fillText(t, 8 + (w - 16) * i / 4, h - 4); }); g.textAlign = 'left'; return;
  }
  // Dalga ve geçit: 256 düzeyde biriktir, komşu düzeylerle yumuşat, sonra ekrana ölçekle; böylece boş satır kalmaz.
  const n = kind === 'parade' ? 3 : 1, gap = 6, cw = (pw - gap * (n - 1)) / n, W = px.w, H = px.h, B2 = Math.min(W, Math.max(8, Math.round(cw * D))), luma = kind === 'wave' && o.luma, C = n === 3 || luma ? 1 : 3;
  for (let k = 0; k < n; k++) {
    const a = new Float32Array(B2 * 256 * C); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, X = x * B2 / W | 0; if (luma) a[Math.round(255 - (.2126 * px[i] + .7152 * px[i + 1] + .0722 * px[i + 2])) * B2 + X]++; else if (C === 1) a[(255 - px[i + k]) * B2 + X]++; else for (let q = 0; q < 3; q++) a[((255 - px[i + q]) * B2 + X) * 3 + q]++; }
    const s = new Float32Array(a.length), st = B2 * C, seen = []; for (let i = 0; i < a.length; i++) { s[i] = (a[i] * 2 + (a[i - st] || 0) + (a[i + st] || 0)) / 4; if (s[i] && i % 5 === 0) seen.push(s[i]); } seen.sort((x, y) => x - y);
    const top = seen[Math.floor(seen.length * .985)] || 1, im = new ImageData(B2, 256), col = luma ? [[214, 220, 214]] : [[255, 84, 76], [84, 214, 104], [88, 132, 255]], bright = o.gain ?? 1, mul = C === 3 ? .7 : 1;
    for (let i = 0; i < B2 * 256; i++) { let r = 0, G = 0, b = 0; for (let q = 0; q < C; q++) { const v = s[i * C + q]; if (!v) continue; const t = Math.min(1, (.1 + .9 * Math.sqrt(v / top)) * bright) * mul, c = col[n === 3 ? k : q]; r += c[0] * t; G += c[1] * t; b += c[2] * t; } const m = Math.max(r, G, b); if (!m) continue; const z = 255 / Math.max(255, m); im.data.set([r * z * 255 / Math.min(255, m), G * z * 255 / Math.min(255, m), b * z * 255 / Math.min(255, m), Math.min(255, m)], i * 4); }
    const v = S.c ||= document.createElement('canvas'); fit(v, B2, 256); v.getContext('2d').putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(v, L + k * (cw + gap), T, cw, ph);
  }
  g.fillStyle = '#8c8c8c'; g.font = LB; g.textAlign = 'right'; for (let i = 0; i <= 4; i++) { const y = T + ph * i / 4; line(y, i === 0 || i === 4 ? '#ffffff38' : '#ffffff1a'); g.fillText(100 - i * 25, L - 5, y + 3.5); } g.textAlign = 'left';
}
function vector(g, px, w, h, bright) {
  const R = Math.min(w, h) / 2 - 12, cx = w / 2, cy = h / 2, N = Math.round(R * 2), a = new Float32Array(N * N), n = px.length / 4;
  for (let i = 0; i < px.length; i += 4) { const r = px[i], G = px[i + 1], b = px[i + 2], y = .2126 * r + .7152 * G + .0722 * b, X = Math.round(N / 2 + (b - y) / 1.8556 / 127.5 * N / 2), Y = Math.round(N / 2 - (r - y) / 1.5748 / 127.5 * N / 2); if (X >= 0 && Y >= 0 && X < N && Y < N) a[Y * N + X]++; }
  const im = new ImageData(N, N); for (let Y = 0; Y < N; Y++) for (let X = 0; X < N; X++) { const i = Y * N + X, v = a[i]; if (!v) continue; const t = Math.min(1, (.25 + (1 - Math.exp(-v / n * N * 26))) * bright), u = (X / N - .5) * 2, q = (.5 - Y / N) * 2, y = .62, cr = q * 1.5748 * 1.3, cb = u * 1.8556 * 1.3; im.data.set([(y + cr) * 255, (y - .187 * cb - .468 * cr) * 255, (y + cb) * 255, t * 255], i * 4); }
  g.strokeStyle = '#333'; g.lineWidth = 1; for (const k of [1, .75, .5, .25]) { g.beginPath(); g.arc(cx, cy, R * k, 0, 7); g.stroke(); } g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
  const o = S.v ||= document.createElement('canvas'); fit(o, N, N); o.getContext('2d').putImageData(im, 0, 0); g.drawImage(o, cx - R, cy - R, R * 2, R * 2);
  g.font = LB; g.textAlign = 'center'; for (const [t, r, G, b] of [['K', 191, 0, 0], ['Sa', 191, 191, 0], ['Y', 0, 191, 0], ['Tu', 0, 191, 191], ['M', 0, 0, 191], ['Ma', 191, 0, 191]]) { const y = .2126 * r + .7152 * G + .0722 * b, X = cx + (b - y) / 1.8556 / 127.5 * R, Y = cy - (r - y) / 1.5748 / 127.5 * R; g.strokeStyle = '#9a9a9a'; g.strokeRect(X - 5, Y - 5, 10, 10); g.fillStyle = '#b5b5b5'; g.fillText(t, X + (X > cx ? 13 : -13), Y + 4); }
  const k = 123 * Math.PI / 180; g.strokeStyle = '#e8b48c'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(k) * R, cy - Math.sin(k) * R); g.stroke(); g.setLineDash([]); g.fillStyle = '#e8b48c'; g.fillText('Cilt', cx + Math.cos(k) * R - 14, cy - Math.sin(k) * R + 2); g.textAlign = 'left';
}
