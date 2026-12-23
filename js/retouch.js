// Otomatik rötuş ölçümü. Cildin yerini model verir; leke, toz ve dokunulmayacak yüz hatları burada, piksellerden ölçülür.
// Girdi ve çıktı aynı küçük kopyanın koordinatlarındadır (0..1). Hiçbir şey kareyi yeniden biçimlendirmez: yalnız iyileştirme noktası ve cilt maskesi önerilir.
function box(a, w, h, r) {
  if (r < 1) return a; const t = new Float32Array(w * h), o = new Float32Array(w * h), k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) { const q = y * w; let s = 0; for (let x = -r; x <= r; x++) s += a[q + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[q + x] = s * k; s += a[q + Math.min(w - 1, x + r + 1)] - a[q + Math.max(0, x - r)]; } }
  const s = new Float32Array(w); for (let y = -r; y <= r; y++) { const q = Math.min(h - 1, Math.max(0, y)) * w; for (let x = 0; x < w; x++) s[x] += t[q + x]; }
  for (let y = 0; y < h; y++) { const q = y * w, p = Math.min(h - 1, y + r + 1) * w, m = Math.max(0, y - r) * w; for (let x = 0; x < w; x++) { o[q + x] = s[x] * k; s[x] += t[p + x] - t[m + x]; } } return o;
}
// Üç kutu geçişi Gauss'a yakındır.
const gauss = (a, w, h, sg) => { const r = Math.round((Math.sqrt(1 + 4 * sg * sg) - 1) / 2); return r < 1 ? a : box(box(box(a, w, h, r), w, h, r), w, h, r); };
const mul = (a, b) => { const o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] * b[i]; return o; };
// Ağırlıklı bulanıklık: yalnız cildin içindeki komşular sayılır.
const within = (a, p, gp, w, h, sg) => { const o = gauss(mul(a, p), w, h, sg); for (let i = 0; i < o.length; i++) o[i] /= Math.max(gp[i], 1e-3); return o; };
function grow(m, mw, mh, w, h) { const o = new Float32Array(w * h); for (let y = 0; y < h; y++) { const v = Math.max(0, Math.min(mh - 1, (y + .5) * mh / h - .5)), y0 = Math.floor(v), y1 = Math.min(mh - 1, y0 + 1), fy = v - y0; for (let x = 0; x < w; x++) { const u = Math.max(0, Math.min(mw - 1, (x + .5) * mw / w - .5)), x0 = Math.floor(u), x1 = Math.min(mw - 1, x0 + 1), fx = u - x0; o[y * w + x] = (m[y0 * mw + x0] * (1 - fx) + m[y0 * mw + x1] * fx) * (1 - fy) + (m[y1 * mw + x0] * (1 - fx) + m[y1 * mw + x1] * fx) * fy; } } return o; }
// Ortancaya göre sapma: birkaç leke ölçeği bozmaz.
function spread(a, ok, n) { const v = [], st = Math.max(1, Math.floor(n / 40000)); for (let i = 0; i < n; i += st) if (ok[i]) v.push(a[i]); if (v.length < 200) return 0; v.sort((x, y) => x - y); const m = v[v.length >> 1], d = v.map(x => Math.abs(x - m)).sort((x, y) => x - y); return 1.4826 * d[d.length >> 1]; }
// Eşiği geçen komşu pikselleri kümeler.
function blobs(hit, z, w, h, cap) {
  const seen = new Uint8Array(w * h), out = [], st = [];
  for (let s = 0; s < w * h; s++) {
    if (!hit[s] || seen[s]) continue; let a = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, sx = 0, sy = 0, sz = 0, top = 0; const px = []; st.push(s); seen[s] = 1;
    while (st.length) { const i = st.pop(), x = i % w, y = (i - x) / w, v = z[i]; a++; if (px.length < cap) px.push(i); sx += x * v; sy += y * v; sz += v; if (v > top) top = v; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && hit[j] && !seen[j]) { seen[j] = 1; st.push(j); } }
    out.push({ a, x: sx / sz, y: sy / sz, bw: x1 - x0 + 1, bh: y1 - y0 + 1, top, px, rb: Math.sqrt(a / Math.PI) });
  } return out;
}
const round = b => Math.max(b.bw, b.bh) / Math.min(b.bw, b.bh) <= 2.2 && b.a / (b.bw * b.bh) >= .45;
// Çevredeki halkanın ne kadarı uygun alanda (16 üzerinden; kare dışına düşen örnekler sayılmaz).
function ring(ok, w, h, x, y, r) { let n = 0, all = 0; for (let k = 0; k < 16; k++) { const u = Math.round(x + Math.cos(k * Math.PI / 8) * r), v = Math.round(y + Math.sin(k * Math.PI / 8) * r); if (u >= 0 && v >= 0 && u < w && v < h) { all++; if (ok[v * w + u]) n++; } } return all < 9 ? 0 : n * 16 / all; }
// Halkadaki en açık ve en koyu nokta arasındaki fark: düz ciltte küçüktür, ağız ve göz çevresinde büyür.
function swing(Y, w, h, x, y, r) { let a = 1, b = 0; for (let k = 0; k < 16; k++) { const u = Math.min(w - 1, Math.max(0, Math.round(x + Math.cos(k * Math.PI / 8) * r))), v = Math.min(h - 1, Math.max(0, Math.round(y + Math.sin(k * Math.PI / 8) * r))), q = Y[v * w + u]; if (q < a) a = q; if (q > b) b = q; } return b - a; }
// İyileştirmenin kaynağı: yakın, uygun alanda, başka bir lekeye değmeyen ve çevresi hedefe en çok benzeyen yer.
function source(Y, ok, w, h, c, R, all) {
  let best = null; const at = (x, y) => Y[Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))];
  for (const m of [2.3, 3, 3.8, 4.8]) for (let k = 0; k < 16; k++) {
    const sx = c.x + Math.cos(k * Math.PI / 8) * R * m, sy = c.y + Math.sin(k * Math.PI / 8) * R * m; if (sx < R || sy < R || sx > w - 1 - R || sy > h - 1 - R) continue;
    if (!ok[Math.round(sy) * w + Math.round(sx)] || ring(ok, w, h, sx, sy, R * 1.1) < 16) continue; if (all.some(o => o !== c && Math.hypot(o.x - sx, o.y - sy) < (o.R + R) * 1.05)) continue;
    let cost = m * .004; for (let t = 0; t < 12; t++) { const u = Math.cos(t * Math.PI / 6) * R, v = Math.sin(t * Math.PI / 6) * R, b = at(sx + u * 1.15, sy + v * 1.15); cost += Math.abs(at(c.x + u * 1.15, c.y + v * 1.15) - b) + Math.abs(at(sx + u * .5, sy + v * .5) - b) * .7; }
    if (!best || cost < best[0]) best = [cost, sx, sy];
  } return best;
}

