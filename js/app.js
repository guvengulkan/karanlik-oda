import { Engine } from './gl.js';
import { uid, clone, clamp, look, geom, fresh, freshRaw, pick, newMask, mapper, curveFn, PRESETS, withLook } from './model.js';
import { openFile, isPhoto, decode, shrink, turned, nice, keepExif, writeExif, exifOf, tiff, embedIcc, toBlob, save, zip, db } from './io.js';
import { SPACES, icc } from './color.js';
import { develop, reduce, baseEV } from './raw.js';
import { openTiff } from './tiff.js';
import { createDial } from './dial.js';
import { createObi, advise, where } from './obi.js';

const $ = s => document.querySelector(s), stage = $('#stage'), ov = $('#ov'), panel = $('#panel');
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const attr = (n, o) => { for (const k in o) n.setAttribute(k, o[k]); return n; };
const icon = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = {
  edit: 'M4 7h9m4 0h3M4 17h3m4 0h9M15 4.8v4.4M9 14.8v4.4', crop: 'M7 3v14h14M3 7h14v14', heal: 'M8.5 15.5l7-7M5.6 18.4a4 4 0 010-5.7l7.1-7.1a4 4 0 015.7 5.7l-7.1 7.1a4 4 0 01-5.7 0z',
  mask: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 4v16M12 8h6M12 12h8M12 16h6', looks: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z', hist: 'M4 12a8 8 0 108-8 8 8 0 00-6.5 3.4M5 3.5v4h4M12 8v4.5l3 2',
  fx: 'M12 4v16M9 7L4 17h5zM15 7l5 10h-5z', fy: 'M4 12h16M7 9L17 4v5zM7 15l10 5v-5z', half: 'M4 5h16v14H4zM12 5v14M12 9h8M12 13h8', eye: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', dots: 'M5 12h.01M12 12h.01M19 12h.01', list: 'M4 7h16M4 12h16M4 17h16M9 5v4M15 10v4M8 15v4',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
};
const TOOLS = [['edit', 'Düzenle', 'E'], ['crop', 'Kırp', 'R'], ['heal', 'Rötuş', 'Q'], ['mask', 'Maske', 'M'], ['looks', 'Görünüm', 'P'], ['hist', 'Geçmiş', 'H']];
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('ko.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('ko.' + k, JSON.stringify(v)); } catch { /* gizli pencere */ } } };

let eng, photos = [], cur = null, src = null, tiny = null, sel = new Set(), tool = 'edit', clip = null, refreshers = [];
let W = 0, H = 0, dpr = 1, dirty = false, busyDrag = false, idleT = 0, histDirty = true, lastHist = null;
const view = { fit: true, z: 1, px: 0, py: 0 };
let split = null, hold = false, showClip = false, zonePin = -1, zoneHover = -1, wbPick = false;
let maskId = null, spotId = null, maskShow = false, painting = false, pending = null, ratio = 0, cursor = null;
const brush = { r: 6, soft: 60, erase: false }, heal = { r: 2.5, clone: false };
const E = () => cur.edit, mask = () => cur && E().masks.find(m => m.id === maskId);

let toastT; function toast(msg, act, fn) { const t = $('#toast'); t.replaceChildren(msg); if (act) t.append(el('button', { textContent: act, onclick: () => { t.hidden = true; fn(); } })); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, act ? 7000 : 4500); }
const busy = m => { $('#busy').hidden = !m; $('#busy').textContent = m || ''; mood(); };

/* ---------- çizim ---------- */
const full = () => tool === 'crop';
let mapKey = '', mapVal; const map = () => { const e = E(), k = JSON.stringify([src.id, pick(e, geom()), full()]); return k === mapKey ? mapVal : (mapKey = k, mapVal = mapper(e, src.w, src.h, full())); };
/* Yerleşim: kadran açıkken fotoğraf bütün ekranı kaplar (sinema); panel açıkken ya da "Düz zemin" seçiliyken boş alana bütünüyle sığar. */
let pro = store.get('pro2', false), desk = store.get('desk', false), A = { x: 0, y: 0, w: 1, h: 1 }, docked = null;
const dialOn = () => !pro, phone = () => innerWidth <= 860 || innerHeight <= 480, flag = (k, v) => document.body.classList.toggle(k, v);
// Telefonda histogram, görünüm düğmeleri ve kopyalama tek bir açılır kartta toplanır.
function dock(ph) { if (ph === docked) return; docked = ph; flag('phone', ph); if (ph) $('#more').append($('#top'), $('#bar'), $('.wide')); else { $('aside').prepend($('#top')); $('header .gap').before($('#bar')); $('header .gap').after($('.wide')); flag('more', false); flag('strip', false); flag('bare', false); } }
function layout() {
  dock(phone()); const ph = docked, low = ph && innerHeight <= 480; flag('low', low); flag('dialing', dialOn()); $('#full').title = pro ? 'Kadrana dön (A)' : 'Tüm ayarlar (A)'; $('#full span').textContent = pro ? 'Kadrana dön' : 'Tüm ayarlar';
  W = stage.clientWidth; H = stage.clientHeight; if (!W) return; const box = s => $(s).getBoundingClientRect(), css = (k, v) => document.body.style.setProperty(k, v), bare = ph && document.body.classList.contains('bare');
  if (dialOn()) {
    const side = low ? 60 : ph ? 0 : 346, rail = ph && !low ? 48 : 0; let k = low ? .42 : ph ? clamp(W / 780, .46, .8) : clamp(Math.min(H / 1000, (W - side - 118) / 890), .56, 1); if (!ph && ['crop', 'heal', 'mask'].includes(tool)) k = Math.min(k, .62);
    const h = Math.round(212 * k + 44), full = ph ? W - side : W, w = Math.round(Math.min(1000 * k, full)), mid = ph ? full / 2 : Math.min(W / 2, W - side - 445 * k), R = 500 * k, dx = Math.min(R, Math.max(0, full / 2 - 56));
    Object.assign($('#dial').style, { left: mid + 'px', width: w + 'px', height: h + 'px', clipPath: `circle(${R}px at 50% ${R}px)` }); $('#dial').style.setProperty('--k', k); $('#dial').style.setProperty('--in', ph ? 0 : k < .65 ? '12%' : '5%'); dial.size(w, h, k);
    css('--corner', rail + Math.max(4, h - (R - Math.sqrt(R * R - dx * dx)) + 3) + 'px'); css('--deck', rail + h + 'px');
  }
  if (bare) { A = { x: 0, y: 0, w: W, h: H }; return; }
  if (ph) { const y = low ? 4 : box('header').bottom + 6, b = low ? H - 4 : dialOn() ? box('#dial').top - 6 : box('aside').top - 6; A = { x: 0, y, w: low && !dialOn() ? box('aside').left - 6 : low ? W - 60 : W, h: Math.max(60, b - y) }; return; }
  const y = Math.max(box('header').bottom, box('#bar').bottom) + 12, x = $('#film').hidden ? 28 : box('#film').right + 18, d = dialOn() ? box('#dial').top - 10 : H - 24;
  A = { x, y, w: Math.max(60, box('aside').left - 20 - x), h: Math.max(60, d - y) };
}
const cover = m => { if (!dialOn() || desk || !['edit', 'looks', 'hist'].includes(tool)) return 0; const z = Math.max(W / m.w, H / m.h); return W * H / (m.w * m.h * z * z) > .6 ? z : 0; };
const fitZ = m => cover(m) || Math.min(A.w / m.w, A.h / m.h, 6);
function rect() { const m = map(), f = view.fit || full(), z = f ? fitZ(m) : view.z, w = m.w * z, h = m.h * z; return f && !cover(m) ? { x: A.x + (A.w - w) / 2, y: A.y + (A.h - h) / 2, w, h, z } : { x: (W - w) / 2 + (f ? 0 : view.px), y: (H - h) / 2 + (f ? 0 : view.py), w, h, z }; }
const toImg = (x, y) => { const r = rect(); return [(x - r.x) / r.w, (y - r.y) / r.h]; };
const toSrc = (x, y) => map().fwd(...toImg(x, y));
const toScr = (u, v) => { const r = rect(), [a, b] = map().inv(u, v); return [r.x + a * r.w, r.y + b * r.h]; };
const beforeOf = e => ({ ...fresh(), ...pick(e, geom()) });

function touch() { dirty = true; histDirty = true; schedule(); }
let raf = 0; const schedule = () => { raf ||= requestAnimationFrame(draw); };
const drag = () => { busyDrag = true; clearTimeout(idleT); idleT = setTimeout(() => { busyDrag = false; touch(); }, 180); hush(); };
let out, bef;
function draw() {
  raf = 0; if (!eng || eng.gl.isContextLost()) return;
  const bg = +$('#bg').value / 255;
  if (!cur || !src) { eng.gl.bindFramebuffer(eng.gl.FRAMEBUFFER, null); eng.gl.clearColor(bg, bg, bg, 1); eng.gl.clear(eng.gl.COLOR_BUFFER_BIT); drawOverlay(); return; }
  const m = map(), r = rect(), needBef = split !== null || hold;
  if (dirty) {
    let k = Math.min(1, r.z * dpr), long = Math.max(m.w, m.h) * k; const lim = busyDrag ? 1800 : eng.max, set = long > 2300 && !busyDrag ? 'hi' : 'view';
    if (long > lim) k *= lim / long;
    const sz = { w: Math.max(1, Math.round(m.w * k)), h: Math.max(1, Math.round(m.h * k)), full: full() };
    const i = E().masks.findIndex(x => x.id === maskId);
    out = eng.render(src, E(), { ...sz, set, show: tool === 'mask' && (maskShow || painting) ? i : -1 });
    if (set === 'view') eng.freeSet('hi');
    bef = needBef ? eng.render(src, beforeOf(E()), { ...sz, set: 'before' }) : null; if (!needBef) eng.freeSet('before');
    dirty = false;
    if (histDirty) { lastHist = bins(eng.histogram(out)); drawHist(); histDirty = false; meter(); }
  }
  if (needBef && !bef) { dirty = true; return draw(); }
  eng.present(out, bef, { rect: [r.x * dpr, r.y * dpr, r.w * dpr, r.h * dpr], bg: [bg, bg, bg], split: hold ? 2 : full() ? -1 : split ?? -1, zone: [zoneHover >= 0 ? zoneHover : zonePin, +showClip] });
  const s = $('#split'); s.hidden = split === null || full(); if (split !== null) { s.style.left = split * 100 + '%'; s.setAttribute('aria-valuenow', Math.round(split * 100)); }
  $('#zfit').textContent = view.fit ? 'Sığdır' : '%' + Math.round(r.z * dpr * 100);
  drawOverlay();
}

