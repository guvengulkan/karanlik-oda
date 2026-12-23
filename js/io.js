// İçe aktarma (RAW önizlemesi dahil), EXIF, tarayıcı deposu, dışa aktarma.
const ascii = (dv, o, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = dv.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); } return s.trim(); };

export function readTiff(dv, b) {
  const x = {}; try {
    const m = dv.getUint16(b), le = m === 0x4949; x.le = le; if (!le && m !== 0x4d4d) return x;
    const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
    const rat = o => { const p = b + u32(o); return u32(p) / (u32(p + 4) || 1); };
    const str = o => { const n = u32(o + 4); return ascii(dv, n > 4 ? b + u32(o + 8) : o + 8, Math.min(n, 80)); };
    const ifd = off => { const n = u16(b + off); for (let i = 0; i < n; i++) { const o = b + off + 2 + i * 12, t = u16(o), v = o + 8;
      if (t === 0x112) { x.orient = u16(v); x.orientAt = v; x.le = le; }
      else if (t === 0x10f) x.make = str(o); else if (t === 0x110) x.model = str(o);
      else if (t === 0x829a) x.t = rat(v); else if (t === 0x829d) x.f = rat(v); else if (t === 0x8827) x.iso = u16(v);
      else if (t === 0x920a) x.mm = rat(v); else if (t === 0xa434) x.lens = str(o); else if (t === 0x9003) x.date = str(o);
      else if (t === 0x13b) x.artist = str(o); else if (t === 0x8298) x.copy = str(o); else if (t === 0xa001) x.csAt = v;
      else if (t === 0x8769) ifd(u32(v)); } return b + off + 2 + n * 12; };
    x.nextAt = ifd(u32(b + 4));
  } catch { /* eksik EXIF: okunabilen kadarı kalır */ } return x;
}
// JPEG içindeki EXIF bölümü ve boyutu
export function jpegInfo(dv, at) {
  let p = at + 2; const r = {};
  while (p + 10 < dv.byteLength) {
    if (dv.getUint8(p) !== 0xff) return r;
    const m = dv.getUint8(p + 1); if (m === 0xff) { p++; continue; } if (m === 0xda || m === 0xd9) return r;
    const n = dv.getUint16(p + 2);
    if (m === 0xe1 && !r.exif && ascii(dv, p + 4, 4) === 'Exif') r.exif = [p, n + 2];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { r.h = dv.getUint16(p + 5); r.w = dv.getUint16(p + 7); r.ok = m <= 0xc2; }
    p += n + 2;
  } return r;
}
const tags = ({ make, model, t, f, iso, mm, lens, date, artist, copy }) => ({ make, model, t, f, iso, mm, lens, date, artist, copy });
const RAW = /\.(cr2|cr3|nef|nrw|arw|srf|sr2|dng|raf|orf|rw2|pef|srw|3fr|iiq)$/i;
export const isPhoto = f => /^image\//.test(f.type) || RAW.test(f.name) || /\.(jpe?g|png|webp|hei[cf]|avif|gif|bmp|tiff?)$/i.test(f.name);

export const nice = x => ({ camera: [x.make && !(x.model || '').startsWith(x.make.split(' ')[0]) ? x.make : '', x.model].filter(Boolean).join(' '), lens: x.lens || '',
  shot: [x.mm && Math.round(x.mm) + ' mm', x.f && 'f/' + +x.f.toFixed(1), x.t && (x.t >= .4 ? +x.t.toFixed(1) : '1/' + Math.round(1 / x.t)) + ' sn', x.iso && 'ISO ' + x.iso].filter(Boolean).join('  ') });

