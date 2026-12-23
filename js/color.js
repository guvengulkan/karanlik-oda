// Renk alanları: ana renklerden matris hesabı ve dosyalara gömülen ICC profilleri.
const D65 = [.3127, .329], D50 = [.34567, .3585], PCS = [.9642, 1, .8249];
export const SPACES = {
  srgb: { name: 'sRGB', icc: 'sRGB', p: [.64, .33, .3, .6, .15, .06], w: D65, gam: 0 },
  p3: { name: 'Display P3', icc: 'Display P3', p: [.68, .32, .265, .69, .15, .06], w: D65, gam: 0 },
  adobe: { name: 'Adobe RGB', icc: 'Adobe RGB (1998) compatible', p: [.64, .33, .21, .71, .15, .06], w: D65, gam: 563 / 256 },
  prophoto: { name: 'ProPhoto RGB', icc: 'ProPhoto RGB compatible', p: [.7347, .2653, .1596, .8404, .0366, .0001], w: D50, gam: 461 / 256 },
  rec2020: { name: 'Rec. 2020', p: [.708, .292, .17, .797, .131, .046], w: D65, gam: 0 }, // RAW çalışma alanı
};
export const mul = (a, b) => a.map(r => b[0].map((_, j) => r.reduce((s, v, k) => s + v * b[k][j], 0)));
export function inv(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C;
  return [[A, c * h - b * i, b * f - c * e], [B, a * i - c * g, c * d - a * f], [C, b * g - a * h, a * e - b * d]].map(r => r.map(v => v / D));
}
const xyz = (x, y) => [x / y, 1, (1 - x - y) / y], col = v => v.map(x => [x]), diag = v => v.map((x, i) => v.map((_, j) => i === j ? x : 0));
const BF = [[.8951, .2664, -.1614], [-.7502, 1.7135, .0367], [.0389, -.0685, 1.0296]];
// RGB -> XYZ (D50'ye Bradford uyarlamalı; ICC bunu ister)
export const toPCS = s => {
  const { p, w } = SPACES[s], W = xyz(...w), P = [xyz(p[0], p[1]), xyz(p[2], p[3]), xyz(p[4], p[5])], M = [0, 1, 2].map(r => P.map(c => c[r]));
  const k = mul(inv(M), col(W)).flat(), a = mul(BF, col(W)).flat(), b = mul(BF, col(PCS)).flat();
  return mul(mul(inv(BF), mul(diag(b.map((v, i) => v / a[i])), BF)), mul(M, diag(k)));
};
export const convert = (from, to) => mul(inv(toPCS(to)), toPCS(from));
export const gl3 = m => [0, 1, 2].flatMap(c => m.map(r => r[c])); // GLSL sütun sırası ister
export const luma = s => { const { p, w } = SPACES[s], P = [xyz(p[0], p[1]), xyz(p[2], p[3]), xyz(p[4], p[5])]; return mul(inv([0, 1, 2].map(r => P.map(c => c[r]))), col(xyz(...w))).flat(); };
const LMS = [[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]];
const memo = {};
export const working = s => memo[s] ||= (() => { const m = s === 'srgb' ? LMS : mul(LMS, convert(s, 'srgb')); return { LW: s === 'srgb' ? [.2126, .7152, .0722] : luma(s), labM: gl3(m), labI: gl3(inv(m)) }; })();

export function icc(space) {
  const s = SPACES[space], m = toPCS(space), tags = [], A = t => [...t].map(c => c.charCodeAt(0));
  const u32 = v => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255], u16 = v => [v >> 8 & 255, v & 255], fx = v => u32(Math.round(v * 65536));
  const XYZ = v => [...A('XYZ '), 0, 0, 0, 0, ...v.flatMap(fx)], name = [...A(s.icc), 0];
  const trc = [...A('curv'), 0, 0, 0, 0, ...(s.gam ? [...u32(1), ...u16(Math.round(s.gam * 256))] : [...u32(1024), ...Array.from({ length: 1024 }, (_, i) => { const x = i / 1023; return u16(Math.round(65535 * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4))); }).flat()])];
  tags.push(['desc', [...A('desc'), 0, 0, 0, 0, ...u32(name.length), ...name, ...Array(78).fill(0)]], ['cprt', [...A('text'), 0, 0, 0, 0, ...A('Public domain'), 0]], ['wtpt', XYZ(PCS)]);
  ['rXYZ', 'gXYZ', 'bXYZ'].forEach((t, i) => tags.push([t, XYZ(m.map(r => r[i]))])); tags.push(['rTRC', trc], ['gTRC', trc], ['bTRC', trc]);
  let off = 128 + 4 + tags.length * 12; const table = [], body = [], seen = new Map();
  for (const [t, d] of tags) { let o = seen.get(d); if (o === undefined) { o = off; seen.set(d, o); const pad = (4 - d.length % 4) % 4; body.push(...d, ...Array(pad).fill(0)); off += d.length + pad; } table.push(...A(t), ...u32(o), ...u32(d.length)); }
  const head = [...u32(off), 0, 0, 0, 0, 2, 0x10, 0, 0, ...A('mntrRGB XYZ '), ...[2026, 1, 1, 0, 0, 0].flatMap(u16), ...A('acsp'), ...Array(28).fill(0), ...PCS.flatMap(fx), ...Array(48).fill(0)];
  return new Uint8Array([...head, ...u32(tags.length), ...table, ...body]);
}