// d: RGBA (sRGB, 8 bit). parts: kişi modelinin ham sınıfları ya da null. Dönen noktalar güven sırasına göredir; z büyüdükçe leke belirgindir.
export function analyse(d, w, h, parts, log) {
  const n = w * h, L = Math.max(w, h), Y = new Float32Array(n), A = new Float32Array(n), out = { skin: false, spots: [], kept: 0, sharp: 0, busy: false, soft: null, fw: 0, log };
  for (let i = 0; i < n; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; Y[i] = (.299 * r + .587 * g + .114 * b) / 255; A[i] = (r - g) / 255; }
  let person = null;
  if (parts) {
    const pn = parts.w * parts.h, sk = new Float32Array(pn), pe = new Float32Array(pn), fc = new Float32Array(pn); let face = 0, skin = 0;
    for (let i = 0; i < pn; i++) { const bg = parts.all[0][i]; sk[i] = bg > .6 ? 0 : Math.min(1, parts.all[2][i] + parts.all[3][i]); pe[i] = 1 - bg; fc[i] = bg > .6 ? 0 : parts.all[3][i]; if (parts.all[3][i] > .5) face++; if (sk[i] > .5) skin++; }
    person = grow(pe, parts.w, parts.h, w, h); const k = n / pn;
    if (skin * k > n * .002) { out.skin = true; const fw = out.fw = Math.max(40, face * k > n * .0015 ? Math.sqrt(face * k) : Math.sqrt(skin * k) * .6); skinPass(out, Y, A, grow(sk, parts.w, parts.h, w, h), face * k > n * .0015 ? grow(fc, parts.w, parts.h, w, h) : null, w, h, fw); }
  }
  dustPass(out, Y, person, w, h, L);
  out.spots.sort((a, b) => b.z - a.z); return out;
}