/* ---------- histogram ve bölgeler ---------- */
function bins(d) { const b = [0, 1, 2, 3].map(() => new Float32Array(256)); for (let i = 0; i < d.length; i += 4) { b[0][d[i]]++; b[1][d[i + 1]]++; b[2][d[i + 2]]++; b[3][Math.round(.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2])]++; } return b; }
const REG = [['bl', 'Siyahlar', 0, 1], ['sh', 'Gölgeler', .12, 1], ['exp', 'Pozlama', .32, .03], ['hi', 'Parlak alanlar', .68, 1], ['wh', 'Beyazlar', .88, 1]];
let hReg = null;
function area(g, b, w, h, col) {
  let mx = 1; for (let i = 2; i < 254; i++) for (const c of lastHist.slice(0, 3)) mx = Math.max(mx, c[i]);
  g.beginPath(); g.moveTo(0, h); for (let i = 0; i < 256; i++) { const s = (b[Math.max(0, i - 1)] + b[i] * 2 + b[Math.min(255, i + 1)]) / 4; g.lineTo(i / 255 * w, h - Math.pow(Math.min(1, s / mx), .6) * h * .96); } g.lineTo(w, h); g.fillStyle = col; g.fill();
}
function ctx(c) { const w = c.clientWidth, h = c.clientHeight, D = devicePixelRatio || 1; if (c.width !== Math.round(w * D) || c.height !== Math.round(h * D)) { c.width = Math.round(w * D); c.height = Math.round(h * D); } const g = c.getContext('2d'); g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h]; }
function drawHist() {
  const [g, w, h] = ctx($('#hist')); if (!lastHist) return;
  if (hReg) { const i = REG.indexOf(hReg); g.fillStyle = '#125d54'; g.fillRect(hReg[2] * w, 0, ((REG[i + 1]?.[2] ?? 1) - hReg[2]) * w, h); }
  g.globalCompositeOperation = 'lighter';
  if (cur?.edit.bw && !cur.edit.grade.s[1]) area(g, lastHist[3], w, h, '#bbb'); else ['#a8305c', '#1f9a55', '#2b4fa8'].forEach((c, i) => area(g, lastHist[i], w, h, c));
  g.globalCompositeOperation = 'source-over';
  if (hReg) { g.fillStyle = '#fff'; g.font = '600 14px Saira,Arial'; g.fillText(hReg[1] + '  ' + +E()[hReg[0]].toFixed(2), 8, 18); }
  if (curveEl?.isConnected) drawCurve();
}
{
  const c = $('#hist'); let st = null;
  c.onpointermove = e => { if (!cur) return; const x = e.offsetX / c.clientWidth;
    if (st) { const [k, , , s] = hReg; const lim = k === 'exp' ? 5 : 100; E()[k] = clamp(+(st.v + (e.clientX - st.x) * s).toFixed(2), -lim, lim); drag(); touch(); refresh(); return; }
    const n = REG.findLast(r => x >= r[2]) || REG[0]; if (n !== hReg) { hReg = n; drawHist(); } };
  c.onpointerdown = e => { if (!cur) return; c.onpointermove(e); c.setPointerCapture(e.pointerId); st = { x: e.clientX, v: E()[hReg[0]] }; };
  c.onpointerup = c.onpointercancel = () => { if (st) { st = null; commit(hReg[1]); } };
  c.onpointerleave = () => { if (!st) { hReg = null; drawHist(); } };
  c.ondblclick = () => { if (hReg) { E()[hReg[0]] = 0; touch(); refresh(); commit(hReg[1]); } };
}
'0 I II III IV V VI VII VIII IX X'.split(' ').forEach((n, i) => {
  const v = Math.round((i + .5) / 11 * 255), b = attr(el('button', { textContent: n, title: 'Bölge ' + n + ': fotoğraftaki yerini göster' }), { 'aria-pressed': false });
  b.style.cssText = `background:rgb(${v},${v},${v});color:${i > 5 ? '#111' : '#fff'}`;
  b.onpointerenter = e => { if (e.pointerType === 'mouse') { zoneHover = i; schedule(); } }; b.onpointerleave = () => { zoneHover = -1; schedule(); };
  b.onclick = () => { zonePin = zonePin === i ? -1 : i; [...$('#zones').children].forEach((x, j) => x.setAttribute('aria-pressed', j === zonePin)); schedule(); };
  $('#zones').append(b);
});

/* ---------- geçmiş ve kayıt ---------- */
function commit(label) {
  const s = JSON.stringify(E()); if (cur.hist[cur.hi]?.s === s) return;
  cur.hist = cur.hist.slice(Math.max(0, cur.hi - 120), cur.hi + 1); cur.hist.push({ label, s }); cur.hi = cur.hist.length - 1; after();
}
function after() { const p = cur; marks(); if (tool === 'hist') build(); clearTimeout(p.saveT); p.saveT = setTimeout(() => { thumb(p); persist(p); }, 500); look2(); }
function go(i) { hush(); if (!cur || i < 0 || i >= cur.hist.length) return; cur.hi = i; cur.edit = JSON.parse(cur.hist[i].s); if (!mask()) maskId = null; spotId = null; touch(); tool === 'edit' ? refresh() : build(); after(); }
let warned = false;
const persist = p => db.put({ id: p.id, name: p.name, blob: p.blob, edit: p.edit, rating: p.rating, exif: p.exif, order: p.order, sample: p.sample, raw: p.raw, tif: p.tif, prot: p.prot, ex: p.ex, lin: p.lin, base: p.base, gain: p.gain, mute: p.mute }).catch(() => { if (!warned) { warned = true; toast('Bu tarayıcı fotoğrafları saklayamıyor. Sekmeyi kapatmadan dışa aktar.'); } });
function marks() { const has = !!cur; $('#undo').disabled = !has || cur.hi < 1; $('#redo').disabled = !has || cur.hi >= cur.hist.length - 1; $('#paste').disabled = !clip || !has; for (const i of ['copy', 'reset', 'export', 'cmp', 'clip', 'zin', 'zout', 'zfit']) $('#' + i).disabled = !has; }

/* ---------- fotoğraflar ---------- */
function small(p, edit, n, s) { const m = mapper(edit, s.w, s.h), k = Math.min(1, n / Math.max(m.w, m.h)); return eng.toCanvas(eng.render(s, edit, { w: Math.max(1, Math.round(m.w * k)), h: Math.max(1, Math.round(m.h * k)), set: 'thumb' })).toDataURL('image/jpeg', .85); }
function shot(p) { $('#shots img').src = p.thumb || ''; $('#shots b').textContent = photos.length; }
function thumb(p) { if (eng.gl.isContextLost() || !p.small) return; const s = little(p); p.thumb = small(p, p.edit, 210, s); eng.freeSource(s); if (p.img) p.img.src = p.thumb; if (p === cur) shot(p); }
const little = p => p.lin ? eng.sourceLinear(p.lin, p.gain * 2 ** p.base, !p.tif) : eng.source(p.small, p.small.width, p.small.height);
const zero = p => p.raw && !p.tif ? freshRaw() : fresh();
const linSmall = p => { const s = little(p), c = eng.toCanvas(eng.render(s, fresh(), { w: s.w, h: s.h, set: 'thumb' })); eng.freeSource(s); return shrink(c, 512); };
// Çözülmüş RAW büyük yer tutar (24 MP için yaklaşık 144 MB); yalnız son iki kare bellekte kalır.
const rawMem = new Map();
function rawOf(p) {
  let r = rawMem.get(p.id); rawMem.delete(p.id);
  r ||= (p.tif ? openTiff(p.raw).then(d => ({ ...reduce(d, eng.max), gain: 1, tif: d.tif })) : develop(p.raw)).then(d => {
    if (!p.lin) {
      p.lin = reduce(d, 512); p.lin.data = p.lin.data.slice(); p.lin.cs = 'rec2020'; p.gain = d.gain; p.base = d.tif ? 0 : baseEV(p.lin, d.gain, p.small); if (d.tif) p.tif = d.tif; p.small = linSmall(p); const m = d.meta || {};
      const lens = m.lens?.Lens || m.lens?.makernotes?.Lens; if (lens && p.ex && !p.ex.lens) { p.ex.lens = lens; if (p.exif) p.exif.lens = lens; }
      if (p.ex && !p.ex.artist && m.artist?.trim()) p.ex.artist = m.artist.trim();
      if (!p.exif?.camera) { p.ex = { make: m.camera_make, model: m.camera_model, t: m.shutter, f: m.aperture, iso: m.iso_speed, mm: m.focal_len, lens, ...Object.fromEntries(Object.entries(p.ex || {}).filter(([, v]) => v)) }; p.exif = nice(p.ex); }
      thumb(p); persist(p);
    } return d;
  });
  rawMem.set(p.id, r); r.catch(() => rawMem.delete(p.id)); while (rawMem.size > 2) rawMem.delete(rawMem.keys().next().value); return r;
}
async function load(p) {
  if (p.raw) try { const d = await rawOf(p); return eng.sourceLinear(d, p.gain * 2 ** p.base, !p.tif); }
  catch (e) { console.warn('RAW:', e); if (p.tif) throw e; if (!p.blob) throw new Error('Bu RAW dosyası çözülemedi ve içinde kullanılabilir önizleme yok.');
    if (p.lin) throw new Error('RAW yeniden açılamadı: ' + e.message);
    p.raw = null; p.edit = { ...p.edit, rot: p.prot, sharp: 0, nrc: 0 }; p.hist = [{ label: 'Önizleme açıldı', s: JSON.stringify(p.edit) }]; p.hi = 0; p.small = null; persist(p); toast('Bu kameranın RAW biçimi çözülemedi; dosyadaki JPEG önizlemesi açıldı.'); }
  const img = await decode(p.blob, eng.max), s = eng.source(img, img.width, img.height); p.small ||= shrink(img, 512); img.close?.(); return s;
}
function make(o) { const e = { ...(o.raw && !o.tif ? freshRaw() : fresh()), ...o.edit }; const p = { rating: 0, exif: {}, order: Date.now() + Math.random(), ...o, edit: e, id: o.id || uid(), hi: 0 }; p.hist = [{ label: o.id ? 'Kayıtlı hâl' : 'İçe aktarıldı', s: JSON.stringify(e) }]; return p; }
async function select(id) {
  const p = photos.find(x => x.id === id); if (!p) return;
  hush(); cur = p; maskId = spotId = null; pending = null; wbPick = false; Object.assign(view, { fit: true, px: 0, py: 0 }); $('#empty').hidden = true;
  film(); marks(); info(); store.set('cur', id); busy(p.raw && !rawMem.has(p.id) ? p.tif ? 'TIFF açılıyor…' : 'RAW işleniyor…' : 'Açılıyor…');
  try {
    const s = await load(p); if (cur !== p) { eng.freeSource(s); return; }
    eng.freeSource(src); eng.freeSource(tiny); src = s;
    tiny = little(p); busy(); info(); marks(); build(); touch(); look2();
  } catch (e) { busy(); toast(e.message); }
}
async function add(files) {
  files = [...files]; const good = files.filter(isPhoto); if (!good.length) { if (files.length) toast('Seçilen dosyalarda fotoğraf yok.'); return; }
  let first; const bad = [];
  for (const [i, f] of good.entries()) {
    busy(`Ekleniyor: ${i + 1} / ${good.length}`);
    try {
      const o = await openFile(f), p = make({ name: f.name, blob: o.blob, exif: o.exif, raw: o.raw, tif: o.tif, prot: o.rot, ex: o.ex });
      if (o.blob) { const b = await decode(o.blob, 8192); p.small = turned(shrink(b, 512), o.raw ? o.rot : 0); b.close?.(); } else await rawOf(p);
      thumb(p); photos.push(p); persist(p); first ||= p; film();
    } catch (e) { bad.push(f.name + ': ' + e.message); }
  }
  busy(); if (first) { split = null; press('#cmp', false); press('#half', false); sel = new Set([first.id]); await select(first.id); }
  if (bad.length) toast(bad.length > 1 ? `${bad.length} dosya açılamadı. İlki: ${bad[0]}` : bad[0]);
}
function remove(ids) {
  const gone = photos.filter(p => ids.has(p.id)), i = photos.indexOf(gone[0]); if (!gone.length) return;
  photos = photos.filter(p => !ids.has(p.id)); gone.forEach(p => { clearTimeout(p.saveT); db.del(p.id).catch(() => {}); }); sel.clear();
  const back = () => { photos.push(...gone); photos.sort((a, b) => a.order - b.order); gone.forEach(persist); sel = new Set([gone[0].id]); select(gone[0].id); };
  const n = photos[Math.min(i, photos.length - 1)]; if (n) { sel.add(n.id); select(n.id); } else none();
  toast(gone.length > 1 ? gone.length + ' fotoğraf kaldırıldı.' : 'Fotoğraf kaldırıldı.', 'Geri al', back);
}
function none() { hush(); cur = null; eng.freeSource(src); src = null; lastHist = null; drawHist(); $('#empty').hidden = false; film(); marks(); info(); build(); schedule(); }
function rate(p, n) { p.rating = p.rating === n ? 0 : n; persist(p); film(); }
function stars() { $('#rate').replaceChildren(...!cur ? [] : [1, 2, 3, 4, 5].map(k => attr(el('button', { textContent: '★', className: k <= cur.rating ? 'on' : '', title: `${k} yıldız (${k})`, onclick: () => rate(cur, k) }), { 'aria-label': k + ' yıldız', 'aria-pressed': k <= cur.rating }))); }
function film() {
  const f = $('#film'), left = f.scrollLeft, top = f.scrollTop, was = f.hidden; stars(); $('#shots').hidden = !cur; if (cur) shot(cur); f.replaceChildren(...photos.map((p, i) => {
    p.img = el('img', { src: p.thumb || '', alt: '', draggable: false });
    const b = attr(el('button', { title: p.name, onclick: e => {
      if (e.shiftKey && cur) { const a = photos.indexOf(cur); photos.slice(Math.min(a, i), Math.max(a, i) + 1).forEach(x => sel.add(x.id)); film(); info(); return; }
      if (e.ctrlKey || e.metaKey) { sel.has(p.id) && p !== cur ? sel.delete(p.id) : sel.add(p.id); film(); info(); return; }
      sel = new Set([p.id]); flag('strip', false); if (p !== cur) select(p.id); else film(); } }, p.img), { 'aria-label': p.name, 'aria-current': p === cur });
    return el('div', { className: 'fr' + (sel.has(p.id) && sel.size > 1 ? ' sel' : '') }, b, attr(el('span', { className: 'n', textContent: '★'.repeat(p.rating) }), { 'aria-label': p.rating ? p.rating + ' yıldız' : '' }));
  })); f.scrollLeft = left; f.scrollTop = top; f.hidden = !photos.length; f.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); if (was !== f.hidden) { layout(); touch(); }
}
function info() { $('#info').textContent = !cur ? '' : sel.size > 1 ? sel.size + ' fotoğraf seçili. Yapıştırma ve dışa aktarma hepsine uygulanır.' : [cur.sample ? cur.name + ' (yapay örnek kare)' : cur.name, cur.exif?.camera, cur.exif?.lens, cur.exif?.shot, cur.tif ? `TIFF, ${cur.tif.bits || 16} bit${cur.tif.space ? ', ' + cur.tif.space : ', profil yok (sRGB sayıldı)'}` : cur.raw && src?.hdr ? 'RAW, 16 bit' : ''].filter(Boolean).join(', '); }