export async function openFile(file) {
  const buf = await file.arrayBuffer(), dv = new DataView(buf), u8 = new Uint8Array(buf);
  let blob = file, x = {}, rot = 0;
  if (RAW.test(file.name)) {
    x = readTiff(dv, 0); let best = null;
    for (let i = u8.indexOf(0xff); i >= 0 && i < u8.length - 4; i = u8.indexOf(0xff, i + 1)) if (u8[i + 1] === 0xd8 && u8[i + 2] === 0xff) {
      const j = jpegInfo(dv, i); if (j.ok && (!best || j.w * j.h > best.w * best.h)) best = { ...j, at: i };
    }
    blob = best && new Blob([buf.slice(best.at)], { type: 'image/jpeg' });
    const inner = best?.exif ? readTiff(dv, best.exif[0] + 10) : {};
    if (!inner.orient) rot = { 3: 2, 6: 1, 8: 3 }[x.orient] || 0;
    x = { ...inner, ...x }; return { raw: new Blob([buf]), blob, exif: nice(x), ex: tags(x), rot };
  } else if (buf.byteLength > 8 && [0x49492a00, 0x4d4d002a, 0x49492b00, 0x4d4d002b].includes(dv.getUint32(0))) {
    x = readTiff(dv, 0); return { raw: new Blob([buf], { type: 'image/tiff' }), tif: {}, blob: null, exif: nice(x), ex: tags(x), rot: 0 };
  } else if (u8[0] === 0xff && u8[1] === 0xd8) { const j = jpegInfo(dv, 0); if (j.exif) x = readTiff(dv, j.exif[0] + 10); blob = new Blob([buf], { type: 'image/jpeg' }); }
  else blob = new Blob([buf], { type: file.type });
  return { blob, exif: nice(x), rot };
}
export async function decode(blob, max) {
  let b; try { b = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch { throw new Error('Tarayıcı bu dosyayı açamadı. JPEG, PNG veya WebP olarak deneyin.'); }
  const k = Math.min(1, max / Math.max(b.width, b.height));
  if (k === 1) return b;
  const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height); b.close(); return c;
}
export function shrink(img, n) {
  const k = Math.min(1, n / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); return c;
}
// Özgün çekim bilgisini yeni JPEG'e taşır; yön 1 yapılır, eski küçük resim bağı kesilir.
export async function keepExif(out, orig, srgb = true) {
  const b = await orig.arrayBuffer(), dv = new DataView(b); if (b.byteLength < 4 || dv.getUint16(0) !== 0xffd8) return out;
  const j = jpegInfo(dv, 0); if (!j.exif) return out;
  const seg = b.slice(j.exif[0], j.exif[0] + j.exif[1]), sv = new DataView(seg), x = readTiff(sv, 10);
  if (x.orientAt) sv.setUint16(x.orientAt, 1, x.le); if (x.csAt) sv.setUint16(x.csAt, srgb ? 1 : 65535, x.le); if (x.nextAt && x.nextAt + 4 <= seg.byteLength) sv.setUint32(x.nextAt, 0);
  const o = await out.arrayBuffer(); return new Blob([o.slice(0, 2), seg, o.slice(2)], { type: 'image/jpeg' });
}
// RAW'dan üretilen JPEG'e çekim bilgisini yazar (kamera, objektif, pozlama, tarih, sahip, telif).
const T = {
  str: s => { const b = new TextEncoder().encode(s + '\0'); return [2, b.length, b]; }, sh: (...v) => [3, v.length, new Uint8Array(new Uint16Array(v).buffer)], lg: (...v) => [4, v.length, new Uint8Array(new Uint32Array(v).buffer)],
  rat: v => { const d = v < 1 ? 1e6 : 1000; return [5, 1, new Uint8Array(new Uint32Array([Math.round(v * d), d]).buffer)]; }, raw: b => [7, b.length, b],
};
// TIFF/EXIF dizini (küçük uçlu); etiketler artan sırada olmalı.
function ifd(list, at) {
  const n = list.length, head = 2 + n * 12 + 4; let tail = 0; for (const [, [, , d]] of list) if (d.length > 4) tail += d.length + (d.length & 1);
  const u = new Uint8Array(head + tail), v = new DataView(u.buffer); v.setUint16(0, n, true); let q = head;
  list.sort((a, b) => a[0] - b[0]).forEach(([t, [ty, c, d]], i) => { const o = 2 + i * 12; v.setUint16(o, t, true); v.setUint16(o + 2, ty, true); v.setUint32(o + 4, c, true); if (d.length > 4) { v.setUint32(o + 8, at + q, true); u.set(d, q); q += d.length + (d.length & 1); } else u.set(d, o + 8); }); return u;
}
const mainTags = x => [x.make && [0x10f, T.str(x.make)], x.model && [0x110, T.str(x.model)], x.artist && [0x13b, T.str(x.artist)], x.copy && [0x8298, T.str(x.copy)]].filter(Boolean);
const shotTags = (x, srgb) => [x.t && [0x829a, T.rat(x.t)], x.f && [0x829d, T.rat(x.f)], x.iso && [0x8827, T.sh(Math.min(65535, x.iso))], x.date && [0x9003, T.str(x.date)], x.mm && [0x920a, T.rat(x.mm)], [0xa001, T.sh(srgb ? 1 : 65535)], x.lens && [0xa434, T.str(x.lens)]].filter(Boolean);
export async function writeExif(out, x, srgb = true) {
  const a = p => [...mainTags(x), [0x112, T.sh(1)], [0x8769, T.lg(p)]], size = ifd(a(0), 8).length, A = ifd(a(8 + size), 8), B = ifd(shotTags(x, srgb), 8 + size), n = 16 + A.length + B.length, seg = new Uint8Array(2 + n);
  seg.set([0xff, 0xe1, n >> 8, n & 255, 69, 120, 105, 102, 0, 0, 0x49, 0x49, 42, 0, 8, 0, 0, 0]); seg.set(A, 18); seg.set(B, 18 + A.length);
  const o = await out.arrayBuffer(); return new Blob([o.slice(0, 2), seg, o.slice(2)], { type: 'image/jpeg' });
}
export async function exifOf(blob) { if (!blob) return {}; const dv = new DataView(await blob.slice(0, 262144).arrayBuffer()); if (dv.byteLength < 4 || dv.getUint16(0) !== 0xffd8) return {}; const j = jpegInfo(dv, 0); return j.exif ? tags(readTiff(dv, j.exif[0] + 10)) : {}; }

