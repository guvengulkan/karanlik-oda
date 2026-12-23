// .cube LUT okuma ve yazma (Resolve, Premiere, Lightroom eklentileri ve Photoshop ile aynı biçim).
export function parseCube(text) {
  let n = 0, one = 0, lo = [0, 0, 0], hi = [1, 1, 1], name = ''; const v = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l[0] === '#') continue; const p = l.split(/\s+/);
    if (/^TITLE/i.test(l)) name = l.slice(5).trim().replace(/^"|"$/g, ''); else if (/^LUT_3D_SIZE/i.test(l)) n = +p[1]; else if (/^LUT_1D_SIZE/i.test(l)) one = +p[1];
    else if (/^DOMAIN_MIN/i.test(l)) lo = p.slice(1, 4).map(Number); else if (/^DOMAIN_MAX/i.test(l)) hi = p.slice(1, 4).map(Number); else if (/^[-+.\d]/.test(l)) { for (let i = 0; i < 3; i++) v.push(+p[i]); }
  }
  if (lo.some(x => x !== 0) || hi.some(x => x !== 1)) throw new Error('Bu LUT 0–1 dışındaki değerler için hazırlanmış; açılamıyor.');
  if (v.some(x => !Number.isFinite(x))) throw new Error('LUT dosyası bozuk: okunamayan değerler var.');
  if (one && !n) { if (v.length < one * 3 || one < 2) throw new Error('LUT dosyası eksik.'); n = 33; const d = new Float32Array(n ** 3 * 3), at = (x, c) => { const t = x * (one - 1), i = Math.min(one - 2, Math.floor(t)); return v[i * 3 + c] + (v[i * 3 + 3 + c] - v[i * 3 + c]) * (t - i); }; for (let i = 0; i < n ** 3; i++) [i % n, Math.floor(i / n) % n, Math.floor(i / n / n)].forEach((q, c) => d[i * 3 + c] = at(q / (n - 1), c)); return { n, data: d, name }; }
  if (!(n >= 2 && n <= 129)) throw new Error('Bu dosya bir 3B LUT değil.'); if (v.length !== n ** 3 * 3) throw new Error('LUT dosyası eksik: satır sayısı boyutuyla uyuşmuyor.');
  return { n, data: Float32Array.from(v), name };
}
export function writeCube({ n, data }, name) { const o = [`TITLE "${name.replace(/"/g, '')}"`, `LUT_3D_SIZE ${n}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0']; for (let i = 0; i < data.length; i += 3) o.push(`${data[i].toFixed(6)} ${data[i + 1].toFixed(6)} ${data[i + 2].toFixed(6)}`); return o.join('\n') + '\n'; }