/* ---------- panel parçaları ---------- */
let nid = 0;
function slider(p, label, min, max, get, set, o = {}) {
  const id = 's' + ++nid, def = o.def ?? 0, step = o.step ?? 1, r = el('input', { type: 'range', id, min, max, step }), n = attr(el('input', { type: 'number', min, max, step }), { 'aria-label': label + ' değeri' });
  if (o.track) r.style.setProperty('--tr', o.track);
  const l = el('label', { textContent: label, title: 'Çift tıkla: sıfırla', htmlFor: id }), row = el('div', { className: 's' }, l, r, n);
  const show = () => { const v = get(); if (v == null) return; r.value = v; if (document.activeElement !== n) n.value = +(+v).toFixed(2); const a = (def - min) / (max - min) * 100, b = (v - min) / (max - min) * 100; r.style.setProperty('--a', Math.min(a, b) + '%'); r.style.setProperty('--b', Math.max(a, b) + '%'); row.classList.toggle('ch', Math.abs(v - def) > 1e-6); };
  const put = v => { set(v); show(); if (!o.local) { drag(); touch(); } else drawOverlay(); }, end = () => { if (!o.local) commit(label); };
  r.oninput = () => put(+r.value); r.onchange = end; n.onchange = () => { put(clamp(+n.value || 0, min, max)); n.value = get(); end(); }; l.ondblclick = r.ondblclick = () => { put(def); end(); };
  refreshers.push(show); show(); p.append(row); return row;
}
const openS = store.get('open', { 'Işık': 1, 'Renk': 1 });
let sec = 'Işık';
function section(name, fill) { if (docked && name !== sec) return; const b = el('div', { className: 'body' }), d = el('details', { open: docked || !!openS[name] }, el('summary', { textContent: name }), b); d.ontoggle = () => { if (docked) return; openS[name] = d.open ? 1 : 0; store.set('open', openS); if (d.open) drawHist(); }; panel.append(d); fill(b); }
const btns = (p, ...list) => { const d = el('div', { className: 'btns' }); for (const [t, f, on] of list) { const b = el('button', { textContent: t, onclick: f }); if (on !== undefined) b.setAttribute('aria-pressed', on); d.append(b); } p.append(d); return d; };
const check = (p, label, get, set) => { const c = el('input', { type: 'checkbox', onchange: () => set(c.checked) }); p.append(el('label', { className: 'ck' }, c, label)); const f = () => c.checked = get(); refreshers.push(f); f(); };
const press = (s, v) => $(s).setAttribute('aria-pressed', v);
const refresh = () => refreshers.forEach(f => f());
const T_TEMP = 'linear-gradient(90deg,#4a7fd6,#999,#e0a93a)', T_TINT = 'linear-gradient(90deg,#4fae5a,#999,#c457b8)', T_SAT = 'linear-gradient(90deg,#888,#c98f4a 40%,#d85a3a)';
const P = (b, label, k, min = -100, max = 100, o) => slider(b, label, min, max, () => E()[k], v => E()[k] = v, { def: look()[k] ?? 0, ...o });

function build() {
  refreshers = []; nid = 0; const top = panel.scrollTop; panel.replaceChildren(); curveEl = null;
  [...$('#rail').children].forEach((b, i) => b.setAttribute('aria-pressed', TOOLS[i][0] === tool));
  flag('empty', !cur); if (dialOn()) deck(); layout(); refreshers.push(() => dial.show());
  if (cur && src && !dialOn()) ({ edit: pEdit, crop: pCrop, heal: pHeal, mask: pMask, looks: pLooks, hist: pHist })[tool]();
  panel.scrollTop = top; panel.scrollLeft = 0; if (lastHist) drawHist(); drawOverlay();
}
function setTool(t) { if (t === tool) return; hush(); tool = t; lookBase = null; pending = null; wbPick = false; view.fit ||= t === 'crop'; flag('more', false); flag('strip', false); panel.scrollTop = 0; build(); touch(); look2(); }

/* ---------- kadran: her sekmenin kendi takımı ---------- */
const dial = createDial($('#dial'), { onTurn: v => flag('turning', v) });
const live = () => { drag(); touch(); }, ed = () => cur && src;
const D = (k, name, o = {}) => ({ k, name, min: -100, max: 100, unit: 1, get: () => ed() ? E()[k] : 0, set: v => { if (ed()) { E()[k] = v; live(); } }, end: n => ed() && commit(n), ...o });
const from0 = { min: 0 }, SETS = {
  'Işık': [[D('bl', 'Siyahlar'), D('sh', 'Gölgeler'), D('con', 'Kontrast'), D('exp', 'Pozlama', { min: -5, max: 5, unit: .05 }), D('hi', 'Parlaklar'), D('wh', 'Beyazlar')], 3],
  'Renk': [[D('temp', 'Sıcaklık'), D('tint', 'Ton'), D('vib', 'Canlılık'), D('sat', 'Doygunluk')], 0],
  'Karışım': [null, 0],
  'Efekt': [[D('tex', 'Doku'), D('cla', 'Netlik'), D('deh', 'Pus giderme'), D('vig', 'Kenarlar'), D('vmid', 'Orta nokta', { min: 0, def: look().vmid }), D('vfea', 'Yumuşaklık', { min: 0, def: look().vfea }), D('grain', 'Gren', from0), D('gsize', 'Gren boyu', { min: 0, def: look().gsize })], 1],
  'Detay': [[D('sharp', 'Keskinlik', { min: 0, max: 150 }), D('srad', 'Yarıçap', { min: .5, max: 3, unit: .1, def: look().srad }), D('smask', 'Kenar maskesi', from0), D('nrl', 'Işık gürültüsü', from0), D('nrc', 'Renk gürültüsü', from0)], 0],
  'Optik': [[D('dist', 'Bozulma'), D('pv', 'Dikey'), D('ph', 'Yatay'), D('ca', 'Renk saçağı')], 1],
};
let cat = 'Işık', lookBase = null, lookAt = 0;
const chip = (t, f, on, o = {}) => { const b = el('button', { onclick: f, title: o.title || '' }); if (o.icon) { b.className = 'ic'; b.innerHTML = icon(o.icon); b.setAttribute('aria-label', t); b.title = t; } else b.textContent = t; if (o.id) b.id = o.id; if (o.act) b.classList.add('act'); if (on !== undefined) b.setAttribute('aria-pressed', !!on); return b; };
const chips = (...list) => { const c = $('#chips'), x = c.dataset.for === tool ? c.scrollLeft : 0; c.dataset.for = tool; c.replaceChildren(...list.filter(Boolean)); c.scrollLeft = x; };
const hintOn = t => { $('#dial .hint').textContent = t || ''; $('#dial').classList.toggle('mute', !!t); };
const pickGray = () => { wbPick = !wbPick; build(); if (wbPick) toast('Fotoğrafta gri ya da beyaz olması gereken bir yere tıkla.'); };
function deck() {
  hintOn(''); if (!ed()) { chips(); hintOn(cur ? 'Açılıyor' : 'Başlamak için fotoğraf ekle'); return; }
  ({ edit: dEdit, crop: dCrop, heal: dHeal, mask: dMask, looks: dLooks, hist: dHist })[tool]();
}
function dEdit() {
  const [items, start] = SETS[cat], extra = { 'Işık': [chip('Otomatik', auto, undefined, { act: 1 })], 'Renk': [chip('Griyi seç', pickGray, wbPick, { act: 1 }), chip('Siyah beyaz', () => { E().bw = !E().bw; touch(); commit('Siyah beyaz'); build(); }, E().bw, { act: 1 })],
    'Karışım': [['h', 'Ton'], ['s', 'Doygunluk'], ['l', 'Parlaklık']].map(([k, t]) => chip(t, () => { mixK = k; build(); }, mixK === k, { act: 1 })) }[cat] || [];
  dial.use({ id: cat, start, items: items || COL.map(([name, color], i) => D('mix' + i, name, { color, get: () => ed() ? E().mix[mixK][i] : 0, set: v => { E().mix[mixK][i] = v; live(); } })) });
  chips(...extra, ...Object.keys(SETS).map(k => chip(k, () => { cat = k; wbPick = false; build(); }, cat === k)), ...['Eğri', 'Renk derecelendirme'].map(k => chip(k === 'Eğri' ? k : 'Çemberler', () => openSection(k))));
}
function openSection(name) { sec = name; openS[name] = 1; toggleFull(); [...panel.querySelectorAll('summary')].find(x => x.textContent === name)?.scrollIntoView(); }
function dCrop() {
  dial.use({ id: 'crop', start: 1, items: [D('pv', 'Dikey'), D('ang', 'Açı', { min: -45, max: 45, unit: .1, fmt: v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('tr-TR', { minimumFractionDigits: 1 }) + '°' }), D('ph', 'Yatay')] });
  chips(chip('Tamam', () => setTool('edit'), undefined, { act: 1 }), chip('Sola döndür', () => turn(3), undefined, { icon: I.undo }), chip('Sağa döndür', () => turn(1), undefined, { icon: I.redo }), chip('Yatay aynala', () => flip(0), undefined, { icon: I.fx }), chip('Dikey aynala', () => flip(1), undefined, { icon: I.fy }),
    ...RAT.map(([t, v]) => chip(t, () => { ratio = v; applyRatio(); touch(); commit('Oran ' + t); build(); }, ratio === v)), chip('Sıfırla', cropReset));
}
const sizeOf = (o, name, min, max, unit, def, set) => ({ k: 'r', name, min, max, unit, def, get: () => o.r, set: v => { o.r = v; set?.(v); drawOverlay(); }, end: () => {} });
function dHeal() {
  dial.use({ id: 'heal', items: [{ ...sizeOf(heal, 'Boyut', .3, 12, .1, 2.5, v => { const s = E().spots.find(x => x.id === spotId); if (s) { s.r = v / 100; touch(); } }), end: () => spotId && commit('Rötuş boyutu') }] });
  const n = E().spots.length; chips(chip('İyileştir', () => { heal.clone = false; build(); }, !heal.clone), chip('Klonla', () => { heal.clone = true; build(); }, heal.clone), spotId && chip('Seçileni sil', delSpot, undefined, { act: 1 }), n > 0 && chip(`Tümünü sil (${n})`, clearSpots, undefined, { act: 1 }), !n && el('span', { textContent: 'Fotoğrafta bir lekeye dokun' }));
}
function dMask() {
  const m = mask(), list = E().masks, M = (k, name, o) => D(k, name, { get: () => mask()?.[k] ?? 0, set: v => { if (mask()) { mask()[k] = v; live(); } }, ...o });
  if (m) dial.use({ id: 'mask-' + m.type, start: m.type === 'linear' ? 0 : m.type === 'radial' ? 1 : 2, items: [
    ...(m.type === 'brush' ? [{ ...sizeOf(brush, 'Fırça boyu', .5, 30, .5, 6) }, { k: 'soft', name: 'Yumuşaklık', min: 0, max: 100, unit: 1, def: 60, get: () => brush.soft, set: v => { brush.soft = v; drawOverlay(); }, end: () => {} }] : m.type === 'radial' ? [M('fea', 'Yumuşaklık', { min: 0, def: 50 })] : []),
    M('exp', 'Pozlama', { min: -4, max: 4, unit: .05 }), M('con', 'Kontrast'), M('hi', 'Parlaklar'), M('sh', 'Gölgeler'), M('temp', 'Sıcaklık'), M('tint', 'Ton'), M('sat', 'Doygunluk'), M('tex', 'Doku'), M('cla', 'Netlik'), M('deh', 'Pus giderme'), M('lo', 'En koyu', from0), M('hi2', 'En açık', { min: 0, def: 100 })] });
  else hintOn(pending === 'linear' ? 'Etkinin başlayacağı yerden biteceği yere sürükle' : pending ? 'Merkezden dışa doğru sürükle' : list.length ? 'Bir maske seç ya da yenisini ekle' : 'Ayarı yalnız seçtiğin alana uygula');
  chips(...(m?.type === 'brush' ? [chip('Boya', () => { brush.erase = false; build(); }, !brush.erase, { act: 1 }), chip('Silgi', () => { brush.erase = true; build(); }, brush.erase, { act: 1 })] : []),
    ...(m ? [chip('Göster', () => { maskShow = !maskShow; touch(); build(); }, maskShow, { act: 1, title: 'Maskeyi kırmızı göster' }), chip('Ters', () => { m.inv = !m.inv; touch(); commit('Maske ters'); build(); }, m.inv, { act: 1, title: 'Maskeyi tersine çevir' }), chip('Maskeyi sil', () => delMask(m.id), undefined, { act: 1 })] : []),
    ...list.map((k, i) => chip(`${i + 1} ${{ brush: 'Fırça', linear: 'Doğrusal', radial: 'Radyal' }[k.type]}`, () => { maskId = maskId === k.id ? null : k.id; pending = null; build(); touch(); }, k.id === maskId)),
    ...[['brush', '+ Fırça'], ['linear', '+ Doğrusal'], ['radial', '+ Radyal']].map(([k, t]) => chip(t, () => addMask(k), pending === k || undefined)));
}
function dLooks() {
  if (!lookBase || lookBase.p !== cur) { lookBase = { p: cur, e: clone(E()) }; lookAt = 0; }
  const mine = store.get('looks', []), all = [{ name: 'Şu anki' }, ...PRESETS, ...mine], B = lookBase, b = { ...B.e, masks: [] }, own = lookAt > PRESETS.length;
  const at = i => i ? withLook(B.e, all[i].v) : clone(B.e); B.img ||= [];
  dial.use({ id: 'looks' + cur.id, wheel: true, thumbs: true, name: 'Görünüm', start: lookAt, items: all.map((p, i) => ({ name: p.name, img: B.img[i] })), text: i => all[i].name, go: i => { lookAt = i; cur.edit = at(i); live(); }, end: () => { commit(lookAt ? all[lookAt].name : 'Görünüm geri alındı'); chipsL(); } });
  const chipsL = () => chips(chip('Görünüm olarak kaydet', () => { store.set('looks', [...mine, { name: 'Görünümüm ' + (mine.length + 1), v: pick(E(), look()) }]); lookBase = null; build(); toast('Görünüm bu tarayıcıya kaydedildi.'); }, undefined, { act: 1 }), lookAt > PRESETS.length && chip('Bu görünümü sil', () => { store.set('looks', mine.filter((_, j) => j !== lookAt - PRESETS.length - 1)); lookBase = null; build(); }, undefined, { act: 1 }));
  chipsL(); const jobs = all.map((_, i) => i).filter(i => !B.img[i]), run = () => { if (tool !== 'looks' || lookBase !== B || pro || !tiny || !jobs.length) return; const i = jobs.shift(); B.img[i] = small(cur, i ? withLook(b, all[i].v) : b, 170, tiny); dial.img(i, B.img[i]); requestAnimationFrame(run); }; requestAnimationFrame(run);
}
function dHist() {
  const n = cur.hist.length; dial.use({ id: 'hist' + cur.id, wheel: true, name: 'Adım', start: cur.hi, items: cur.hist.map(h => ({ name: h.label })), text: i => `${i + 1} / ${n}`, go: i => { cur.hi = i; cur.edit = JSON.parse(cur.hist[i].s); if (!mask()) maskId = null; spotId = null; live(); }, end: after });
  chips(chip('İlk hâl', () => go(0), undefined, { act: 1 }), chip('Son hâl', () => go(n - 1), undefined, { act: 1 }), el('span', { textContent: 'Kadranı çevir, adımlar arasında gez' }));
}
const toggleFull = () => { pro = !pro; store.set('pro2', pro); panel.scrollTop = 0; hush(); flag('bare', false); lookBase = null; build(); touch(); look2(); };
const toggleDesk = () => { desk = !desk; store.set('desk', desk); press('#desk', desk); view.fit = true; view.px = view.py = 0; layout(); touch(); };