// Belirgin kırmızı bir leke, kendisi de "yüz hattı" sayılıp dışarıda kalmasın diye hatlar, böyle noktalar çevresinin rengiyle doldurulduktan sonra aranır.
function calmed(Y, A, P, F, w, h, fw) {
  if (!F) return [Y, A]; const n = w * h, sf = Math.max(.8, .004 * fw), sg = .03 * fw, gp = gauss(P, w, h, sg), a1 = gauss(A, w, h, sf), Ag = within(A, P, gp, w, h, sg), Yg = within(Y, P, gp, w, h, sg), z = new Float32Array(n), hit = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (F[i] > .6 && P[i] > .8) { z[i] = a1[i] - Ag[i]; if (z[i] > .028) hit[i] = 1; }
  const y = Y.slice(), a = A.slice();
  for (const b of blobs(hit, z, w, h, 4000)) { if (b.top < .045 || b.rb > .03 * fw || b.rb < 1 || !round(b)) continue; const r = Math.ceil(b.rb * 1.9 + 1), cx = Math.round(b.x), cy = Math.round(b.y); for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) { const X = cx + u, W = cy + v; if (u * u + v * v > r * r || X < 0 || W < 0 || X >= w || W >= h) continue; y[W * w + X] = Yg[W * w + X]; a[W * w + X] = Ag[W * w + X]; } }
  return [y, a];
}

