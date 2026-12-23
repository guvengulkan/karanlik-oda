// Renk eşleme: iki karenin kanal dağılımlarını karşılaştırıp Lift/Gamma/Gain değerlerini çözer. İstatistiktir, yapay zekâ değildir.
const Q = [.02, .08, .2, .35, .5, .65, .8, .92, .98];
export function dist(d) { // d: RGBA
  const ch = [[], [], []]; let sat = 0, n = 0; for (let i = 0; i < d.length; i += 8) { for (let k = 0; k < 3; k++) ch[k].push(d[i + k] / 255); const a = Math.max(d[i], d[i + 1], d[i + 2]), b = Math.min(d[i], d[i + 1], d[i + 2]); sat += (a - b) / 255; n++; }
  return { q: ch.map(c => { c.sort((a, b) => a - b); return Q.map(t => c[Math.floor(t * (c.length - 1))]); }), sat: sat / n };
}
export function solve(from, to) {
  const out = from.q.map((src, k) => { const ref = to.q[k], cost = ([l, g, n]) => src.reduce((s, x, i) => { const v = Math.min(1, Math.max(0, Math.max(0, x * (1 + n) + l * (1 - x)) ** (2 ** -g))); return s + (v - ref[i]) ** 2; }, 0) + .012 * (l * l * 4 + g * g + n * n);
    let p = [0, 0, 0], best = cost(p); for (let st = .2; st > .002; st *= .6) for (let r = 0; r < 14; r++) { let hit = false; for (let i = 0; i < 3; i++) for (const s of [-st, st]) { const t = [...p]; t[i] = Math.min([.3, 1, .8][i], Math.max([-.3, -1, -.7][i], t[i] + s)); const c = cost(t); if (c < best) { best = c; p = t; hit = true; } } if (!hit) break; } return p; });
  // Işık tam, renk farkı ölçülü taşınır: iki karenin içeriği farklıyken tam eşleme gri bölgeleri boyar.
  const LIM = [.035, .2, .14], pack = i => { const v = out.map(p => p[i]), y = (v[0] + v[1] + v[2]) / 3; return [i === 0 ? Math.min(y * .8, .015) : y * .8, ...v.map(x => Math.max(-LIM[i], Math.min(LIM[i], (x - y) * .5)))].map(x => +x.toFixed(3)); }; return { lift: pack(0), gamma: pack(1), gain: pack(2), off: [0, 0, 0, 0] };
}