/* ---------- Obi ---------- */
const obi = createObi($('#obib')); let obiOn = store.get('obi', true), warn = null, doneT = 0, lookT = 0;
function mood() { if (obiOn) obi.state(!$('#busy').hidden || $('#xgo').disabled ? 'work' : doneT ? 'done' : warn ? 'warn' : 'idle'); }
function speak(text, ...acts) { if (!obiOn) return; const s = $('#say'); s.replaceChildren(el('p', { textContent: text }), el('div', {}, ...acts.map(([t, f], i) => el('button', { textContent: t, className: i ? '' : 'main', onclick: () => { s.hidden = true; f?.(); } })))); s.hidden = false; }
function hush() { clearTimeout(lookT); if (warn) { warn = null; $('#say').hidden = true; mood(); if (cur && src) drawOverlay(); } }
function meter() { let n = 0, t = 0; lastHist[3].forEach((v, i) => { n += v; t += v * i; }); obi.light(t / n / 255); }
const pct = v => '%' + (v * 100).toLocaleString('tr-TR', { maximumFractionDigits: v < .1 ? 1 : 0 });
function look2() { clearTimeout(lookT); if (obiOn) lookT = setTimeout(inspect, 900); }
// Kare durulunca küçük kopyada ışık kaybını ölçer; öneri yalnız denenip işe yaradıysa sunulur.
function inspect() {
  if (!cur || !src || !tiny || !obiOn || tool !== 'edit' || busyDrag || act || !$('#busy').hidden || document.querySelector('dialog[open]')) return;
  const e = E(), m = mapper(e, tiny.w, tiny.h), k = Math.min(1, 300 / Math.max(m.w, m.h)), w = Math.max(1, Math.round(m.w * k)), h = Math.max(1, Math.round(m.h * k));
  const shot = o => eng.read(eng.render(tiny, { ...e, ...o }, { w, h, set: 'thumb' })), base = eng.read(eng.render(tiny, beforeOf(e), { w, h, set: 'thumb' }));
  const a = advise(shot, e, base, !!src.hdr, cur.mute), calm = cur.calm; cur.calm = false; if (!a) return hush();
  if (calm) return; // kendi önerisinin ardından hemen yeniden konuşmaz
  const p = cur, skip = () => { p.mute = { ...p.mute, [a.kind]: 1 }; persist(p); hush(); }; warn = { ...a, box: where(shot({}), w, h, a.kind) }; mood(); drawOverlay();
  if (!a.fix) return speak('Bu alan tamamen yanmış, ayrıntı kalmamış.', ['Tamam', skip]);
  const [key, v] = Object.entries(a.fix)[0], n = { hi: 'Parlak alanları', bl: 'Siyahları', sh: 'Gölgeleri' }[key];
  speak(`${n} ${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} yaparsam kayıp ${pct(a.share)} yerine ${pct(a.left)} olur.`, ['Uygula', () => { hush(); p.calm = true; E()[key] = v; touch(); refresh(); commit('Obi: ' + n.replace(/[ıi]$/, '').replace(/ları?$/, 'lar')); }], ['Geç', skip]);
}
function showObi(on) { obiOn = on; store.set('obi', on); $('#obi').hidden = !on; $('#obion').checked = on; if (!on) { warn = null; $('#say').hidden = true; if (cur && src) drawOverlay(); } else { mood(); look2(); } }
$('#obib').onclick = () => { if (!$('#say').hidden) { if (!warn) $('#say').hidden = true; return; } speak(cur ? 'Işığı izliyorum. Ayrıntı kaybolursa yerini gösteririm.' : 'Bir fotoğraf ekle, ışığına birlikte bakalım.', ['Yeniden ölç', () => { if (cur) { cur.mute = null; persist(cur); inspect(); if (!warn) speak('Baktım, belirgin bir ışık kaybı yok.', ['Tamam']); } }], ['Obi’yi gizle', () => { showObi(false); toast('Obi gizlendi. Yardım penceresinden geri çağırabilirsin.', 'Geri al', () => showObi(true)); }]); };
$('#obion').onchange = e => showObi(e.target.checked);