// Leke yalnız yüzde aranır: gövdede tırnak, göbek, dövme gibi silinmemesi gereken çok şey var. Gövde cildi yalnız dengelenir.
function skinPass(out, Y0, A0, P, F, w, h, fw) {
  const n = w * h, [Y, A] = calmed(Y0, A0, P, F, w, h, fw), sb = .1 * fw, sm = .032 * fw, sf = Math.max(.8, .0035 * fw), ss = Math.max(3, .014 * fw);
  const gb = gauss(P, w, h, sb), gm = gauss(P, w, h, sm), gs = gauss(P, w, h, ss), edge = gauss(P, w, h, Math.max(2, .012 * fw));
  const Yb = within(Y, P, gb, w, h, sb), Ym = within(Y, P, gm, w, h, sm), Ab = within(A, P, gb, w, h, sb), Am = within(A, P, gm, w, h, sm);
  // Yüz hatları: göz, kaş, dudak, burun deliği, gözlük, sakal gölgesi. Leke ölçeğinden büyük, cilt zemininden belirgin farklı her şey.
  const sq = Math.max(2, .012 * fw), Yq = within(Y, P, gauss(P, w, h, sq), w, h, sq), feat = new Float32Array(n); for (let i = 0; i < n; i++) { const dy = Ym[i] - Yb[i], da = Am[i] - Ab[i], dq = Yq[i] - Yb[i]; feat[i] = P[i] < .5 || dy < -.05 || dy > .09 || da > .045 || da < -.05 || dq < -.085 || dq > .1 ? 1 : 0; }
  const near = gauss(feat, w, h, .028 * fw), ok = new Uint8Array(n), soft = new Uint8Array(n);
  for (let i = 0; i < n; i++) { ok[i] = F && F[i] > .6 && edge[i] > .9 && near[i] < .1 ? 1 : 0; soft[i] = Math.round(255 * Math.max(0, Math.min(1, (edge[i] - .55) / .4)) * Math.max(0, 1 - near[i] * 3.2)); }
  out.soft = soft;
  const g1 = gauss(Y0, w, h, sf), a1 = gauss(A0, w, h, sf), Ys = within(Y, P, gs, w, h, ss), As = within(A, P, gs, w, h, ss), dy = new Float32Array(n), da = new Float32Array(n);
  for (let i = 0; i < n; i++) { dy[i] = Ys[i] - g1[i]; da[i] = a1[i] - As[i]; }
  const sy = Math.max(.004, spread(dy, ok, n)), sa = Math.max(.003, spread(da, ok, n)), z = new Float32Array(n), hit = new Uint8Array(n);
  for (let i = 0; i < n; i++) { if (!ok[i]) continue; const v = dy[i] / sy * .5 + da[i] / sa * .7; z[i] = v; if (v > 3 && dy[i] + da[i] * 1.5 > .018) hit[i] = 1; }
  const list = []; out.log?.push(['skin', 'fw', fw | 0, 'sy', +sy.toFixed(4), 'sa', +sa.toFixed(4)]);
  // Çok belirgin, kırmızı ve yuvarlak iz, yanağın gölgesine rastlasa da lekedir.
  for (const b of blobs(hit, z, w, h, 4000)) {
    const strong = b.top > 14; if (b.rb < Math.max(.9, .0022 * fw) || b.rb > (strong ? .032 : .022) * fw || !round(b)) { out.log?.push(['s-shape', b.x | 0, b.y | 0, +b.rb.toFixed(1), b.bw, b.bh, +b.top.toFixed(1)]); continue; } const plain = ring(ok, w, h, b.x, b.y, b.rb * 2.2 + 2); if (plain < 8 || swing(g1, w, h, b.x, b.y, b.rb * 2.5 + 3) > (strong ? .15 : plain >= 12 ? .09 : .07)) { out.log?.push(['s-ring', b.x | 0, b.y | 0, +b.rb.toFixed(1), +b.top.toFixed(1), ring(ok, w, h, b.x, b.y, b.rb * 2.2 + 2), +swing(g1, w, h, b.x, b.y, b.rb * 2.5 + 3).toFixed(3)]); continue; }
    let dark = 0, red = 0; for (const i of b.px) { if (dy[i] > dark) dark = dy[i]; red += da[i]; } red /= b.px.length;
    // Kırmızı olmayan koyu iz ben ya da çil olabilir: dokunulmaz, yalnız sayılır.
    out.log?.push(['s-cand', b.x | 0, b.y | 0, +b.rb.toFixed(1), +b.top.toFixed(1), +dark.toFixed(3), +red.toFixed(3)]);
    if (red < sa * 1.5 || (dark > .11 && red < dark * .25)) { if (b.top > 5 && dark > .035) out.kept++; continue; }
    list.push({ x: b.x, y: b.y, R: Math.max(3, b.rb * 1.9 + 1.5), z: b.top, kind: 'skin' });
  }
  finish(out, list, Y, ok, w, h, 60);
}