// 16 bit RGB TIFF, sıkıştırmasız: her programın açtığı biçim. strips: Uint16Array şeritleri.
export function tiff(strips, w, h, rows, profile, x, srgb) {
  const sizes = strips.map(s => s.byteLength), base = at => [[0x100, T.lg(w)], [0x101, T.lg(h)], [0x102, T.sh(16, 16, 16)], [0x103, T.sh(1)], [0x106, T.sh(2)], [0x111, T.lg(...sizes.map((_, i) => at + sizes.slice(0, i).reduce((a, b) => a + b, 0)))], [0x112, T.sh(1)], [0x115, T.sh(3)], [0x116, T.lg(rows)], [0x117, T.lg(...sizes)],
    [0x11a, T.rat(300)], [0x11b, T.rat(300)], [0x11c, T.sh(1)], [0x128, T.sh(2)], [0x131, T.str('Karanlık Oda')], [0x8773, T.raw(profile)], ...(x ? [...mainTags(x), ...(x.date ? [[0x132, T.str(x.date)]] : [])] : [])];
  const build = (at, ex) => ifd([...base(at), ...(x ? [[0x8769, T.lg(ex)]] : [])], 8), n = build(0, 0).length, E = x ? ifd(shotTags(x, srgb), 8 + n) : new Uint8Array(0), at = 8 + n + E.length;
  return new Blob([new Uint8Array([0x49, 0x49, 42, 0, 8, 0, 0, 0]), build(at, 8 + n), E, ...strips], { type: 'image/tiff' });
}
const cat = (...p) => { const o = new Uint8Array(p.reduce((a, b) => a + b.length, 0)); let q = 0; for (const x of p) { o.set(x, q); q += x.length; } return o; };
// ICC profilini JPEG (APP2) ya da PNG (iCCP) içine koyar; tarayıcının yazdığı renk etiketlerini çıkarır.
export async function embedIcc(blob, profile) {
  const b = new Uint8Array(await blob.arrayBuffer()), dv = new DataView(b.buffer), A = s => new TextEncoder().encode(s), out = [];
  if (b[0] === 0xff) {
    const n = profile.length + 16, seg = cat(new Uint8Array([0xff, 0xe2, n >> 8, n & 255]), A('ICC_PROFILE\0'), new Uint8Array([1, 1]), profile); let p = 2; out.push(b.subarray(0, 2));
    while (b[p + 1] >= 0xe0 && b[p + 1] <= 0xef) { const e = p + 2 + dv.getUint16(p + 2); if (b[p + 1] !== 0xe2) out.push(b.subarray(p, e)); p = e; }
    out.push(seg, b.subarray(p)); return new Blob(out, { type: 'image/jpeg' });
  }
  const z = new Uint8Array(await new Response(new Blob([profile]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()), d = cat(A('iCCPicc\0\0'), z), u = v => new Uint8Array([v >>> 24, v >>> 16, v >>> 8, v]);
  out.push(b.subarray(0, 33), u(d.length - 4), d, u(~crc(~0, d) >>> 0)); let p = 33;
  while (p < b.length) { const n = dv.getUint32(p) + 12, t = String.fromCharCode(...b.subarray(p + 4, p + 8)); if (!['iCCP', 'sRGB', 'gAMA', 'cHRM', 'cICP'].includes(t)) out.push(b.subarray(p, p + n)); p += n; }
  return new Blob(out, { type: 'image/png' });
}
export function turned(c, rot) {
  if (!rot) return c; const o = document.createElement('canvas'), s = rot % 2; o.width = s ? c.height : c.width; o.height = s ? c.width : c.height;
  const g = o.getContext('2d', { willReadFrequently: true }); g.translate(o.width / 2, o.height / 2); g.rotate(rot * Math.PI / 2); g.drawImage(c, -c.width / 2, -c.height / 2); return o;
}
export const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Dosya oluşturulamadı. Daha küçük bir boyut seçin.')), type, q));

let dl; try { dl = window.claude?.use ? window.claude.use('downloads') : null; } catch { dl = null; }
export async function save(filename, data) {
  const d = dl && await dl.catch(() => null);
  if (d) return d.save({ filename, data });
  if (dl) throw new Error('Bu görünümde dosya indirilemiyor. Editörü kendi web adresinden açın.');
  const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3e4);
}

// IndexedDB: fotoğraflar yalnız bu tarayıcıda durur.
const open = () => new Promise((ok, no) => { const r = indexedDB.open('karanlik-oda', 1); r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let con; const tx = async (mode, f) => { con ||= open(); const db = await con; return new Promise((ok, no) => { const t = db.transaction('photos', mode), r = f(t.objectStore('photos')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); };
export const db = { all: () => tx('readonly', s => s.getAll()), put: p => tx('readwrite', s => s.put(p)), del: id => tx('readwrite', s => s.delete(id)) };

// Sıkıştırmasız ZIP: toplu dışa aktarmada tek dosya iner.
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = (c, d) => { for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return c; };
// Dosyalar Blob olarak kalır ve parça parça okunur; büyük TIFF'ler belleği doldurmaz.
export async function zip(files) {
  if (files.reduce((a, f) => a + f.blob.size + 200, 0) > 4e9) throw new Error('Toplam boyut 4 GB sınırını aşıyor. Daha az fotoğraf seçin.');
  const parts = [], dir = []; let off = 0;
  for (const { name, blob } of files) {
    const n = new TextEncoder().encode(name), len = blob.size; let c = ~0;
    for (let i = 0; i < len; i += 1 << 23) c = crc(c, new Uint8Array(await blob.slice(i, i + (1 << 23)).arrayBuffer())); c = ~c >>> 0;
    const head = (sig, central) => { const h = new DataView(new ArrayBuffer(central ? 46 : 30)); h.setUint32(0, sig, true); let p = central ? 6 : 4;
      h.setUint16(p, 20, true); h.setUint16(p + 2, 0x800, true); h.setUint16(p + 8, 0x21, true); h.setUint32(p + 10, c, true); h.setUint32(p + 14, len, true); h.setUint32(p + 18, len, true); h.setUint16(p + 22, n.length, true);
      if (central) { h.setUint16(4, 20, true); h.setUint32(42, off, true); } return h; };
    dir.push(head(0x02014b50, true), n); parts.push(head(0x04034b50), n, blob); off += 30 + n.length + len;
  }
  const size = dir.reduce((a, x) => a + x.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...dir, e], { type: 'application/zip' });
}