/* Düzenle */
function pEdit() {
  if (docked) { const t = el('div', { className: 'tabs' }, ...['Işık', 'Renk', 'Eğri', 'Renk karıştırıcı', 'Renk derecelendirme', 'Efektler', 'Detay', 'Optik'].map(n => chip({ 'Renk karıştırıcı': 'Karışım', 'Renk derecelendirme': 'Çemberler' }[n] || n, () => { sec = n; build(); $('.tabs [aria-pressed=true]').scrollIntoView({ inline: 'center', block: 'nearest' }); }, sec === n))); panel.append(t); }
  section('Işık', b => {
    btns(b, ['Otomatik ayarla', auto]);
    P(b, 'Pozlama', 'exp', -5, 5, { step: .05 }); P(b, 'Kontrast', 'con'); P(b, 'Parlak alanlar', 'hi'); P(b, 'Gölgeler', 'sh'); P(b, 'Beyazlar', 'wh'); P(b, 'Siyahlar', 'bl');
  });
  section('Renk', b => {
    btns(b, ['Griyi seç', pickGray, wbPick], ['Siyah beyaz', () => { E().bw = !E().bw; touch(); commit('Siyah beyaz'); build(); }, E().bw]);
    P(b, 'Sıcaklık', 'temp', -100, 100, { track: T_TEMP }); P(b, 'Ton', 'tint', -100, 100, { track: T_TINT }); P(b, 'Canlılık', 'vib', -100, 100, { track: T_SAT }); P(b, 'Doygunluk', 'sat', -100, 100, { track: T_SAT });
  });
  section('Eğri', pCurve); section('Renk karıştırıcı', pMix); section('Renk derecelendirme', pGrade);
  section('Efektler', b => { P(b, 'Doku', 'tex'); P(b, 'Netlik', 'cla'); P(b, 'Pus giderme', 'deh'); P(b, 'Kenar karartma', 'vig'); P(b, 'Orta nokta', 'vmid', 0); P(b, 'Yumuşaklık', 'vfea', 0); P(b, 'Gren', 'grain', 0); P(b, 'Gren boyutu', 'gsize', 0); });
  section('Detay', b => { P(b, 'Keskinlik', 'sharp', 0, 150); P(b, 'Yarıçap', 'srad', .5, 3, { step: .1 }); P(b, 'Kenar maskesi', 'smask', 0); P(b, 'Işık gürültüsü', 'nrl', 0); P(b, 'Renk gürültüsü', 'nrc', 0); b.append(el('p', { className: 'hint', textContent: 'Keskinliği %100 yakınlaştırmada değerlendir.' })); });
  section('Optik', b => { P(b, 'Bozulma', 'dist'); P(b, 'Dikey perspektif', 'pv'); P(b, 'Yatay perspektif', 'ph'); P(b, 'Renk saçağı', 'ca'); });
}
const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, genc = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
function auto() {
  const d = cur.small.getContext('2d').getImageData(0, 0, cur.small.width, cur.small.height).data, L = [];
  for (let i = 0; i < d.length; i += 16) L.push(.2126 * lin(d[i]) + .7152 * lin(d[i + 1]) + .0722 * lin(d[i + 2])); L.sort((a, b) => a - b);
  const q = p => Math.max(1e-4, L[Math.floor(p * (L.length - 1))]), ev = clamp(Math.log2(.18 / q(.5)) * .5, -1.2, 1.5), g = p => genc(Math.min(1, q(p) * 2 ** ev)), R = Math.round;
  Object.assign(E(), { exp: +ev.toFixed(2), con: 8, hi: -R(clamp((g(.95) - .7) * 120, 0, 50)), sh: R(clamp((.3 - g(.2)) * 130, 0, 45)), wh: R(clamp((.96 - g(.995)) * 160, -30, 60)), bl: -R(clamp((g(.005) - .02) * 320, -10, 60)), vib: 14 });
  touch(); refresh(); commit('Otomatik ayar');
}
let curveEl = null, curveCh = 'm', curveHot = -1;
function pCurve(b) {
  btns(b, ...[['m', 'RGB'], ['r', 'Kırmızı'], ['g', 'Yeşil'], ['b', 'Mavi']].map(([k, t]) => [t, () => { curveCh = k; build(); }, curveCh === k]));
  const c = curveEl = attr(el('canvas', { id: 'curve' }), { 'aria-label': 'Ton eğrisi' }); b.append(c, el('p', { className: 'hint', textContent: 'Tıkla: nokta ekle. Çift tıkla: noktayı sil.' }));
  const pts = () => E().curve[curveCh], at = e => { const r = c.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp(1 - (e.clientY - r.top) / r.height, 0, 1)]; };
  const near = e => { const r = c.getBoundingClientRect(), [x, y] = at(e); let bi = -1, bd = e.pointerType === 'touch' ? 26 : 13; pts().forEach((p, i) => { const d = Math.hypot((p[0] - x) * r.width, (p[1] - y) * r.height); if (d < bd) { bd = d; bi = i; } }); return bi; };
  let on = false;
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); on = true; curveHot = near(e); if (curveHot < 0 && pts().length < 14) { const p = at(e); pts().push(p); pts().sort((a, b) => a[0] - b[0]); curveHot = pts().indexOf(p); } c.onpointermove(e); };
  c.onpointermove = e => { if (!on || curveHot < 0) return; const p = pts(), i = curveHot, [x, y] = at(e); p[i] = [clamp(x, i ? p[i - 1][0] + .01 : 0, i < p.length - 1 ? p[i + 1][0] - .01 : 1), y]; drag(); touch(); drawCurve(); };
  c.onpointerup = c.onpointercancel = () => { if (on) { on = false; curveHot = -1; commit('Eğri'); drawCurve(); } };
  c.ondblclick = e => { const i = near(e), p = pts(); if (i > 0 && i < p.length - 1) p.splice(i, 1); else if (i >= 0) p[i] = i ? [1, 1] : [0, 0]; touch(); drawCurve(); commit('Eğri'); };
  refreshers.push(drawCurve);
  btns(b, ...[['Doğrusal', [[0, 0], [1, 1]]], ['Hafif S', [[0, 0], [.25, .2], [.75, .81], [1, 1]]], ['Mat', [[0, .1], [.25, .25], [1, .95]]]].map(([t, v]) => [t, () => { E().curve[curveCh] = clone(v); touch(); commit('Eğri: ' + t); drawCurve(); }]));
}
function drawCurve() {
  if (!curveEl?.clientWidth) return; const [g, w, h] = ctx(curveEl), pts = E().curve[curveCh], col = { m: '#f5f5f5', r: '#ff7b7b', g: '#7fdc8b', b: '#8fb0ff' }[curveCh];
  if (lastHist) area(g, lastHist[{ m: 3, r: 0, g: 1, b: 2 }[curveCh]], w, h, '#14473f');
  g.strokeStyle = '#2c6b60'; g.lineWidth = 1; g.beginPath(); for (let i = 1; i < 4; i++) { g.moveTo(w * i / 4, 0); g.lineTo(w * i / 4, h); g.moveTo(0, h * i / 4); g.lineTo(w, h * i / 4); } g.moveTo(0, h); g.lineTo(w, 0); g.stroke();
  const f = curveFn(pts); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); for (let x = 0; x <= w; x += 2) g.lineTo(x, h - f(x / w) * h); g.stroke();
  for (const [i, p] of pts.entries()) { g.beginPath(); g.arc(p[0] * w, h - p[1] * h, 5, 0, 7); g.fillStyle = i === curveHot ? '#ff5c9e' : col; g.fill(); g.strokeStyle = '#04211f'; g.stroke(); }
}
const COL = [['Kırmızı', '#d9534f'], ['Turuncu', '#e0893a'], ['Sarı', '#d9c53a'], ['Yeşil', '#58a84e'], ['Turkuaz', '#3fb3ad'], ['Mavi', '#4a7fd6'], ['Mor', '#8d62cf'], ['Macenta', '#cc55a5']]; let mixK = 's';
function pMix(b) {
  btns(b, ...[['h', 'Ton'], ['s', 'Doygunluk'], ['l', 'Parlaklık']].map(([k, t]) => [t, () => { mixK = k; build(); }, mixK === k]));
  if (E().bw && mixK !== 'l') b.append(el('p', { className: 'hint', textContent: 'Siyah beyazda yalnız Parlaklık etkilidir.' }));
  COL.forEach(([n, c], i) => slider(b, n, -100, 100, () => E().mix[mixK][i], v => E().mix[mixK][i] = v, { track: `linear-gradient(90deg,${mixK === 'h' ? `${COL[(i + 7) % 8][1]},${c},${COL[(i + 1) % 8][1]}` : mixK === 's' ? `#8a8a8a,${c}` : `#1c1c1c,${c},#f0f0f0`})` }));
}
function pGrade(b) {
  const w = el('div', { className: 'wheels' }); b.append(w);
  for (const [k, t] of [['s', 'Gölgeler'], ['m', 'Orta tonlar'], ['h', 'Parlaklar']]) {
    const dot = el('i'), c = attr(el('div', { className: 'wh', tabIndex: 0 }, dot), { role: 'application', 'aria-label': t + ' renk çemberi. Oklarla ayarla.' }), g = () => E().grade[k];
    const show = () => { const [h, s] = g(), a = h * Math.PI / 180; dot.style.left = 50 + Math.cos(a) * s * .46 + '%'; dot.style.top = 50 - Math.sin(a) * s * .46 + '%'; c.setAttribute('aria-valuetext', `Ton ${h}, doygunluk ${s}`); };
    const set = (h, s) => { g()[0] = Math.round((h + 360) % 360); g()[1] = Math.round(clamp(s, 0, 100)); show(); drag(); touch(); }; let on = false;
    const mv = e => { if (!on) return; const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = .5 - (e.clientY - r.top) / r.height; set(Math.atan2(y, x) * 180 / Math.PI, Math.hypot(x, y) / .46 * 100); };
    c.onpointerdown = e => { on = true; c.setPointerCapture(e.pointerId); mv(e); }; c.onpointermove = mv; c.onpointerup = c.onpointercancel = () => { on = false; commit(t + ' rengi'); }; c.ondblclick = () => { set(0, 0); commit(t + ' rengi'); };
    c.onkeydown = e => { const d = { ArrowLeft: [5, 0], ArrowRight: [-5, 0], ArrowUp: [0, 4], ArrowDown: [0, -4] }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); set(g()[0] + d[0], g()[1] + d[1]); commit(t + ' rengi'); } };
    refreshers.push(show); show(); w.append(el('div', {}, t, c));
  }
  for (const [k, t] of [['s', 'Gölge ışığı'], ['m', 'Orta ışığı'], ['h', 'Parlak ışığı']]) slider(b, t, -100, 100, () => E().grade[k][2], v => E().grade[k][2] = v);
  slider(b, 'Denge', -100, 100, () => E().grade.bal, v => E().grade.bal = v);
}

/* Kırp */
const RAT = [['Serbest', 0], ['Özgün', -1], ['1:1', 1], ['4:5', .8], ['5:7', 5 / 7], ['2:3', 2 / 3], ['3:2', 1.5], ['4:3', 4 / 3], ['16:9', 16 / 9], ['9:16', 9 / 16]];
const kRatio = () => { if (!ratio) return 0; const m = map(); return (ratio < 0 ? m.Rw / m.Rh : ratio) * m.Rh / m.Rw; };
function applyRatio() { const k = kRatio(); if (!k) return; const c = E().crop, cx = c.x + c.w / 2, cy = c.y + c.h / 2, w = Math.min(1, k), h = w / k; E().crop = { w, h, x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h) }; }
function turn(n) { const e = E(); for (let i = 0; i < n; i++) { const c = e.crop; e.crop = { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w }; e.rot = (e.rot + 1) % 4; [e.fx, e.fy] = [e.fy, e.fx]; [e.pv, e.ph] = [e.ph, -e.pv]; } if (ratio) applyRatio(); touch(); commit('Döndür'); drawOverlay(); }
function flip(ax) { const e = E(), c = e.crop; e.ang = -e.ang; if (ax) { e.fy = !e.fy; c.y = 1 - c.y - c.h; e.pv = -e.pv; } else { e.fx = !e.fx; c.x = 1 - c.x - c.w; e.ph = -e.ph; } touch(); commit('Aynala'); refresh(); }
function cropReset() { Object.assign(E(), { crop: geom().crop, ang: 0, rot: 0, fx: false, fy: false }); ratio = 0; touch(); commit('Kırpma sıfırlandı'); build(); }
function pCrop() {
  panel.append(el('h3', { textContent: 'Oran' })); btns(panel, ...RAT.map(([t, v]) => [t, () => { ratio = v; applyRatio(); touch(); commit('Oran ' + t); build(); }, ratio === v]));
  panel.append(el('h3', { textContent: 'Yön' })); P(panel, 'Açı', 'ang', -45, 45, { step: .1, def: 0 });
  btns(panel, ['90° sola', () => turn(3)], ['90° sağa', () => turn(1)], ['Yatay aynala', () => flip(0)], ['Dikey aynala', () => flip(1)]);
  panel.append(el('p', { className: 'hint', textContent: 'Köşeleri çek, çerçeveyi içinden tutup taşı. Kırpma geri alınabilir; özgün kare değişmez.' }));
  btns(panel, ['Kırpmayı sıfırla', cropReset], ['Tamam', () => setTool('edit')]);
}

/* Rötuş */
function pHeal() {
  btns(panel, ['İyileştir', () => { heal.clone = false; build(); }, !heal.clone], ['Klonla', () => { heal.clone = true; build(); }, heal.clone]);
  slider(panel, 'Boyut', .3, 12, () => heal.r, v => { heal.r = v; const s = E().spots.find(x => x.id === spotId); if (s) { s.r = v / 100; touch(); } }, { step: .1, def: 2.5, local: true }).lastChild.previousSibling.addEventListener('change', () => spotId && commit('Rötuş boyutu'));
  panel.append(el('p', { className: 'hint', textContent: 'Lekeye tıkla. Kesik çizgili daire kaynağı gösterir; sürükleyerek başka yerden al. Seçili noktayı Delete ile sil.' }));
  if (E().spots.length) btns(panel, ['Seçileni sil', delSpot], [`Tümünü sil (${E().spots.length})`, clearSpots]);
}
function clearSpots() { E().spots = []; spotId = null; touch(); commit('Rötuşlar silindi'); build(); }
function delSpot() { if (!spotId) return; E().spots = E().spots.filter(s => s.id !== spotId); spotId = null; touch(); commit('Rötuş silindi'); build(); }
// Çevresi en çok benzeyen ve en az dokulu komşu bölgeyi kaynak seçer.
function findSource(x, y, r) {
  const c = cur.small, w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, L = Math.max(w, h), R = Math.max(2, r * L);
  const px = (a, b) => { const i = (clamp(Math.round(b), 0, h - 1) * w + clamp(Math.round(a), 0, w - 1)) * 4; return [d[i], d[i + 1], d[i + 2]]; }; let best = [1e18, x, y];
  for (const m of [2.3, 3.2, 4.5]) for (let a = 0; a < 16; a++) {
    const sx = x * w + Math.cos(a * Math.PI / 8) * R * m, sy = y * h + Math.sin(a * Math.PI / 8) * R * m; if (sx < R || sy < R || sx > w - R || sy > h - R) continue; let cost = m * 60;
    for (let t = 0; t < 12; t++) { const q = t * Math.PI / 6, u = Math.cos(q) * R * 1.15, v = Math.sin(q) * R * 1.15, A = px(x * w + u, y * h + v), B = px(sx + u, sy + v), C = px(sx + u * .5, sy + v * .5); for (let k = 0; k < 3; k++) cost += (A[k] - B[k]) ** 2 + (C[k] - B[k]) ** 2 * .5; }
    if (cost < best[0]) best = [cost, sx / w, sy / h];
  } return best.slice(1);
}