function dustPass(out, Y, person, w, h, L) {
  const n = w * h, s1 = Math.max(1, .0012 * L), s2 = .014 * L, sv = .006 * L, m1 = gauss(Y, w, h, sv), m2 = gauss(mul(Y, Y), w, h, sv), flat = new Float32Array(n), calm = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const sd = Math.sqrt(Math.max(0, m2[i] - m1[i] * m1[i])); calm[i] = sd < .012 ? 1 : 0; flat[i] = sd < .01 && m1[i] > .18 && !(person && person[i] > .3) ? 1 : 0; }
  const wide = gauss(flat, w, h, .02 * L), zone = new Uint8Array(n); let area = 0; for (let i = 0; i < n; i++) if (wide[i] > .8 && !(person && person[i] > .3)) { zone[i] = 1; area++; }
  if (area < n * .04) { out.log?.push(['dust: düz alan yok', +(area / n).toFixed(3)]); return; } const g1 = gauss(Y, w, h, s1), g2 = gauss(Y, w, h, s2), dy = new Float32Array(n); for (let i = 0; i < n; i++) dy[i] = g2[i] - g1[i];
  const sy = Math.max(.0025, spread(dy, zone, n)), z = new Float32Array(n), hit = new Uint8Array(n), t = Math.max(6 * sy, .02); for (let i = 0; i < n; i++) if (dy[i] > t && m1[i] > .18 && !(person && person[i] > .3)) { hit[i] = 1; z[i] = dy[i] / sy; }
  const list = []; let odd = 0; out.log?.push(['dust', 'area', +(area / n).toFixed(3), 'sy', +sy.toFixed(4), 't', +t.toFixed(4)]);
  for (const b of blobs(hit, z, w, h, 2000)) { 
    if (b.rb > 4) out.log?.push(['d-any', b.x | 0, b.y | 0, +b.rb.toFixed(1), b.bw, b.bh, +b.top.toFixed(1), ring(calm, w, h, b.x, b.y, b.rb * 3 + sv * 2), ring(zone, w, h, b.x, b.y, b.rb * 6 + sv * 3)]);
    if (b.rb < Math.max(1.2, .0009 * L) || b.rb > .011 * L || Math.max(b.bw, b.bh) / Math.min(b.bw, b.bh) > 1.8 || b.a / (b.bw * b.bh) < .5) continue; if (ring(calm, w, h, b.x, b.y, b.rb * 3 + sv * 2) < 15 || ring(zone, w, h, b.x, b.y, b.rb * 6 + sv * 3) < 10) continue;
    // Leke çevresindeki her şeyden açıkça ayrışmalı; puslu ufuk ya da bulut kenarındaki dalgalanma toz sayılmaz.
    let around = 0; for (const q of [b.rb * 3 + sv, b.rb * 5 + sv * 2]) for (let k = 0; k < 16; k++) { const u = Math.min(w - 1, Math.max(0, Math.round(b.x + Math.cos(k * Math.PI / 8) * q))), v = Math.min(h - 1, Math.max(0, Math.round(b.y + Math.sin(k * Math.PI / 8) * q))); around = Math.max(around, Math.abs(dy[v * w + u])); }
    if (b.top * sy < around * 3) { out.log?.push(['d-wavy', b.x | 0, b.y | 0, +b.top.toFixed(1), +(around / sy).toFixed(1)]); continue; } out.log?.push(['d-blob', b.x | 0, b.y | 0, +b.rb.toFixed(1), b.bw, b.bh, +b.top.toFixed(1)]);
    let dark = 0, grad = 0; for (const i of b.px) { if (dy[i] > dark) dark = dy[i]; const x = i % w; if (x && x < w - 1 && i >= w && i < n - w) grad = Math.max(grad, Math.abs(g1[i + 1] - g1[i - 1]) / 2, Math.abs(g1[i + w] - g1[i - w]) / 2); }
    // Toz yumuşak kenarlı ve soluktur. Keskin ya da çok koyu iz kuş, tel, uzak bir nesne olabilir: dokunulmaz.
    if (dark > .2 || (b.rb >= 7 ? grad * b.rb / dark > 1.5 : dark > .09)) { out.sharp++; out.log?.push(['d-sharp', b.x | 0, b.y | 0, +dark.toFixed(3), +(grad * b.rb / dark).toFixed(2)]); continue; }
    list.push({ x: b.x, y: b.y, R: Math.max(3.5, b.rb * 2.1 + 2), z: b.top, kind: 'dust' }); odd++;
  }
  // Çok sayıda iz desen demektir (yağmur, yıldız, kuş sürüsü, doku): hiçbirine dokunulmaz.
  if (odd > 24) { out.busy = true; return; }
  finish(out, list, Y, calm, w, h, 16);
}

function finish(out, list, Y, ok, w, h, cap) {
  const L = Math.max(w, h); list.sort((a, b) => b.z - a.z); list = list.slice(0, cap);
  for (const c of list) { const s = source(Y, ok, w, h, c, c.R, list); if (s) out.spots.push({ x: c.x / w, y: c.y / h, r: c.R / L, sx: s[1] / w, sy: s[2] / h, z: c.z, kind: c.kind }); }
}
// Güç (0..100) arttıkça daha silik izler de alınır.
export const level = (kind, s) => kind === 'dust' ? 14 - s * .08 : 10 - s * .068;