/* Maske */
const MN = { brush: 'Fırça', linear: 'Doğrusal geçiş', radial: 'Radyal geçiş' };
function addMask(k) { const e = E(); if (e.masks.length >= 8) return toast('En çok 8 maske eklenebilir.'); if (k === 'brush') { const n = newMask('brush'); n.exp = .5; e.masks.push(n); maskId = n.id; brush.erase = false; commit('Fırça maskesi'); } else { pending = k; maskId = null; } build(); touch(); }
function pMask() {
  const e = E(), m = mask();
  panel.append(el('h3', { textContent: 'Yeni maske' }));
  btns(panel, ...Object.entries(MN).map(([k, t]) => [t, () => addMask(k), pending === k]));
  if (pending) panel.append(el('p', { className: 'hint', textContent: pending === 'linear' ? 'Fotoğrafta etkinin başlayacağı yerden biteceği yere sürükle.' : 'Fotoğrafta merkezden dışa doğru sürükle.' }));
  else if (!e.masks.length) panel.append(el('p', { className: 'hint', textContent: 'Maske, ayarı yalnız seçtiğin alana uygular: gökyüzünü koyult, yüzü aydınlat.' }));
  if (e.masks.length) panel.append(el('div', { className: 'list' }, ...e.masks.map((k, i) => el('div', {}, attr(el('button', { className: 'g', textContent: `${i + 1}. ${MN[k.type]}`, onclick: () => { maskId = maskId === k.id ? null : k.id; pending = null; build(); touch(); } }), { 'aria-pressed': k.id === maskId }), el('button', { textContent: 'Sil', onclick: () => delMask(k.id) })))));
  if (!m) return;
  const L = (t, k, a = -100, b = 100, o) => slider(panel, t, a, b, () => mask()?.[k], v => mask()[k] = v, o);
  if (m.type === 'brush') { panel.append(el('h3', { textContent: 'Fırça' })); btns(panel, ['Boya', () => { brush.erase = false; build(); }, !brush.erase], ['Sil', () => { brush.erase = true; build(); }, brush.erase]); slider(panel, 'Boyut', .5, 30, () => brush.r, v => brush.r = v, { step: .5, def: 6, local: true }); slider(panel, 'Yumuşaklık', 0, 100, () => brush.soft, v => brush.soft = v, { def: 60, local: true }); }
  if (m.type === 'radial') L('Yumuşaklık', 'fea', 0, 100, { def: 50 });
  check(panel, 'Maskeyi kırmızı göster', () => maskShow, v => { maskShow = v; touch(); }); check(panel, 'Tersine çevir', () => mask()?.inv, v => { mask().inv = v; touch(); commit('Maske ters'); });
  panel.append(el('h3', { textContent: 'Bu alandaki ayar' }));
  L('Pozlama', 'exp', -4, 4, { step: .05 }); L('Kontrast', 'con'); L('Parlak alanlar', 'hi'); L('Gölgeler', 'sh'); L('Sıcaklık', 'temp', -100, 100, { track: T_TEMP }); L('Ton', 'tint', -100, 100, { track: T_TINT }); L('Doygunluk', 'sat', -100, 100, { track: T_SAT }); L('Doku', 'tex'); L('Netlik', 'cla'); L('Pus giderme', 'deh');
  panel.append(el('h3', { textContent: 'Yalnız şu parlaklık aralığı' })); L('En koyu', 'lo', 0, 100); L('En açık', 'hi2', 0, 100, { def: 100 });
}
function delMask(id) { E().masks = E().masks.filter(m => m.id !== id); if (maskId === id) maskId = null; touch(); commit('Maske silindi'); build(); }

/* Görünümler */
let looksKey = '', looksImg = {};
function pLooks() {
  const mine = store.get('looks', []), all = [...PRESETS, ...mine], base = { ...E(), masks: [] }, key = JSON.stringify([cur.id, pick(base, geom()), base.spots, mine.length]); if (key !== looksKey) { looksKey = key; looksImg = {}; }
  btns(panel, ['Şu anki ayarları görünüm olarak kaydet', () => { store.set('looks', [...mine, { name: 'Görünümüm ' + (mine.length + 1), v: pick(E(), look()) }]); looksKey = ''; build(); toast('Görünüm bu tarayıcıya kaydedildi.'); }]);
  const g = el('div', { className: 'looks' }), jobs = [];
  all.forEach((p, i) => {
    const im = el('img', { alt: '' }), d = el('div', {}, el('button', { className: 'lk', onclick: () => { cur.edit = withLook(E(), p.v); touch(); commit(p.name); } }, im, p.name));
    if (i >= PRESETS.length) d.append(attr(el('button', { className: 'x', textContent: '×', onclick: () => { store.set('looks', mine.filter((_, j) => j !== i - PRESETS.length)); looksKey = ''; build(); } }), { 'aria-label': p.name + ' görünümünü sil' }));
    if (looksImg[i]) im.src = looksImg[i]; else jobs.push(() => im.src = looksImg[i] = small(cur, withLook(base, p.v), 280, tiny)); g.append(d);
  });
  panel.append(g); const run = () => { if (!g.isConnected) return; const j = jobs.shift(); if (j) { j(); requestAnimationFrame(run); } }; requestAnimationFrame(run);
}
function pHist() { panel.append(el('h3', { textContent: 'Adımlar' }), el('div', { className: 'list' }, ...cur.hist.map((h, i) => el('div', {}, attr(el('button', { className: 'g' + (i > cur.hi ? ' fut' : ''), textContent: h.label, onclick: () => go(i) }), { 'aria-pressed': i === cur.hi }))).reverse())); }

/* ---------- fotoğraf üstü çizim ---------- */
function drawOverlay() {
  const [g] = ctx(ov); if (!cur || !src) return;
  const line = (f, dash) => { for (const [c, w] of [['#000a', 3.5], ['#fff', 1.5]]) { g.beginPath(); g.setLineDash(dash || []); f(); g.strokeStyle = c; g.lineWidth = w; g.stroke(); } g.setLineDash([]); };
  const dot = (x, y, on) => { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fillStyle = on ? '#8dffcf' : '#fff'; g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1.5; g.stroke(); };
  const poly = p => p.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); const r = rect(), long = Math.max(src.w, src.h);
  const ring = (u, v, rad) => { const [x, y] = toScr(u, v), [a, b] = toScr(u + rad * long / src.w * .5, v); return [x, y, Math.hypot(a - x, b - y) * 2]; };
  if (warn && tool === 'edit') {
    const [a, b, c, d] = warn.box, x = Math.max(8, r.x + a * r.w - 6), y = Math.max(A.y, r.y + b * r.h - 6), X = Math.min(W - 8, r.x + (a + c) * r.w + 6), Y = Math.min(H - 8, r.y + (b + d) * r.h + 6), k = Math.min(20, (X - x) / 3, (Y - y) / 3);
    if (X - x > 6 && Y - y > 6) {
      g.strokeStyle = '#ff5c9e'; g.lineWidth = 3; g.beginPath(); for (const [u, v, i, j] of [[x, y, 1, 1], [X, y, -1, 1], [x, Y, 1, -1], [X, Y, -1, -1]]) { g.moveTo(u + i * k, v); g.lineTo(u, v); g.lineTo(u, v + j * k); } g.stroke();
      const t = `${warn.kind === 'hi' ? 'Işık patlıyor' : 'Gölge kapanıyor'}: ${pct(warn.share)}`; g.font = '600 15px Saira,Arial'; const tw = g.measureText(t).width + 18, tx = clamp(x, A.x, Math.max(A.x, A.x + A.w - tw)), ty = y - 34 > A.y ? y - 34 : Math.min(Y + 8, A.y + A.h - 28);
      g.fillStyle = '#ff5c9e'; g.fillRect(tx, ty, tw, 26); g.fillStyle = '#04211f'; g.fillText(t, tx + 9, ty + 18);
    }
  }
  if (tool === 'crop') {
    const c = E().crop, x = r.x + c.x * r.w, y = r.y + c.y * r.h, w = c.w * r.w, h = c.h * r.h;
    g.fillStyle = '#000a'; g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.rect(x, y, w, h); g.fill('evenodd');
    g.strokeStyle = '#fff8'; g.lineWidth = 1; g.beginPath(); for (let i = 1; i < 3; i++) { g.moveTo(x + w * i / 3, y); g.lineTo(x + w * i / 3, y + h); g.moveTo(x, y + h * i / 3); g.lineTo(x + w, y + h * i / 3); } g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(x, y, w, h); g.lineWidth = 4; g.beginPath(); const k = Math.min(22, w / 3, h / 3);
    for (const [a, b, i, j] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) { g.moveTo(a + i * k, b); g.lineTo(a, b); g.lineTo(a, b + j * k); } g.stroke();
  } else if (tool === 'heal') {
    for (const s of E().spots) { const [x, y, q] = ring(s.x, s.y, s.r); if (s.id === spotId) { const [a, b, q2] = ring(s.sx, s.sy, s.r); line(() => g.arc(a, b, q2, 0, 7), [5, 4]); const d = Math.hypot(a - x, b - y) || 1, ux = (a - x) / d, uy = (b - y) / d; if (d > q + q2) line(() => { g.moveTo(x + ux * q, y + uy * q); g.lineTo(a - ux * q2, b - uy * q2); }); } line(() => g.arc(x, y, q, 0, 7)); }
    if (cursor && !act) { const [u, v] = toSrc(...cursor), [x, y, q] = ring(u, v, heal.r / 100); line(() => g.arc(x, y, q, 0, 7)); }
  } else if (tool === 'mask') {
    const m = mask(); if (m?.type === 'linear') {
      const a = toScr(m.x0, m.y0), b = toScr(m.x1, m.y1), dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, nx = -dy / d * 2000, ny = dx / d * 2000, c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      for (const [p, s] of [[a, null], [c, [2, 5]], [b, [8, 6]]]) line(() => poly([[p[0] - nx, p[1] - ny], [p[0] + nx, p[1] + ny]]), s); dot(...a); dot(...b); dot(...c, true);
    } else if (m?.type === 'radial') { line(() => poly(Array.from({ length: 65 }, (_, i) => radPt(m, i * Math.PI / 32)))); for (let i = 0; i < 4; i++) dot(...radPt(m, i * Math.PI / 2)); dot(...toScr(m.x, m.y), true); }
    else if (m?.type === 'brush' && cursor) { const [u, v] = toSrc(...cursor), [x, y, q] = ring(u, v, brush.r / 100); line(() => g.arc(x, y, q, 0, 7), brush.erase ? [5, 4] : null); if (brush.soft) { g.beginPath(); g.arc(x, y, q * (1 - brush.soft / 100), 0, 7); g.strokeStyle = '#fff9'; g.lineWidth = 1; g.stroke(); } }
  }
}
const asp = () => { const l = Math.max(src.w, src.h); return [src.w / l, src.h / l]; };
const radPt = (m, t) => { const [ax, ay] = asp(), c = Math.cos(m.a || 0), s = Math.sin(m.a || 0), x = Math.cos(t) * m.rx, y = Math.sin(t) * m.ry; return toScr(m.x + (c * x - s * y) / ax, m.y + (s * x + c * y) / ay); };

/* ---------- işaretçi ---------- */
let act = null; const ptr = new Map();
const near = (a, b, d) => Math.hypot(a[0] - b[0], a[1] - b[1]) < d;
function zoomAt(z, x, y) { const r = rect(), m = map(); z = clamp(z, Math.min(.02, fitZ(m)), 16); const u = (x - r.x) / r.w, v = (y - r.y) / r.h; view.fit = false; view.z = z; view.px = x - u * m.w * z - (W - m.w * z) / 2; view.py = y - v * m.h * z - (H - m.h * z) / 2; pan(); drag(); dirty = dirty || false; schedule(); }
function pan() { const m = map(), lx = Math.max(0, (m.w * view.z - W) / 2 + W * .4), ly = Math.max(0, (m.h * view.z - H) / 2 + H * .4); view.px = clamp(view.px, -lx, lx); view.py = clamp(view.py, -ly, ly); }
const fit = () => { if (view.fit) zoomAt(1 / dpr, W / 2, H / 2); else { view.fit = true; view.px = view.py = 0; touch(); } };
let space = false;
function start(p, e) {
  const [u, v] = toSrc(...p), tol = e.pointerType === 'touch' ? 26 : 14, inside = (([a, b]) => a >= 0 && b >= 0 && a <= 1 && b <= 1)(toImg(...p));
  const panAct = () => { const s = { x: view.px, y: view.py }, was = view.fit; let moved = false; return { move(q) { if (was) return; if (!moved && near(p, q, 4)) return; moved = true; view.px = s.x + q[0] - p[0]; view.py = s.y + q[1] - p[1]; pan(); schedule(); }, end() { if (!moved && inside && !space && ['edit', 'looks', 'hist'].includes(tool) && e.button === 0) { if (view.fit) zoomAt(1 / dpr, ...p); else fit(); } } }; };
  if (space || e.button === 1) return panAct();
  if (wbPick) { if (!inside) return null; const c = cur.small, raw = cur.lin, x = c.getContext('2d').getImageData(clamp(Math.round(u * c.width) - 2, 0, Math.max(0, c.width - 5)), clamp(Math.round(v * c.height) - 2, 0, Math.max(0, c.height - 5)), 5, 5).data, s = [0, 0, 0]; if (raw) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const o = (clamp(Math.round(v * raw.h) + j, 0, raw.h - 1) * raw.w + clamp(Math.round(u * raw.w) + i, 0, raw.w - 1)) * 3; for (let k = 0; k < 3; k++) s[k] += raw.data[o + k] / 65535 * cur.gain; }
    else for (let i = 0; i < x.length; i += 4) for (let k = 0; k < 3; k++) s[k] += lin(x[i + k]); const [a, b, d] = s.map(t => Math.log2(t / 25 + 1e-4)); E().temp = Math.round(clamp((d - a) / 1.4 * 100, -100, 100)); E().tint = Math.round(clamp((b - (a + d) / 2) / .7 * 100, -100, 100)); wbPick = false; touch(); commit('Beyaz dengesi'); build(); return null; }
  if (tool === 'crop') {
    const r = rect(), c = E().crop, L = r.x + c.x * r.w, T = r.y + c.y * r.h, Rr = L + c.w * r.w, B = T + c.h * r.h; if (p[0] < L - tol || p[0] > Rr + tol || p[1] < T - tol || p[1] > B + tol) return null;
    let hx = Math.abs(p[0] - L) < tol ? -1 : Math.abs(p[0] - Rr) < tol ? 1 : 0, hy = Math.abs(p[1] - T) < tol ? -1 : Math.abs(p[1] - B) < tol ? 1 : 0; const s = { ...c }, k = kRatio();
    return { move(q) {
      const dx = (q[0] - p[0]) / r.w, dy = (q[1] - p[1]) / r.h, n = E().crop;
      if (!hx && !hy) { n.x = clamp(s.x + dx, 0, 1 - s.w); n.y = clamp(s.y + dy, 0, 1 - s.h); }
      else {
        let x0 = s.x, x1 = s.x + s.w, y0 = s.y, y1 = s.y + s.h; const M = .03; if (hx > 0) x1 = clamp(x1 + dx, x0 + M, 1); if (hx < 0) x0 = clamp(x0 + dx, 0, x1 - M); if (hy > 0) y1 = clamp(y1 + dy, y0 + M, 1); if (hy < 0) y0 = clamp(y0 + dy, 0, y1 - M);
        if (k) { let w = x1 - x0, h = y1 - y0; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
          if (hx) { h = w / k; const av = hy > 0 ? 1 - y0 : hy < 0 ? y1 : 2 * Math.min(cy, 1 - cy); if (h > av) { h = av; w = h * k; } } else { w = h * k; const av = 2 * Math.min(cx, 1 - cx); if (w > av) { w = av; h = w / k; } }
          if (hx > 0) x1 = x0 + w; else if (hx < 0) x0 = x1 - w; else { x0 = cx - w / 2; x1 = cx + w / 2; } if (hy > 0) y1 = y0 + h; else if (hy < 0) y0 = y1 - h; else { y0 = cy - h / 2; y1 = cy + h / 2; } }
        Object.assign(n, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      } drawOverlay(); }, end() { commit('Kırp'); } };
  }
  if (tool === 'heal') {
    const sp = E().spots, long = Math.max(src.w, src.h), hit = (s, a, b) => Math.hypot((u - s[a]) * src.w, (v - s[b]) * src.h) < s.r * long, s0 = sp.find(s => s.id === spotId); let s, a = 'x', b = 'y', isNew = false;
    if (s0 && hit(s0, 'sx', 'sy')) { s = s0; a = 'sx'; b = 'sy'; } else s = [...sp].reverse().find(q => hit(q, 'x', 'y'));
    if (!s) { if (!inside) return null; const r = heal.r / 100, [sx, sy] = findSource(u, v, r); s = { id: uid(), x: u, y: v, r, sx, sy, clone: heal.clone }; sp.push(s); isNew = true; touch(); }
    spotId = s.id; heal.r = +(s.r * 100).toFixed(1); drawOverlay(); const o = [s[a], s[b]];
    return { move(q) { if (isNew && near(p, q, 5)) return; const [x, y] = toSrc(...q); s[a] = clamp(o[0] + x - u, 0, 1); s[b] = clamp(o[1] + y - v, 0, 1); drag(); touch(); }, end() { commit(isNew ? 'Rötuş' : 'Rötuş taşındı'); build(); } };
  }
  if (tool === 'mask') {
    const m = mask(), [ax, ay] = asp();
    if (pending) { if (!inside) return null; const n = newMask(pending); n.exp = -.7; if (pending === 'linear') Object.assign(n, { x0: u, y0: v, x1: u, y1: v + .001 }); else Object.assign(n, { x: u, y: v, rx: .02, ry: .02, a: 0, fea: 50, exp: .6 }); E().masks.push(n); maskId = n.id; pending = null; painting = true;
      return { move(q) { const [x, y] = toSrc(...q); if (n.type === 'linear') { n.x1 = x; n.y1 = y; } else { n.rx = Math.max(.01, Math.abs(x - u) * ax); n.ry = Math.max(.01, Math.abs(y - v) * ay); } drag(); touch(); }, end(q) { if (near(p, q, 8)) { if (n.type === 'linear') n.y1 = Math.min(1, v + .3); else n.rx = n.ry = .18; } painting = false; touch(); commit(MN[n.type]); build(); } }; }
    if (m?.type === 'brush') { const st = { id: uid(), r: brush.r / 100, soft: brush.soft / 100, erase: brush.erase !== e.altKey, pts: [u, v] }; m.strokes.push(st); painting = true; touch(); const min = brush.r / 100 * .12;
      return { move(q) { const [x, y] = toSrc(...q), k = st.pts.length; if (Math.hypot((x - st.pts[k - 2]) * ax, (y - st.pts[k - 1]) * ay) < min) return; st.pts.push(+x.toFixed(5), +y.toFixed(5)); drag(); touch(); }, end() { painting = false; touch(); commit(st.erase ? 'Fırça silgisi' : 'Fırça darbesi'); } }; }
    if (m?.type === 'linear') { const a = toScr(m.x0, m.y0), b = toScr(m.x1, m.y1), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], w = near(p, a, tol) ? 0 : near(p, b, tol) ? 1 : near(p, c, tol * 1.6) ? 2 : -1, s = { ...m };
      if (w >= 0) return { move(q) { const [x, y] = toSrc(...q), dx = x - u, dy = y - v; if (w !== 1) { m.x0 = s.x0 + dx; m.y0 = s.y0 + dy; } if (w) { m.x1 = s.x1 + dx; m.y1 = s.y1 + dy; } drag(); touch(); }, end() { commit('Maske taşındı'); } }; }
    if (m?.type === 'radial') { const s = { ...m }; let i = [0, 1, 2, 3].find(k => near(p, radPt(m, k * Math.PI / 2), tol)); const c = near(p, toScr(m.x, m.y), tol * 1.6);
      if (i !== undefined || c) return { move(q) { const [x, y] = toSrc(...q); if (i === undefined) { m.x = s.x + x - u; m.y = s.y + y - v; } else { const X = (x - m.x) * ax, Y = (y - m.y) * ay; m[i % 2 ? 'ry' : 'rx'] = Math.max(.01, Math.hypot(X, Y)); m.a = Math.atan2(Y, X) - i * Math.PI / 2; } drag(); touch(); }, end() { commit('Maske biçimi'); } }; }
  }
  return panAct();
}
const pos = e => { const r = ov.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let pinch = null;
ov.onpointerdown = e => {
  flag('more', false); flag('strip', false); if (!cur || !src || e.button > 1) return; e.preventDefault(); document.activeElement?.blur(); ov.setPointerCapture(e.pointerId); ptr.set(e.pointerId, pos(e));
  if (ptr.size === 2) { const q = act; act = null; if (q) { painting = false; const s = cur.hist[cur.hi].s; if (JSON.stringify(E()) !== s) { cur.edit = JSON.parse(s); touch(); } } const [a, b] = [...ptr.values()]; pinch = full() ? null : { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: rect().z, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
  if (ptr.size === 1) act = start(pos(e), e);
};
ov.onpointermove = e => {
  const p = pos(e); if (ptr.has(e.pointerId)) ptr.set(e.pointerId, p); if (!cur || !src) return;
  if (pinch && ptr.size === 2) { const [a, b] = [...ptr.values()], c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; view.fit = view.fit && false; zoomAt(pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, ...pinch.c); view.px += c[0] - pinch.c[0]; view.py += c[1] - pinch.c[1]; pinch.c = c; return; }
  cursor = p; if (act) act.move(p); if (tool === 'heal' || tool === 'mask') drawOverlay();
  ov.style.cursor = space ? 'grab' : wbPick || pending ? 'crosshair' : tool === 'crop' ? 'move' : tool === 'heal' || mask()?.type === 'brush' ? 'none' : ['edit', 'looks', 'hist'].includes(tool) ? (view.fit ? 'zoom-in' : 'grab') : 'default';
};
ov.onpointerup = ov.onpointercancel = e => { const p = pos(e); ptr.delete(e.pointerId); if (ptr.size < 2) pinch = null; const a = act; act = null; if (a) a.end(p); if (e.pointerType === 'touch') cursor = null; if (cur && src) drawOverlay(); };
ov.onpointerleave = () => { cursor = null; if (cur && src) drawOverlay(); };
ov.addEventListener('wheel', e => { e.preventDefault(); if (!cur || !src || full()) return; zoomAt(rect().z * Math.exp(-clamp(e.deltaY, -120, 120) * .0022), ...pos(e)); }, { passive: false });
{ const s = $('#split'); let on = false; s.onpointerdown = e => { on = true; s.setPointerCapture(e.pointerId); }; s.onpointermove = e => { if (on) { split = clamp((e.clientX - stage.getBoundingClientRect().left) / W, .02, .98); schedule(); } }; s.onpointerup = s.onpointercancel = () => on = false; s.onkeydown = e => { const d = { ArrowLeft: -.03, ArrowRight: .03 }[e.key]; if (d) { e.stopPropagation(); split = clamp(split + d, .02, .98); schedule(); } }; }

/* ---------- dışa aktar ---------- */
const targets = () => photos.filter(p => sel.size > 1 ? sel.has(p.id) : p === cur);
function xnote() { const n = targets().length, m = cur && src && mapper(E(), src.w, src.h), L = +$('#xsize').value; const f = $('#xfmt').value, t = [];
  $('#xqL').hidden = f === 'png' || f === 'tiff'; $('#xexif').closest('label').hidden = f === 'png' || f === 'webp'; $('#xcs').disabled = f === 'webp'; if (f === 'webp') $('#xcs').value = 'srgb'; const cs = $('#xcs').value;
  if (n > 1) t.push(`${n} fotoğraf tek ZIP dosyası olarak iner.`); else if (m) { const k = L ? Math.min(1, L / Math.max(m.w, m.h)) : 1, w = Math.round(m.w * k), h = Math.round(m.h * k); t.push(`${w} × ${h} piksel${f === 'tiff' ? `, yaklaşık ${Math.max(1, Math.round(w * h * 6 / 1e6))} MB` : ''}.`); }
  if (cs === 'prophoto' && f !== 'tiff') t.push('ProPhoto 8 bitte renk geçişlerini basamaklandırabilir; 16 bit TIFF seç.');
  if (cs !== 'srgb' && targets().some(p => !p.raw)) t.push('JPEG, PNG ve WebP karelerin rengi sRGB sınırında kalır.');
  $('#xnote').textContent = t.join(' '); }
async function exportAll() {
  const list = targets(), fmt = $('#xfmt').value, L = +$('#xsize').value, q = clamp(+$('#xq').value || 92, 1, 100) / 100, suf = $('#xsuf').value, exif = $('#xexif').checked, cs = $('#xcs').value, ext = { jpeg: 'jpg', tiff: 'tif' }[fmt] || fmt, files = [], go = $('#xgo'); go.disabled = true; hush(); mood(); for (const i of ['xfmt', 'xcs', 'xq', 'xsize', 'xsuf']) store.set(i, $('#' + i).value);
  try {
    for (const [i, p] of list.entries()) {
      $('#xnote').textContent = `Hazırlanıyor: ${i + 1} / ${list.length}`; await new Promise(r => setTimeout(r, 30));
      const s = await load(p), m = mapper(p.edit, s.w, s.h), k = L ? Math.min(1, L / Math.max(m.w, m.h)) : 1, sz = { w: Math.round(m.w * k) || 1, h: Math.round(m.h * k) || 1, set: 'exp', cs }, strips = []; let c, b;
      try {
        if (fmt === 'tiff') { if (!eng.deep) throw new Error('Bu ekran kartı 16 bit dışa aktarmayı desteklemiyor. JPEG ya da PNG seçin.'); eng.render(s, p.edit, { ...sz, strip: d => strips.push(d) }); }
        else c = eng.toCanvas(eng.render(s, p.edit, sz));
        if (eng.gl.isContextLost()) throw new Error('Grafik belleği yetmedi. Uzun kenarı küçültüp yeniden deneyin.'); } finally { eng.freeSource(s); eng.freeSet('exp'); }
      const srgb = cs === 'srgb';
      if (fmt === 'tiff') b = tiff(strips, sz.w, sz.h, 256, icc(cs), exif ? p.raw ? p.ex || {} : await exifOf(p.blob) : null, srgb);
      else {
        b = await toBlob(c, 'image/' + fmt, q); if (b.type !== 'image/' + fmt) throw new Error('Bu tarayıcı ' + fmt.toUpperCase() + ' yazamıyor. JPEG seçin.');
        if (fmt !== 'webp') b = await embedIcc(b, icc(cs)); if (exif && fmt === 'jpeg') b = p.raw ? await writeExif(b, p.ex || {}, srgb) : await keepExif(b, p.blob, srgb);
      }
      let name = p.name.replace(/\.[^.]+$/, '') + suf, n = 1, base = name; while (files.some(f => f.name === name + '.' + ext)) name = base + '_' + ++n; files.push({ name: name + '.' + ext, blob: b });
    }
    await (files.length > 1 ? save('karanlik-oda.zip', await zip(files)) : save(files[0].name, files[0].blob)); $('#dlgx').close(); clearTimeout(doneT); doneT = setTimeout(() => { doneT = 0; mood(); }, 5000); toast(files.length > 1 ? files.length + ' fotoğraf dışa aktarıldı.' : 'Fotoğraf dışa aktarıldı.');
  } catch (e) { xnote(); toast(e.code === 'declined' ? 'Kaydetme iptal edildi.' : e.code ? 'Dosya kaydedilemedi. Sayfayı bilgisayardaki tarayıcıda açıp yeniden deneyin.' : e.message); $('#dlgx').close(); }
  go.disabled = false; mood(); touch(); look2();
}

/* ---------- komutlar ---------- */
const copy = () => { if (!cur) return; clip = pick(E(), look()); marks(); toast('Ayarlar kopyalandı. Kırpma, maske ve rötuş dahil değil.'); };
const paste = () => { if (!clip || !cur) return; const was = cur, list = targets(); for (const p of list) { cur = p; cur.edit = { ...cur.edit, ...clone(clip) }; commit('Ayarlar yapıştırıldı'); } cur = was; marks(); touch(); build(); if (list.length > 1) toast(list.length + ' fotoğrafa uygulandı.'); };
const toggleSplit = () => { split = split === null ? .5 : null; press('#cmp', split !== null); press('#half', split !== null); touch(); };
const toggleClip = () => { showClip = !showClip; press('#clip', showClip); schedule(); };
const step = d => { const p = photos[photos.indexOf(cur) + d]; if (p) { sel = new Set([p.id]); select(p.id); } };
const askExport = () => { if (cur) { xnote(); $('#dlgx').showModal(); } };
const pickFiles = () => $('#file').click();
$('#undo').innerHTML = icon(I.undo); $('#redo').innerHTML = icon(I.redo); for (const [i, k] of [['dots', 'dots'], ['bare', 'eye'], ['half', 'half']]) $('#' + i).innerHTML = icon(I[k]); $('#full').insertAdjacentHTML('afterbegin', icon(I.list));
for (const [id, f] of Object.entries({ add: pickFiles, add2: pickFiles, undo: () => go(cur.hi - 1), redo: () => go(cur.hi + 1), copy, paste, export: askExport, xgo: exportAll, cmp: toggleSplit, clip: toggleClip, zfit: fit, zin: () => zoomAt(rect().z * 1.4, W / 2, H / 2), zout: () => zoomAt(rect().z / 1.4, W / 2, H / 2), keys: () => $('#dlgk').showModal(), full: toggleFull, desk: toggleDesk, shots: () => { flag('more', false); document.body.classList.toggle('strip'); }, dots: () => { flag('strip', false); document.body.classList.toggle('more'); drawHist(); }, bare: () => { const v = !document.body.classList.contains('bare'); flag('more', false); flag('strip', false); flag('bare', v); press('#bare', v); view.fit = true; layout(); touch(); }, half: toggleSplit, reset: () => { cur.edit = zero(cur); maskId = spotId = null; touch(); commit('Tümü sıfırlandı'); build(); } })) $('#' + id).onclick = f;
$('#file').onchange = e => { add(e.target.files); e.target.value = ''; }; for (const [k, s] of Object.entries(SPACES)) if (s.icc) $('#xcs').append(el('option', { value: k, textContent: s.name + { srgb: ' (web, telefon)', p3: ' (Apple ekranlar)', adobe: ' (baskı)', prophoto: ' (arşiv)' }[k] }));
for (const i of ['xfmt', 'xcs', 'xq', 'xsize', 'xsuf']) $('#' + i).value = store.get(i, $('#' + i).value);
$('#xfmt').onchange = $('#xsize').onchange = $('#xcs').onchange = xnote;
$('#bg').value = store.get('bg', '119'); $('#bg').onchange = e => { store.set('bg', e.target.value); schedule(); };
for (const [k, t, s] of TOOLS) { const b = attr(el('button', { title: `${t} (${s})`, onclick: () => setTool(k) }), { 'aria-pressed': k === tool }); b.innerHTML = icon(I[k]) + `<span>${t}</span>`; $('#rail').append(b); }
for (const [k, d] of [['E, R, Q, M, P, H', 'Araçlar arasında geç'], ['\\ (basılı tut)', 'Önceki hâli göster'], ['A', 'Kadran ile bütün ayarlar arasında geç'], [', .', 'Kadranda önceki, sonraki ayar'], ['G', 'Düz zemin'], ['F', 'Sığdır ya da %100'], ['Tekerlek, boşluk', 'Yakınlaştır, kaydır'], ['J', 'Kırpılan tonları göster'], ['1–5, 0', 'Yıldız ver, kaldır'], ['← →', 'Önceki, sonraki fotoğraf'], ['[ ]', 'Fırça boyutu'], ['Alt', 'Fırçayı geçici silgi yap'], ['Delete', 'Seçili rötuşu, maskeyi ya da fotoğrafı sil'], ['Ctrl+Z, Ctrl+Shift+Z', 'Geri al, yinele'], ['Ctrl+C, Ctrl+V', 'Ayarları kopyala, yapıştır'], ['Ctrl+E', 'Dışa aktar'], ['Ctrl ya da Shift + tık', 'Film şeridinde çoklu seçim']]) $('#klist').append(el('dt', { textContent: k }), el('dd', { textContent: d }));
addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]') || (e.target.matches('input:not([type=range]):not([type=checkbox]),select'))) return; const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
  const run = f => { e.preventDefault(); f(); };
  if (k === '?') return run(() => $('#dlgk').showModal()); if (!cur || !src) return;
  if (c) { if (k === 'z') run(() => go(cur.hi + (e.shiftKey ? 1 : -1))); else if (k === 'y') run(() => go(cur.hi + 1)); else if (k === 'c' && !String(getSelection())) run(copy); else if (k === 'v') { if (clip) run(paste); } else if (k === 'e') run(askExport); return; }
  if (e.altKey) return; const t = TOOLS.find(x => x[2].toLowerCase() === k); if (t) return run(() => setTool(t[0]));
  if (k === ' ' && !e.target.matches('button,summary,input')) return run(() => { space = true; ov.style.cursor = 'grab'; }); if (k === '\\' && !hold) return run(() => { hold = true; touch(); });
  if (k === 'f') run(fit); else if (k === 'a') run(toggleFull); else if (k === 'g') run(toggleDesk); else if ((k === ',' || k === '.') && dialOn()) run(() => dial.next(k === ',' ? -1 : 1)); else if (k === 'j') run(toggleClip); else if (/^[0-5]$/.test(k)) run(() => { if (+k !== cur.rating) { cur.rating = +k; persist(cur); film(); } });
  else if ((k === 'arrowleft' || k === 'arrowright') && !e.target.matches('input')) run(() => step(k === 'arrowleft' ? -1 : 1));
  else if (k === '[' || k === ']') run(() => { const o = tool === 'heal' ? heal : brush; o.r = clamp(+(o.r * (k === '[' ? .85 : 1.18)).toFixed(1), .3, tool === 'heal' ? 12 : 30); refresh(); drawOverlay(); });
  else if (k === 'delete' || k === 'backspace') run(() => { if (tool === 'heal') delSpot(); else if (tool === 'mask') { if (maskId) delMask(maskId); } else if (k === 'delete') remove(sel.size > 1 ? sel : new Set([cur.id])); });
  else if (k === 'enter' && tool === 'crop' && !e.target.matches('button')) run(() => setTool('edit')); else if (k === 'escape') run(() => { pending = null; wbPick = false; build(); });
});
addEventListener('keyup', e => { if (e.key === ' ') space = false; if (e.key === '\\') { hold = false; touch(); } }); addEventListener('blur', () => { space = hold = false; });
let dd = 0; addEventListener('dragenter', e => { e.preventDefault(); dd++; stage.classList.add('drop'); }); addEventListener('dragleave', () => { if (--dd <= 0) { dd = 0; stage.classList.remove('drop'); } }); addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); dd = 0; stage.classList.remove('drop'); if (e.dataTransfer.files.length) add(e.dataTransfer.files); });
addEventListener('paste', e => { if (e.clipboardData?.files.length) add(e.clipboardData.files); });
const sizeObs = new ResizeObserver(() => { const was = docked; layout(); if (was !== docked && eng) build(); dpr = Math.min(3, devicePixelRatio || 1); const c = $('#gl'); c.width = Math.max(1, Math.round(W * dpr)); c.height = Math.max(1, Math.round(H * dpr)); if (cur) touch(); else schedule(); });

/* ---------- açılış ---------- */
const SAMPLES = [
  ['Göl, gün batımı', { exp: .75, hi: -30, sh: 42, wh: 22, bl: -14, con: 16, vib: 26, temp: 4, cla: 18, deh: 14, vig: -16, grade: { s: [262, 16, 0], m: [0, 0, 0], h: [58, 14, 0], bal: 0 } }],
  ['Sisli orman', {}], ['Yüksek vadi', {}],
];
async function boot() {
  try { eng = new Engine($('#gl')); } catch (e) { console.error(e); $('#empty').hidden = false; $('#empty h2').textContent = 'WebGL 2 açılamadı'; $('#empty p').textContent = 'Bu düzenleyici ekran kartını kullanır. Tarayıcı ayarlarından donanım hızlandırmayı açın ya da güncel Chrome, Edge, Firefox veya Safari deneyin.'; $('#add2').hidden = true; $('#add').disabled = true; marks(); return; }
  $('#gl').addEventListener('webglcontextlost', e => { e.preventDefault(); busy('Ekran kartı yeniden başlatılıyor…'); });
  $('#gl').addEventListener('webglcontextrestored', () => { eng.init(); eng.max = Math.min(eng.max, 4096); src = tiny = null; if (cur) select(cur.id); });
  sizeObs.observe(stage); marks(); press('#desk', desk); showObi(obiOn); document.fonts?.ready.then(() => { layout(); if (cur) touch(); });
  const old = await db.all().catch(() => []);
  if (old.length) {
    old.sort((a, b) => a.order - b.order); busy('Fotoğrafların açılıyor…');
    for (const o of old) try { const p = make(o); if (p.lin && !p.lin.cs) { p.lin = null; if (!p.blob) await rawOf(p); } // eski sürümün dar alan verisi
      if (p.lin) p.small = linSmall(p); else { const b = await decode(o.blob, 8192); p.small = turned(shrink(b, 512), o.raw ? o.prot : 0); b.close?.(); } thumb(p); photos.push(p); film(); } catch { /* bozuk kayıt atlanır */ }
  } else if (!store.get('seen', 0)) {
    busy('Örnek kareler hazırlanıyor…'); await new Promise(r => setTimeout(r, 30));
    for (const [i, [name, v]] of SAMPLES.entries()) { const c = eng.sample(i, 1800, 1200), p = make({ name, sample: true, order: i, blob: await toBlob(c, 'image/jpeg', .95) }); p.small = shrink(c, 512); if (Object.keys(v).length) { p.edit = withLook(p.edit, v); p.hist.push({ label: 'Örnek düzenleme', s: JSON.stringify(p.edit) }); p.hi = 1; } thumb(p); photos.push(p); persist(p); }
    store.set('seen', 1);
  }
  busy(); if (!photos.length) return none();
  const id = store.get('cur'), p = photos.find(x => x.id === id) || photos[0]; sel = new Set([p.id]); await select(p.id);
  if (!store.get('obihi', 0)) { store.set('obihi', 1); clearTimeout(lookT); speak('Merhaba, ben Obi. Kadranı çevir, ışığa ben de bakarım.', ['Tamam', look2]); }
}
boot();
