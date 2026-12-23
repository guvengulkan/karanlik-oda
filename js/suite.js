// Renk masası: masaüstündeki düğümler, paletler, ölçüm ekranları ve kitaplık. Fotoğraf durumunu ctx üzerinden okur ve değiştirir.
import { clamp, clone, look, pick, PRIM, STAGES, changed, bendFn, newNode, gradeOf } from './model.js';
import { SCOPES, drawScope } from './scopes.js';
const R = Math.PI / 180, wrap = d => (d % 360 + 360) % 360;
export const PALS = [['wheels', 'Çarklar'], ['curves', 'Eğriler'], ['mixer', 'Renk'], ['mask', 'Maskeler'], ['ai', 'Yapay zekâ'], ['light', 'Işıklandır'], ['heal', 'Rötuş'], ['crop', 'Kırp'], ['detail', 'Detay ve efekt']];
const ADJ = ['exp', 'con', 'hi', 'sh', 'temp', 'tint', 'sat', 'cla', 'tex', 'deh'];
const NODES = [['light', 'Işık', 'wheels'], ['prim', 'Çarklar', 'wheels'], ['curve', 'Ton eğrisi', 'curves'], ['color', 'Renk', 'mixer'], ['log', 'Log çarkları', 'wheels'], ['lut', 'LUT', 'lut'], ['look', 'Görünüm', 'looks'], ['fx', 'Efekt', 'detail'], ['detail', 'Detay', 'detail']];
const chainOf = e => e.rl ? [['relight', 'Işıklandır', 'light'], ...NODES] : NODES;
// Oklab tonu ile vektörskop açısı arasında köşe renkler üzerinden geçiş.
const OK = [29, 110, 142, 195, 264, 328, 389], VS = [104, 164, 224, 284, 344, 404, 464];
const lerp = (x, a, b) => { for (let i = 0; i < 6; i++) if (x <= a[i + 1]) return b[i] + (b[i + 1] - b[i]) * (x - a[i]) / (a[i + 1] - a[i]); return b[6]; };
const toVS = h => wrap(lerp(h < 29 ? h + 360 : h, OK, VS)), toOK = h => wrap(lerp(h < 104 ? h + 360 : h, VS, OK));
const fmt = (v, d) => (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const read = s => parseFloat(String(s).replace(/[−–]/, '-').replace(',', '.'));

export function createSuite(c) {
  const { $, el, attr, store } = c, E = () => c.E(); let pal = store.get('pal', 'wheels'), log = store.get('log', false), left = store.get('left', 'photo'), scope = store.get('scope', 'parade'), bend = 'hh', hot = -1, pt = -1, bendEl = null, sel = null, lost = null, luma = store.get('luma', false), trace = store.get('trace', 100);
  // Seçili düzeltici; yoksa çark ve eğriler temel zinciri düzenler.
  const node = () => c.active() && sel && c.cur() && (E().nodes || []).find(n => n.id === sel) || null, T = () => node() || E();
  if (!PALS.some(p => p[0] === pal)) pal = 'wheels'; const live = () => { c.drag(); c.touch(); };

  /* Sürüklenen sayı: yatay çek, tıkla yaz, çift tıkla sıfırla. */
  function num(label, get, set, o = {}) {
    const { min = -100, max = 100, step = 1, def = 0, base = 0, dec = step < .01 ? 3 : step < 1 ? 2 : 0, px = 2, cls = '', short } = o, i = attr(el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off' }), { 'aria-label': label + ' değeri' }), n = el('div', { className: 'n ' + cls, title: label + ': yatay sürükle, tıkla yaz, çift tıkla sıfırla' }, el('span', { textContent: short ?? label }), i, el('b'));
    const show = () => { const v = get() ?? def; if (document.activeElement !== i) i.value = fmt(v + base, dec); n.classList.toggle('ch', Math.abs(v - def) > 1e-6); const p = x => (x - min) / (max - min) * 100, a = p(def), b = p(v); n.style.setProperty('--a', Math.min(a, b) + '%'); n.style.setProperty('--b', Math.max(a, b) + '%'); n.style.setProperty('--p', b + '%'); };
    const put = v => { set(+clamp(Math.round(v / step) * step, min, max).toFixed(4)); show(); if (o.local) c.overlay(); else live(); o.after?.(); }, end = () => o.end ? o.end() : !o.local && c.commit(`${label} ${fmt((get() ?? def) + base, dec)}`);
    let s = null; n.onpointerdown = e => { if (e.button || document.activeElement === i) return; e.preventDefault(); n.setPointerCapture(e.pointerId); s = { x: e.clientX, v: get() ?? def, m: false }; };
    n.onpointermove = e => { if (!s) return; const d = e.clientX - s.x; if (!s.m && Math.abs(d) < 3) return; s.m = true; document.body.classList.add('scrub'); put(s.v + Math.round(d / px) * step * (e.shiftKey ? .2 : 1)); };
    n.onpointerup = n.onpointercancel = () => { const q = s; s = null; document.body.classList.remove('scrub'); if (!q) return; if (q.m) end(); else { i.focus(); i.select(); } };
    n.ondblclick = () => { i.blur(); put(def); end(); };
    i.onchange = () => { const v = read(i.value); if (Number.isFinite(v)) { put(v - base); end(); } }; i.onblur = show; i.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); i.blur(); } const d = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); put((get() ?? def) + d * step * (e.shiftKey ? 10 : 1)); i.value = fmt(get() + base, dec); end(); } };
    c.watch(show); show(); return n;
  }
  const N = (label, k, o = {}) => num(label, () => node()?.[k], v => { if (node()) node()[k] = v; }, o);
  const K = (label, k, o = {}) => num(label, () => E()[k], v => E()[k] = v, { def: look()[k] ?? 0, ...o });

  /* Renk çarkı: halka vektörskopla aynı yönde. */
  function wheel(name, o) {
    const dot = el('i'), face = attr(el('div', { className: 'cw', tabIndex: 0 }, el('s'), dot), { role: 'application', 'aria-label': name + ' renk çarkı. Oklarla ayarla.' }), jog = attr(el('div', { className: 'jog', tabIndex: 0, title: name + ' ana ayarı: yatay sürükle' }), { role: 'slider', 'aria-label': name + ' ana ayarı', 'aria-valuemin': o.min, 'aria-valuemax': o.max });
    const rst = attr(el('button', { className: 'rs', title: name + ' sıfırla', innerHTML: c.icon('M5 12a7 7 0 102-5M5 4v4h4') }), { 'aria-label': name + ' sıfırla' }), box = el('div', { className: 'wb' }, el('header', {}, name, rst), face, jog, el('div', { className: 'nr' }, ...o.nums));
    const show = () => { const [a, r] = o.pol(), q = Math.min(1, r); dot.style.left = 50 + Math.cos(a * R) * q * 43 + '%'; dot.style.top = 50 - Math.sin(a * R) * q * 43 + '%'; face.setAttribute('aria-valuetext', `Yön ${Math.round(a)}°, güç %${Math.round(q * 100)}`); jog.style.setProperty('--x', o.y() / (o.max - o.min) * 260 + 'px'); jog.setAttribute('aria-valuenow', o.y()); rst.hidden = r < .001 && Math.abs(o.y()) < 1e-6; };
    const tell = () => { const [a, r] = o.pol(); c.commit(name + (Math.abs(o.y()) > 1e-6 ? ' ' + fmt(o.y() + (name === 'Gain' ? 1 : 0), o.max > 5 ? 0 : 2) : '') + (r > .001 ? `, ${Math.round(a)}° %${Math.round(Math.min(1, r) * 100)}` : '')); };
    let s = null; const go = (x, y) => { const r = Math.hypot(x, y), k = r > 1 ? 1 / r : 1; o.setPol(wrap(Math.atan2(y, x) / R), r * k); live(); c.refresh(); };
    // Göreli sürükleme: ince ayar için parmak hızının üçte biri; Shift ile daha da ince.
    face.onpointerdown = e => { if (e.button) return; face.setPointerCapture(e.pointerId); const [a, r] = o.pol(); s = { x: e.clientX, y: e.clientY, a: Math.cos(a * R) * r, b: Math.sin(a * R) * r }; };
    face.onpointermove = e => { if (!s) return; const z = face.clientWidth * .43 * (e.shiftKey ? 8 : 2); go(s.a + (e.clientX - s.x) / z, s.b - (e.clientY - s.y) / z); }; face.onpointerup = face.onpointercancel = () => { if (s) { s = null; tell(); } };
    face.ondblclick = () => { o.setPol(0, 0); live(); c.refresh(); c.commit(name); };
    face.onkeydown = e => { const d = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, .02], ArrowDown: [0, -.02] }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); const [a, r] = o.pol(); go(Math.cos(a * R) * r + d[0], Math.sin(a * R) * r + d[1]); c.commit(name); } };
    let j = null; const jy = v => { o.setY(+clamp(v, o.min, o.max).toFixed(3)); live(); c.refresh(); }; jog.onpointerdown = e => { jog.setPointerCapture(e.pointerId); j = { x: e.clientX, v: o.y() }; }; jog.onpointermove = e => { if (j) jy(j.v + (e.clientX - j.x) / 260 * (o.max - o.min) * (e.shiftKey ? .2 : 1)); }; jog.onpointerup = jog.onpointercancel = () => { if (j) { j = null; tell(); } }; jog.ondblclick = () => { jy(0); c.commit(name); };
    jog.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); jy(o.y() + d * (o.max - o.min) / 200); c.commit(name); } };
    rst.onclick = () => { o.setPol(0, 0); o.setY(0); live(); c.refresh(); c.commit(name + ' sıfırlandı'); }; c.watch(show); show(); return box;
  }
  const prim = k => T().prim ||= PRIM(), AX = [104, 224, 344];
  function primWheel(name, k, lim, min, max, base = 0) {
    const g = () => prim()[k]; const pol = () => { const [, r, G, b] = g(), x = (r * Math.cos(AX[0] * R) + G * Math.cos(AX[1] * R) + b * Math.cos(AX[2] * R)) * 2 / 3, y = (r * Math.sin(AX[0] * R) + G * Math.sin(AX[1] * R) + b * Math.sin(AX[2] * R)) * 2 / 3; return [wrap(Math.atan2(y, x) / R), Math.hypot(x, y) / lim]; };
    const setPol = (a, r) => AX.forEach((t, i) => g()[i + 1] = +(Math.cos((a - t) * R) * r * lim).toFixed(4)), opt = { min, max, step: .005, dec: 2, base, px: 3 };
    return wheel(name, { pol, setPol, y: () => g()[0], setY: v => g()[0] = v, min, max, nums: [num(name + ' ana', () => g()[0], v => g()[0] = v, { ...opt, short: '', cls: 'cy', after: c.refresh }), ...['kırmızı', 'yeşil', 'mavi'].map((t, i) => num(name + ' ' + t, () => +(g()[0] + g()[i + 1]).toFixed(4), v => g()[i + 1] = v - g()[0], { ...opt, short: '', cls: 'c' + 'rgb'[i], after: c.refresh }))] });
  }
  function logWheel(name, k) {
    const g = () => E().grade[k]; return wheel(name, { pol: () => [toVS(g()[0]), g()[1] / 100], setPol: (a, r) => { g()[0] = r ? Math.round(toOK(a)) : 0; g()[1] = +(r * 100).toFixed(1); }, y: () => g()[2], setY: v => g()[2] = Math.round(v), min: -100, max: 100,
      nums: [num(name + ' ışığı', () => g()[2], v => g()[2] = v, { short: 'Işık', after: c.refresh }), num(name + ' tonu', () => g()[0], v => g()[0] = v, { short: 'Ton', min: 0, max: 360, after: c.refresh }), num(name + ' doygunluğu', () => g()[1], v => g()[1] = v, { short: 'Doyg.', min: 0, after: c.refresh })] });
  }
  // Vizör ve telefon paneli: aynı çarklar; dar ekranda tek büyük çark ve seçici.
  let one = 0; const logs = () => [logWheel('Gölge', 's'), logWheel('Orta ton', 'm'), logWheel('Parlak', 'h')];
  function wheelsIn(b, kind, single) {
    const W = kind === 'log' ? logs() : prims(), names = kind === 'log' ? ['Gölge', 'Orta ton', 'Parlak'] : ['Lift', 'Gamma', 'Gain', 'Offset']; if (!single) return b.append(el('div', { className: 'wheels4' }, ...W));
    one = Math.min(one, W.length - 1); const box = el('div', { className: 'one' }, W[one]), bar = el('div', { className: 'seg big1' }, ...names.map((t, i) => btn(t, () => { one = i; box.replaceChildren(W[i]); [...bar.children].forEach((x, j) => attr(x, { 'aria-pressed': j === i })); }, i === one))); b.append(bar, box);
  }
  const e0 = () => E(), col = (title, ...kids) => el('section', { className: 'col' }, ...(title ? [el('h3', { textContent: title })] : []), ...kids);
  const btn = (t, f, on, o = {}) => { const b = el('button', { textContent: t, onclick: f, title: o.title || '', className: o.cls || '' }); if (on !== undefined) attr(b, { 'aria-pressed': !!on }); if (o.off) b.disabled = true; return b; };
  const row = (...k) => el('div', { className: 'rw' }, ...k), hint = t => el('p', { className: 'hint', textContent: t });

  /* Paletler */
  const tools = [];
  const P = {
    wheels(h) {
      if (node()) { nodeTools(); h.append(el('div', { className: 'strip s5' }, N('Pozlama', 'exp', { min: -4, max: 4, step: .05 }), N('Kontrast', 'con'), N('Sıcaklık', 'temp'), N('Ton', 'tint'), N('Doygunluk', 'sat'), N('Düğüm gücü', 'op', { min: 0, def: 100 })), el('div', { className: 'wheels4' }, ...prims())); return; }
      tools.push(btn('Otomatik ayar', c.auto), btn('Griyi seç', c.pickGray, c.wbPick()), btn('Siyah beyaz', () => { E().bw = !E().bw; c.touch(); c.commit('Siyah beyaz ' + (E().bw ? 'açık' : 'kapalı')); c.build(); }, E().bw), el('span', { className: 'seg' }, btn('Primer', () => { log = false; store.set('log', log); c.build(); }, !log), btn('Log', () => { log = true; store.set('log', log); c.build(); }, log)));
      h.append(el('div', { className: 'strip' }, K('Pozlama', 'exp', { min: -5, max: 5, step: .05 }), K('Kontrast', 'con'), K('Parlak alanlar', 'hi', { short: 'Parlaklar' }), K('Gölgeler', 'sh'), K('Beyazlar', 'wh'), K('Siyahlar', 'bl'), K('Sıcaklık', 'temp'), K('Ton', 'tint'), K('Canlılık', 'vib'), K('Doygunluk', 'sat')));
      h.append(el('div', { className: 'wheels4' }, ...(log ? [logWheel('Gölge', 's'), logWheel('Orta ton', 'm'), logWheel('Parlak', 'h'), el('div', { className: 'wb bal' }, el('header', {}, 'Bölge dengesi'), num('Denge', () => E().grade.bal, v => E().grade.bal = v), hint('Eksi değer gölgelerin, artı değer parlakların alanını genişletir.'))] : prims())));
    },
    curves(h) { if (node()) nodeTools(); const a = col('Ton eğrisi'), b = col(''); a.classList.add('cv'); b.classList.add('cv', 'wide2'); h.append(a, b); c.pCurve(a); pBend(b); },
    mixer(h) {
      for (const [k, t] of [['h', 'Ton kayması'], ['s', 'Doygunluk'], ['l', 'Parlaklık']]) h.append(col(t, el('div', { className: 'gn two' }, ...c.COL.map(([name, hex], i) => { const n = num(`${name}, ${t.toLocaleLowerCase('tr')}`, () => E().mix[k][i], v => E().mix[k][i] = v, { short: name }), q = (i + 7) % 8, r = (i + 1) % 8; n.classList.add('mx'); n.style.setProperty('--tr', `linear-gradient(90deg,${k === 'h' ? `${c.COL[q][1]},${hex},${c.COL[r][1]}` : k === 's' ? `#777,${hex}` : `#1c1c1c,${hex},#eee`})`); return n; })), ...(E().bw && k !== 'l' ? [hint('Siyah beyazda yalnız Parlaklık etkilidir.')] : [])));
    },
    mask(h) { pMasks(h); }, ai(h) { pAI(h); },
    light(h) {
      const r = c.lights(); if (!r) return h.append(col('Işıklandır', el('p', { textContent: 'Fotoğrafa sanal ışık yerleştirir. Derinliği model bulur; ışığın düşüşü ve gölgesi ona göre hesaplanır.' }), btn('Işık yerleştir', c.aiLight, undefined, { cls: 'wide' }), hint('Fotoğraf cihazından çıkmaz.')));
      h.append(col('Kurulum', el('div', { className: 'g2' }, ...Object.entries(c.SETUPS).map(([k, [t]]) => btn(t, () => c.setup(k), r.kit === k))), hint('Işığı fotoğrafın üstünde sürükleyerek taşı.')));
      const L = (k, t, o) => num(t, () => c.light()?.[k], v => c.lset(k, v), { ...o, end: () => c.commit(`Işık: ${t} ${Math.round(c.light()?.[k] ?? 0)}`) }), l = c.light();
      const a = col('Işıklar', el('div', { className: 'g2' }, ...c.lightRow().map(([t, f, on]) => btn(t, f, on)), ...(r.lights.length < c.maxL ? [btn('Işık ekle', c.addLight)] : [])), ...(l ? [grid(...c.LP.map(([k, t, o]) => { const n = L(k, t, o); if (o.tip) n.title = o.tip; if (o.track) { n.classList.add('mx'); n.style.setProperty('--tr', o.track); } return n; }))] : [])); a.classList.add('wide2');
      h.append(a, col('Fotoğrafın kendi ışığı', grid(num('Ortam ışığı', () => c.lights()?.amb, v => { if (c.lights()) c.lights().amb = v; }, { min: -4, max: 1, step: .05 })), hint('Kısarsan sanal ışıklar öne çıkar.')));
      if (l) tools.push(btn(l.off ? 'Bu ışığı aç' : 'Bu ışığı kapat', () => { l.off = !l.off; c.touch(); c.commit(l.off ? 'Işık kapatıldı' : 'Işık açıldı'); c.build(); }), btn('Bu ışığı sil', c.delLight)); tools.push(btn('Tümünü kaldır', c.dropLights));
    },
    heal(h) {
      const S = E().spots, u = c.heal, set = v => () => { u.clone = v; c.build(); };
      h.append(col('Rötuş', row(el('span', { className: 'seg' }, btn('İyileştir', set(false), !u.clone), btn('Klonla', set(true), u.clone))), grid(num('Boyut', () => u.r, v => { u.r = v; const s = E().spots.find(x => x.id === c.spot()); if (s) { s.r = v / 100; c.touch(); } }, { min: .3, max: 12, step: .1, dec: 1, def: 2.5, local: true, end: () => c.spot() && c.commit('Rötuş boyutu') })), hint((u.clone ? 'Klonla, kaynağı olduğu gibi kopyalar.' : 'İyileştir, kaynağın dokusunu alır, rengi çevreye uydurur.') + ' Kesik çizgili daire kaynaktır; sürükleyerek taşı.')),
        col('Noktalar', S.length ? el('div', { className: 'chipsv' }, ...S.map((s, i) => btn(String(i + 1), () => c.setSpot(s.id), s.id === c.spot(), { title: `${s.clone ? 'Klon' : 'İyileştirme'}, ${i + 1}. nokta` }))) : hint('Fotoğrafta bir lekeye tıkla; nokta burada listelenir.'), ...(S.length ? [row(btn('Seçileni sil', c.delSpot, undefined, { off: !c.spot() }), btn('Tümünü sil', c.clearSpots))] : [])));
    },
    crop(h) {
      h.append(col('Oran', el('div', { className: 'g2 g5' }, ...c.ratios().map(([t, v]) => btn(t, () => c.setRatio(v), c.ratio() === v))), hint('Köşeleri çek ya da çerçeveyi içinden tutup taşı. Özgün kare değişmez.')),
        col('Açı ve yön', grid(K('Açı', 'ang', { min: -45, max: 45, step: .1, dec: 1, px: 4 })), el('div', { className: 'g2' }, btn('90° sola', () => c.turn(3)), btn('90° sağa', () => c.turn(1)), btn('Yatay aynala', () => c.flip(0)), btn('Dikey aynala', () => c.flip(1)))),
        col('Perspektif', grid(K('Dikey perspektif', 'pv', { short: 'Dikey' }), K('Yatay perspektif', 'ph', { short: 'Yatay' }))));
      tools.push(btn('Kırpmayı sıfırla', c.cropReset), btn('Tamam', () => c.setTool('edit')));
    },
    detail(h) {
      h.append(col('Efekt', grid(K('Doku', 'tex'), K('Netlik', 'cla'), K('Pus giderme', 'deh'), K('Kenar karartma', 'vig'), K('Orta nokta', 'vmid', { min: 0 }), K('Yumuşaklık', 'vfea', { min: 0 }), K('Gren', 'grain', { min: 0 }), K('Gren boyutu', 'gsize', { min: 0 }))),
        col('Detay', grid(K('Keskinlik', 'sharp', { min: 0, max: 150 }), K('Yarıçap', 'srad', { min: .5, max: 3, step: .1, dec: 1 }), K('Kenar maskesi', 'smask', { min: 0 }), K('Işık gürültüsü', 'nrl', { min: 0 }), K('Renk gürültüsü', 'nrc', { min: 0 })), hint('Keskinliği ve gürültüyü %100 yakınlaştırmada değerlendir.')),
        col('Optik', grid(K('Bozulma', 'dist'), K('Renk saçağı', 'ca'))));
    },
  };
  // Seçili düzelticinin araçları: ad, maske, sıra.
  function nodeTools() {
    const n = node(), e = E(), i = e.nodes.indexOf(n), M = e.masks, ask = attr(el('select', { onchange: () => { for (const m of M) if (m.own === n.id && m.id !== ask.value) delete m.own; n.mask = ask.value || null; c.touch(); c.commit(n.name + ' maskesi'); nodes(); } }, el('option', { value: '', textContent: 'Bütün kare' }), ...M.map((m, j) => el('option', { value: m.id, textContent: c.maskName(m, j) })), ...(n.mask && !M.some(m => m.id === n.mask) ? [el('option', { value: n.mask, textContent: 'Maske silinmiş' })] : [])), { 'aria-label': 'Düğümün uygulandığı alan' }); ask.value = n.mask || '';
    const name = attr(el('input', { type: 'text', value: n.name, maxLength: 24, className: 'nn', onchange: () => { n.name = name.value.trim() || 'Düzeltici'; c.commit('Düğüm adı'); nodes(); } }), { 'aria-label': 'Düğüm adı' }), ic = (d, t, f, off) => { const b = attr(el('button', { className: 'ic', innerHTML: c.icon(d), title: t, onclick: f }), { 'aria-label': t }); b.disabled = !!off; if (off) b.title = t + ': bu yönde başka düzeltici yok'; return b; };
    tools.push(name, ask, ic('M12 19V5M6 11l6-6 6 6', 'Öne al', () => shift(n, -1), !i), ic('M12 5v14M6 13l6 6 6-6', 'Sona al', () => shift(n, 1), i === e.nodes.length - 1), ic('M8 8h12v12H8zM4 16V4h12', 'Düğümü çoğalt', () => { const k = { ...clone(n), id: newNode('').id, name: next(n.name.replace(/ \d+$/, '')) }; e.nodes.splice(i + 1, 0, k); sel = k.id; done('Düğüm çoğaltıldı'); }, e.nodes.length > 11), ic('M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', 'Düğümü sil', () => dropNode(n)));
  }
  const next = b => { let i = 1; while ((E().nodes || []).some(n => n.name === `${b} ${i}`)) i++; return `${b} ${i}`; };
  const done = t => { c.touch(); c.commit(t); c.build(); };
  const shift = (n, d) => { const a = E().nodes, i = a.indexOf(n), j = clamp(i + d, 0, a.length - 1); if (i === j) return; a.splice(i, 1); a.splice(j, 0, n); done('Düğüm sırası'); };
  const dropNode = n => { E().nodes = E().nodes.filter(x => x !== n); sel = null; lost = n.id; const o = E().masks.find(m => m.own === n.id); if (o) { const k = E().nodes.find(x => x.mask === o.id); if (k) o.own = k.id; else E().masks = E().masks.filter(m => m !== o); } c.pickMask(null, true); done(n.name + ' silindi'); };
  // Düzeltici seçiliyken çizilen maske ona aittir; maskenin kendi ayarı nötr başlar.
  function bind(m) { const n = node(); if (n && !n.mask) { n.mask = m.id; m.own = n.id; m.exp = 0; c.toast(`Maske, ${n.name} düğümüne bağlandı.`); } }
  function addNode() { const e = E(), a = e.nodes ||= []; if (a.length >= 12) return c.toast('En çok 12 düzeltici eklenebilir.'); const n = newNode(next('Düzeltici')); n.mask = c.maskId() || null; const i = sel ? a.findIndex(x => x.id === sel) + 1 : a.length; a.splice(i || a.length, 0, n); sel = n.id; c.pickMask(null, true); c.commit(n.name + ' eklendi'); setPal('wheels', true); $('#nodes [aria-current=true]')?.scrollIntoView({ block: 'nearest' }); }
  const grid = (...k) => el('div', { className: 'gn' }, ...k);

  const BEND = [['hh', 'Ton / Ton'], ['hs', 'Ton / Doygunluk'], ['hl', 'Ton / Parlaklık'], ['ls', 'Işık / Doygunluk'], ['ss', 'Doygunluk / Doygunluk']];
  function pBend(b) {
    const drop = attr(el('button', { className: 'ic', innerHTML: c.icon('M19 5a2.8 2.8 0 00-4 0l-2 2-1-1-2 2 6 6 2-2-1-1 2-2a2.8 2.8 0 000-4zM11 9l-6 6v4h4l6-6'), title: 'Fotoğraftan al: bir renge tıkla, eğride o tona nokta eklensin', onclick: () => c.setPick(c.picking() === 'bend' ? null : 'bend') }), { 'aria-label': 'Fotoğraftan al', 'aria-pressed': c.picking() === 'bend' }), P0 = () => (T().hc?.[bend] || [])[pt], cap = bend[0] === 'h' ? 360 : 100;
    b.append(row(...BEND.map(([k, t]) => btn(t, () => { bend = k; pt = -1; c.build(); }, bend === k)))); b.prepend(el('div', { className: 'rw hd' }, el('h3', { textContent: 'Renk eğrileri' }), el('span', { className: 'gap' }), num('Nokta girişi', () => Math.round((P0()?.[0] || 0) * cap), v => { const p = T().hc[bend]; if (P0()) p[pt][0] = clamp(v / cap, pt ? p[pt - 1][0] + .01 : 0, pt < p.length - 1 ? p[pt + 1][0] - .01 : .999); }, { min: 0, max: cap, short: bend[0] === 'h' ? 'Ton' : 'Giriş', cls: 'io2', after: () => drawBend() }), num('Nokta çıkışı', () => Math.round(((P0()?.[1] ?? .5) - .5) * 200), v => { if (P0()) P0()[1] = v / 200 + .5; }, { short: 'Çıkış', cls: 'io2', after: () => drawBend() }), drop));
    const v = bendEl = attr(el('canvas', { className: 'bend' }), { 'aria-label': 'Renk eğrisi' }); b.append(v, hint('Tıkla: nokta ekle. Çift tıkla: noktayı sil. Orta çizgi değişiklik yok demektir.'));
    const pts = () => (T().hc ||= look().hc)[bend], at = e => { const r = v.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, .999), clamp(1 - (e.clientY - r.top) / r.height, 0, 1)]; }, near = e => { const r = v.getBoundingClientRect(), [x, y] = at(e); let bi = -1, bd = 13; pts().forEach((p, i) => { const d = Math.hypot((p[0] - x) * r.width, (p[1] - y) * r.height); if (d < bd) { bd = d; bi = i; } }); return bi; }; let on = false;
    v.onpointerdown = e => { v.setPointerCapture(e.pointerId); on = true; hot = near(e); if (hot < 0 && pts().length < 14) { const p = at(e); if (!pts().length) for (let i = 0; i < 6; i++) { const x = i / 6 + .02; if (Math.abs(x - p[0]) > .07) pts().push([x, .5]); } pts().push(p); pts().sort((a, b) => a[0] - b[0]); hot = pts().indexOf(p); } pt = hot; v.onpointermove(e); c.refresh(); };
    v.onpointermove = e => { if (!on || hot < 0) return; const p = pts(), [x, y] = at(e); p[hot] = [clamp(x, hot ? p[hot - 1][0] + .01 : 0, hot < p.length - 1 ? p[hot + 1][0] - .01 : .999), y]; live(); drawBend(); };
    v.onpointerup = v.onpointercancel = () => { if (on) { on = false; hot = -1; c.commit(BEND.find(b => b[0] === bend)[1] + (pts()[pt] ? ` ${fmt(Math.round((pts()[pt][1] - .5) * 200), 0)}` : '')); c.refresh(); } }; v.ondblclick = e => { const i = near(e); if (i >= 0) { pt = -1; pts().splice(i, 1); if (pts().every(p => Math.abs(p[1] - .5) < .004)) pts().length = 0; } c.touch(); drawBend(); c.commit('Renk eğrisi'); };
    c.watch(drawBend);
  }
  const hueCol = (h, L = .72, C = .13) => `oklch(${L} ${C} ${h})`;
  function drawBend() {
    if (!bendEl?.isConnected) return; const [g, w, h] = c.ctx2(bendEl), hue = bend[0] === 'h', f = bendFn(T().hc?.[bend], hue); g.fillStyle = '#151515'; g.fillRect(0, 0, w, h);
    if (hue) for (let x = 0; x < w; x += 3) { const a = x / w * 360; const k = g.createLinearGradient(0, 0, 0, h); if (bend === 'hh') { k.addColorStop(0, hueCol(a + 50, .5, .11)); k.addColorStop(.5, hueCol(a, .5, .11)); k.addColorStop(1, hueCol(a - 50, .5, .11)); } else if (bend === 'hs') { k.addColorStop(0, hueCol(a, .5, .17)); k.addColorStop(1, hueCol(a, .5, 0)); } else { k.addColorStop(0, hueCol(a, .72, .1)); k.addColorStop(1, hueCol(a, .16, .05)); } g.fillStyle = k; g.fillRect(x, 0, 3, h); }
    else { const k = g.createLinearGradient(0, 0, w, 0); if (bend === 'ls') { k.addColorStop(0, '#0c0c0c'); k.addColorStop(1, '#8a8a8a'); } else { k.addColorStop(0, '#4a4a4a'); k.addColorStop(1, '#8a4038'); } g.fillStyle = k; g.fillRect(0, 0, w, h); }
    g.fillStyle = '#0006'; g.fillRect(0, 0, w, h); const H = spread(); g.fillStyle = '#ffffff38'; g.beginPath(); g.moveTo(0, h); H.forEach((v, i) => g.lineTo(i / (H.length - 1) * w, h - v * h * .8)); g.lineTo(w, h); g.fill(); g.strokeStyle = '#fff5'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); for (let i = 1; i < 6; i++) { g.moveTo(w * i / 6, 0); g.lineTo(w * i / 6, h); } g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); for (let x = 0; x <= w; x += 2) g.lineTo(x, h - f(Math.min(.999, x / w)) * h); g.stroke(); (T().hc?.[bend] || []).forEach(([x, y], i) => { g.beginPath(); g.arc(x * w, h - y * h, 5, 0, 7); g.fillStyle = i === hot || i === pt ? '#8dffcf' : '#fff'; g.fill(); g.strokeStyle = '#000'; g.stroke(); });
  }
  // Eğrinin ardındaki dağılım: fotoğrafta o ton, ışık ya da doygunluktan ne kadar var.
  let sp = null; function spread() {
    const [px] = c.px(), kind = bend[0]; if (!px) return []; if (sp?.px === px && sp.kind === kind) return sp.h; const n = 73, h = new Float32Array(n), st = Math.max(4, Math.floor(px.length / 4 / 5000) * 4);
    for (let i = 0; i < px.length; i += st) { const k = c.lab([px[i], px[i + 1], px[i + 2]]); if (kind === 'h') h[Math.round(k.h / 5) % 72] += k.C; else h[Math.round(clamp(kind === 'l' ? k.L : k.C / .32, 0, 1) * 72)]++; } if (kind === 'h') h[72] = h[0];
    const s = h.map((v, i) => (v * 2 + (h[i - 1] ?? v) + (h[i + 1] ?? v)) / 4), m = Math.max(...s) || 1; sp = { px, kind, h: [...s].map(v => Math.sqrt(v / m)) }; return sp.h;
  }
  // Fotoğraftan alınan renk: seçilen ton oynasın, komşuları yerinde kalsın diye iki çapa eklenir.
  function bendAt([h, s, l]) { const x = bend[0] === 'h' ? h / 360 : bend[0] === 'l' ? l : s, p = (T().hc ||= look().hc)[bend]; for (const d of [-.09, 0, .09]) { const q = bend[0] === 'h' ? (x + d + 1) % 1 : clamp(x + d, 0, .999); if (!p.some(k => Math.abs(k[0] - q) < .03)) p.push([q, bendFn(p, bend[0] === 'h')(q)]); } p.sort((a, b) => a[0] - b[0]); pt = p.reduce((b, k, i) => Math.abs(k[0] - x) < Math.abs(p[b][0] - x) ? i : b, 0); c.setPick(null); c.commit(BEND.find(b => b[0] === bend)[1] + ', nokta'); c.build(); }

  /* Maskeler */
  function pMasks(h) {
    const e = E(), m = c.mask(), own = m?.own && (e.nodes || []).find(n => n.id === m.own); if (m) sel = own ? own.id : null; const list = el('div', { className: 'ml' }, ...e.masks.map((k, i) => { const im = el('img', { alt: '' }); c.matteThumb(k, im); return el('div', { className: 'mr' }, attr(el('button', { className: 'mi' + (k.off ? ' off' : ''), onclick: () => c.pickMask(k.id) }, im, el('span', { textContent: c.maskName(k, i) })), { 'aria-pressed': k.id === c.maskId() }), attr(el('button', { className: 'ic', textContent: '×', title: 'Maskeyi sil', onclick: () => c.delMask(k.id) }), { 'aria-label': c.maskName(k, i) + ' maskesini sil' })); }));
    const pend = c.pending(); h.append(col('Alan ekle', el('div', { className: 'g2' }, ...[['brush', 'Fırça'], ['radial', 'Radyal'], ['linear', 'Doğrusal'], ['key', 'Renk seç'], ['touch', 'Nesne seç'], ['subject', 'Konu']].map(([k, t]) => btn(t, () => c.addMask(k), pend === k))), e.masks.length ? list : hint('Ayarı yalnız seçtiğin alana uygular. Nesne seç ve Konu yapay zekâyla çalışır.'), ...(pend ? [hint({ linear: 'Etkinin başlayacağı yerden biteceği yere sürükle.', radial: 'Merkezden dışa sürükle.', key: 'Fotoğrafta ayırmak istediğin rengin üstünde sürükle.', touch: 'Fotoğrafta seçmek istediğin nesneye tıkla.' }[pend] || '')] : [])));
    if (!m) { h.append(col('', el('p', { className: 'big', textContent: e.masks.length ? 'Düzenlemek için listeden bir maske seç.' : 'Henüz maske yok.' }))); return; }
    const M = (t, k, o = {}) => num(t, () => c.mask()?.[k], v => c.mask()[k] = v, o), key = m.key, KK = (t, k, o) => num(t, () => c.mask()?.key?.[k], v => c.mask().key[k] = v, o), shape = [];
    const br = m.type === 'brush' || c.brush.on; if (m.type === 'brush' || m.type === 'ai') { if (m.type === 'ai' && m.mat !== 'depth') shape.push(row(btn('Nesne ekle', () => c.setPending('touch+'), pend === 'touch+'), btn('Nesne çıkar', () => c.setPending('touch-'), pend === 'touch-'))); if (m.mat !== 'depth') shape.push(row(...(m.type === 'ai' ? [btn('Fırçayla düzelt', () => { c.brush.on = !c.brush.on; c.build(); }, c.brush.on)] : []), ...(br ? [btn('Boya', () => { c.brush.erase = false; c.build(); }, !c.brush.erase), btn('Silgi', () => { c.brush.erase = true; c.build(); }, c.brush.erase)] : [])), ...(br ? [grid(num('Fırça boyu', () => c.brush.r, v => c.brush.r = v, { min: .5, max: 30, step: .5, dec: 1, def: 6, local: true }), num('Fırça yumuşaklığı', () => c.brush.soft, v => c.brush.soft = v, { min: 0, def: 60, local: true }))] : [])); }
    if (m.mat === 'depth') shape.push(grid(M('Uzak sınır', 'd0', { min: 0 }), M('Yakın sınır', 'd1', { min: 0, def: 100 }), M('Geçiş', 'ds', { min: 1, def: 15 })), hint('0 en uzak, 100 en yakın.'));
    if (m.type === 'ai' && m.mat !== 'depth') shape.push(grid(M('Kenar yumuşatma', 'fe', { min: 0 }), M('Kenar kaydırma', 'ed')));
    if (m.type === 'radial') shape.push(grid(M('Kenar yumuşaklığı', 'fea', { min: 0, def: 50 })));
    if (key) shape.push(row(btn('Yeniden seç', () => c.setPending('key'), pend === 'key'), btn('Ekle', () => c.setPending('key+'), pend === 'key+'), ...(m.type === 'key' ? [] : [btn('Rengi kaldır', () => { delete m.key; c.touch(); c.commit('Renk sınırı kaldırıldı'); c.build(); })])), hueBar(() => c.mask()?.key), grid(KK('Ton', 'h', { min: 0, max: 360 }), KK('Ton genişliği', 'w', { min: 2, max: 180, def: 25 }), KK('En az doygunluk', 's0', { min: 0 }), KK('En çok doygunluk', 's1', { min: 0, def: 100 }), KK('Geçiş yumuşaklığı', 'so', { min: 0, def: 25 })));
    else shape.push(row(btn('Renkle daralt', () => c.setPending('key'), pend === 'key', { title: 'Bu alanın içinde yalnız seçtiğin rengi tut' })));
    shape.push(grid(M('En koyu', 'lo', { min: 0 }), M('En açık', 'hi2', { min: 0, def: 100 }), M('Güç', 'op', { min: 0, def: 100 })));
    const a = col(c.maskName(m), row(el('span', { className: 'seg' }, btn('Kapalı', () => c.setShow(-1), c.showM() < 0), btn('Kırmızı', () => c.setShow(0), c.showM() === 0), btn('Vurgu', () => c.setShow(1), c.showM() === 1), btn('Maske', () => c.setShow(2), c.showM() === 2)), btn('Ters', () => { m.inv = !m.inv; c.touch(); c.commit('Maske ters'); c.build(); }, m.inv)), ...shape);
    if (own) { const w = col(own.name + ' düğümünün ayarı', el('div', { className: 'mg' }, primWheel('Gain', 'gain', .5, -.8, 1, 1), el('div', {}, grid(N('Pozlama', 'exp', { min: -4, max: 4, step: .05 }), N('Kontrast', 'con'), N('Sıcaklık', 'temp'), N('Ton', 'tint'), N('Doygunluk', 'sat'), N('Düğüm gücü', 'op', { min: 0, def: 100 })), btn('Bütün çarkları aç', () => { c.pickMask(null, true); setPal('wheels', true); })))); w.classList.add('wide2', 'og'); h.append(a, w); return; }
    const cw = wheel('Renk', { pol: () => { const k = c.mask()?.col || [0, 0]; return [k[0], k[1] / 100]; }, setPol: (x, r) => c.mask().col = [Math.round(x), +(r * 100).toFixed(1)], y: () => c.mask()?.exp || 0, setY: v => c.mask().exp = +(+v).toFixed(2), min: -4, max: 4, nums: [M('Pozlama', 'exp', { min: -4, max: 4, step: .05 })] });
    const w = col('Bu alandaki ayar', el('div', { className: 'mg' }, cw, grid(M('Kontrast', 'con'), M('Parlak alanlar', 'hi', { short: 'Parlaklar' }), M('Gölgeler', 'sh'), M('Sıcaklık', 'temp'), M('Ton', 'tint'), M('Doygunluk', 'sat'), M('Doku', 'tex'), M('Netlik', 'cla'), M('Pus giderme', 'deh', { short: 'Pus' })))); w.classList.add('wide2'); h.append(a, w);
  }
  function hueBar(key) { const b = el('i'), d = el('div', { className: 'hb' }, b), show = () => { const k = key(); if (!k) return; b.style.left = (k.h - k.w) / 3.6 + '%'; b.style.width = k.w * 2 / 3.6 + '%'; }; c.watch(show); show(); return d; }

  /* Yapay zekâ */
  function pAI(h) {
    const pend = c.pending(), mk = (k, t, d) => btn(t, () => c.addMask(k), undefined, { title: d });
    h.append(col('Alan seç', attr(btn('Nesneye tıklayarak seç', () => c.addMask('touch'), pend === 'touch', { cls: 'wide' }), {}), el('div', { className: 'g2 g4' }, mk('subject', 'Konu', 'Karenin ana konusu'), mk('sky', 'Gökyüzü', 'Gökyüzünü ayırır'), mk('person', 'Kişi', 'Kişinin tamamı'), mk('skin', 'Cilt', 'Yüz ve ten'), mk('hair', 'Saç', 'Saç'), mk('clothes', 'Giysi', 'Giysi'), mk('depth', 'Derinlik', 'Uzak ve yakın aralığını seç')), hint(pend === 'touch' ? 'Fotoğrafta seçmek istediğin nesneye tıkla.' : 'Her seçim ayrı bir maske olur; fırçayla düzeltebilirsin. Modeller tarayıcında çalışır, fotoğraf cihazından çıkmaz.')),
      col('Renk eşleme', el('p', { textContent: 'Bir referans karenin renk ve kontrastını bu fotoğrafa taşır. Sonucu Lift, Gamma ve Gain çarklarına yazar.' }), el('div', { className: 'refs' }, ...c.photos().filter(p => p !== c.cur()).slice(0, 8).map(p => attr(el('button', { title: p.name, onclick: () => c.match(p) }, el('img', { src: p.thumb || '', alt: '' })), { 'aria-label': p.name + ' karesine eşle' }))), btn('Bilgisayardan referans seç', c.matchFile, undefined, { cls: 'wide' }), c.matched() ? num('Eşleme gücü', () => c.matched()?.v, v => c.matchMix(v), { min: 0, max: 100, def: 100 }) : hint('Kanal dağılımlarını karşılaştırır; model kullanmaz.')));
  }

  /* Düğümler */
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', PLAIN = (n => JSON.stringify([n.prim, n.curve, n.hc]))(newNode('')); let nodeT = 0, thumbs = {}, at = 'prim';
  function nodes() {
    const n = $('#nodes'), cur = c.cur(); if (!cur || !c.src()) { n.replaceChildren(el('h2', { textContent: 'Düğümler' })); return; } if (sel && !node()) { lost = sel; sel = null; } else if (!sel && lost && ['wheels', 'curves'].includes(pal) && (E().nodes || []).some(n => n.id === lost)) { sel = lost; lost = null; return build(); }
    const e = E(), item = (id, i, name, on, o) => { const im = el('img', { alt: '', src: thumbs[id] || BLANK }); im.dataset.n = id; const b = attr(el('button', { className: 'nb', onclick: o.go }, im, el('span', {}, el('em', { textContent: i }), name, o.dot ? el('u') : '', o.sm ? el('small', { textContent: o.sm }) : '')), { 'aria-current': !!o.cur }), t = attr(el('button', { className: 'nt', title: on ? 'Kapat' : 'Aç', onclick: o.flip }), { role: 'switch', 'aria-checked': on, 'aria-label': name + ' düğümü' }); return el('div', { className: 'nd' + (on ? '' : ' off') + (o.sub ? ' sub' : '') + (o.own ? ' own' : '') + (o.idle && !o.cur ? ' idle' : '') }, b, t); };
    let abc = 0; const maskItem = (m, j = e.masks.indexOf(m)) => item('m' + m.id, String.fromCharCode(97 + abc++), c.maskName(m, j, true), !m.off, { sub: 1, dot: ADJ.some(k => m[k]) || m.col?.[1], cur: m.id === c.maskId(), go: () => { sel = m.own || null; c.pickMask(m.id, true); setPal('mask'); }, flip: () => { m.off = !m.off; c.touch(); c.commit('Maske ' + (m.off ? 'kapatıldı' : 'açıldı')); nodes(); } });
    const list = [], off = e.off ||= {}; let i = 0;
    for (const [id, name, p] of chainOf(e)) {
      list.push(item(id, ++i, name, !off[id], { sm: id === 'look' && e.lk ? e.lk.name || 'Kayıtlı görünüm' : id === 'lut' && e.lut?.id ? c.luts().find(l => l.id === e.lut.id)?.name || 'Eksik LUT' : '', dot: changed(e, id), idle: !changed(e, id) && !off[id], cur: at === 'lut' || at === 'look' ? id === at && !c.maskId() && !sel : p === pal && (p === 'wheels' ? log ? id === 'log' : id === (at === 'light' ? 'light' : 'prim') : p !== 'detail' || id === (at === 'detail' ? 'detail' : 'fx')) && !c.maskId() && !sel, go: () => { at = id; sel = null; c.pickMask(null, true); if (id === 'lut' || id === 'look') { left = id === 'lut' ? 'lut' : 'looks'; store.set('left', left); build(); } else { if (p === 'wheels') { log = id === 'log'; store.set('log', log); } setPal(p); } }, flip: () => { off[id] = !off[id]; c.touch(); c.commit(`${name} ${off[id] ? 'kapatıldı' : 'açıldı'}`); nodes(); } }));
      if (id === 'light') e.masks.forEach((m, j) => (e.nodes || []).some(n => n.id === m.own) || list.push(maskItem(m, j)));
    }
    (e.nodes || []).forEach((k, j) => { const m = k.mask && e.masks.findIndex(x => x.id === k.mask), d = item(k.id, ++i, k.name, !k.off, { own: 1, dot: k.exp || k.con || k.temp || k.tint || k.sat || JSON.stringify([k.prim, k.curve, k.hc]) !== PLAIN, cur: k.id === sel && !c.maskId(), go: () => { sel = k.id; c.pickMask(null, true); setPal(pal === 'curves' ? pal : 'wheels', true); }, flip: () => { k.off = !k.off; c.touch(); c.commit(`${k.name} ${k.off ? 'kapatıldı' : 'açıldı'}`); nodes(); } });
      if (k.mask) d.querySelector('.nb span').append(el('small', { textContent: m >= 0 ? c.maskName(e.masks[m], m) : 'Maske silinmiş' })); const b = d.firstChild; b.title = 'Sürükle: sırasını değiştir'; b.draggable = true; b.ondragstart = ev => { ev.dataTransfer.setData('text/x-dugum', k.id); ev.dataTransfer.effectAllowed = 'move'; }; d.ondragover = ev => { if ([...ev.dataTransfer.types].includes('text/x-dugum')) { ev.preventDefault(); d.classList.add('into'); } }; d.ondragleave = () => d.classList.remove('into'); d.ondrop = ev => { const x = E().nodes.find(y => y.id === ev.dataTransfer.getData('text/x-dugum')); if (!x) return; ev.preventDefault(); ev.stopPropagation(); shift(x, j - E().nodes.indexOf(x)); }; list.push(d); const o = e.masks.find(x => x.own === k.id); if (o) list.push(maskItem(o)); });
    const top = n.scrollTop, plus = attr(el('button', { className: 'ic', innerHTML: c.icon('M12 5v14M5 12h14'), title: 'Düzeltici düğüm ekle', onclick: addNode }), { 'aria-label': 'Düzeltici düğüm ekle' }); n.replaceChildren(el('h2', {}, 'Düğümler', plus), el('div', { className: 'chain' }, el('p', { className: 'io', textContent: 'Kaynak' + (cur.raw && !cur.tif ? ', RAW 16 bit' : cur.tif ? ', TIFF' : '') }), ...list, el('p', { className: 'io', textContent: 'Çıkış' }))); n.scrollTop = top; clearTimeout(nodeT); nodeT = setTimeout(paint, 450);
  }
  // Her düğümün küçük resmi, zincirin o noktaya kadarki sonucudur.
  function paint() {
    if (!c.active() || !c.cur() || !c.tiny() || c.dragging()) return; const cur = c.cur(), e = E(), ids = chainOf(E()).map(n => n[0]), jobs = [];
    ids.forEach((id, i) => jobs.push(() => { const off = { ...e.off }; ids.slice(i + 1).forEach(k => off[k] = true); thumbs[id] = c.small({ ...e, off, nodes: [] }, 96); set(id); })); (e.nodes || []).forEach((n, i) => jobs.push(() => { thumbs[n.id] = c.small({ ...e, nodes: e.nodes.slice(0, i + 1) }, 96); set(n.id); })); e.masks.forEach(m => jobs.push(() => { thumbs['m' + m.id] = c.matteURL(m, 96); set('m' + m.id); }));
    const set = id => { const im = $(`#nodes img[data-n="${id}"]`); if (im) im.src = thumbs[id]; }, run = () => { if (cur !== c.cur() || c.dragging()) return; const j = jobs.shift(); if (j) { j(); requestAnimationFrame(run); } }; run();
  }

  /* Sol kitaplık */
  const LEFT = [['photo', 'Kareler'], ['looks', 'Görünüm'], ['still', 'Galeri'], ['lut', 'LUT'], ['hist', 'Geçmiş']];
  function library() {
    $('#ltabs').replaceChildren(...LEFT.map(([k, t]) => btn(t, () => { left = k; store.set('left', k); library(); }, left === k))); const b = $('#lbody'); $('#film').hidden = left !== 'photo' || !c.photos().length; b.querySelector('.lc')?.remove(); if (!c.cur() || !c.src()) return; if (left === 'photo') { b.append(el('div', { className: 'lc meta' }, el('dl', {}, ...c.meta().flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])))); return; } const h = el('div', { className: 'lc' }); b.append(h);
    if (left === 'looks') { if (E().lk) h.append(el('div', { className: 'lkm' }, num('Görünüm gücü', () => E().lk?.mix, v => { if (E().lk) E().lk.mix = v; }, { min: 0, max: 150, def: 100, short: (E().lk.name || 'Kayıtlı görünüm') + ' gücü' }), btn('Görünümü kaldır', () => { E().lk = null; done('Görünüm kaldırıldı'); }, undefined, { cls: 'wide' }))); c.pLooks(h); } else if (left === 'hist') c.pHist(h); else if (left === 'still') pStills(h); else pLut(h);
  }
  function pStills(h) {
    const st = store.get('stills', []), ref = c.ref(); h.append(btn('Bu dereceyi galeriye al', () => { const s = [{ id: Date.now(), name: 'Kare ' + ((st[0]?.no || 0) + 1), no: (st[0]?.no || 0) + 1, v: gradeOf(E()), pid: c.cur().id, full: clone(E()), img: c.small({ ...E(), masks: [] }, 200) }, ...st].slice(0, 24); store.set('stills', s); library(); c.toast('Galeriye alındı.'); }, undefined, { cls: 'wide' }));
    if (!st.length) h.append(hint('Beğendiğin dereceyi burada sakla. Sonra başka karelere uygula ya da bölünmüş ekranda karşılaştır.'));
    for (const s of st) h.append(el('div', { className: 'st' + (ref?.id === s.id ? ' on' : '') }, el('img', { src: s.img, alt: '' }), el('b', { textContent: s.name }), el('div', { className: 'rw' }, btn('Uygula', () => { const own = (E().nodes || []).filter(n => n.mask); c.cur().edit = { ...E(), lk: null, ...clone(s.v), nodes: [...clone(s.v.nodes || []), ...own] }; c.touch(); c.commit(s.name); c.build(); }), btn('Derece', () => c.setRef(ref?.id === s.id && !ref.frame ? null : s), ref?.id === s.id && !ref.frame, { title: 'Bu karede: kayıtlı derece ile şimdiki derece' }), btn('Kare', async () => { if (ref?.id === s.id && ref.frame) return c.setRef(null); const frame = await c.frame(s).catch(() => null) || s.img; c.setRef({ ...s, frame }); }, ref?.id === s.id && !!ref.frame, { title: 'Kayıtlı kare ile bu kareyi yan yana karşılaştır' })), btn('×', () => { store.set('stills', st.filter(x => x !== s)); if (ref?.id === s.id) c.setRef(null); library(); }, undefined, { cls: 'x', title: 'Galeriden sil' })));
  }
  function pLut(h) {
    const L = c.luts(), e = E(); e.lut ||= { id: '', mix: 100 }; h.append(btn('.cube dosyası yükle', c.lutFile, undefined, { cls: 'wide' }), btn('Bu dereceyi .cube olarak indir', c.lutSave, undefined, { cls: 'wide' }));
    if (e.lut.id) h.append(num('LUT gücü', () => E().lut.mix, v => E().lut.mix = v, { min: 0, def: 100 }));
    h.append(el('div', { className: 'list' }, attr(el('button', { className: 'g', textContent: 'LUT yok', onclick: () => { e.lut = { id: '', mix: 100 }; c.touch(); c.commit('LUT kaldırıldı'); build(); } }), { 'aria-pressed': !e.lut.id }), ...L.map(l => el('div', {}, attr(el('button', { className: 'g', textContent: l.name, title: `${l.name}, ${l.n}³`, onclick: () => { E().lut = { id: l.id, mix: E().lut.mix || 100 }; c.touch(); c.commit('LUT: ' + l.name); build(); } }), { 'aria-pressed': e.lut.id === l.id }), attr(el('button', { className: 'ic', textContent: '×', onclick: () => c.lutDel(l.id) }), { 'aria-label': l.name + ' LUT’unu sil' })))), hint('İndirilen .cube, Resolve, Premiere ve Photoshop’ta açılır. Maske, netlik ve gren LUT’a girmez.'));
  }

  function setPal(p, keep) { pal = p; if (!keep && !['wheels', 'curves', 'mask', 'ai'].includes(p)) sel = null; store.set('pal', p); const t = { crop: 'crop', heal: 'heal', mask: 'mask', ai: 'mask', light: 'light' }[p] || 'edit'; if (!c.setTool(t)) build(true); }
  function build(all) {
    if (!c.active()) return; if (all) return c.build(); tools.length = 0; bendEl = null;
    $('#ptabs').replaceChildren(...PALS.map(([k, t]) => btn(t, () => { at = ''; const nm = k === 'mask' && node()?.mask; if (nm && e0().masks.some(m => m.id === nm && m.own)) c.pickMask(nm, true); else if (k !== 'mask') c.pickMask(null, true); setPal(k); }, pal === k)), el('span', { className: 'gap' })); const h = $('#deckc'), x = h.scrollLeft, tops = [...h.children].map(k => k.scrollTop), same = h.dataset.p === pal; h.dataset.p = pal; h.replaceChildren();
    if (c.cur() && c.src()) { P[pal](h); $('#ptabs').append(...tools); if (same) { h.scrollLeft = x; [...h.children].forEach((k, i) => k.scrollTop = tops[i] || 0); } c.redraw(); } else h.append(el('p', { className: 'big', textContent: c.cur() ? 'Fotoğraf açılıyor.' : 'Başlamak için bir fotoğraf ekle.' }));
    $('#stabs').replaceChildren(...SCOPES.map(([k, t]) => btn(t, () => { scope = k; store.set('scope', k); build(); scopes(); }, scope === k)), el('span', { className: 'gap' }), ...(scope === 'wave' ? [btn(luma ? 'Işık' : 'RGB', () => { luma = !luma; store.set('luma', luma); build(); }, undefined, { cls: 'mini', title: 'Dalgada yalnız ışığı ya da üç kanalı göster' })] : []), ...(scope !== 'histo' ? [num('İz parlaklığı', () => trace, v => trace = v, { min: 30, max: 200, step: 5, def: 100, short: 'İz', local: true, cls: 'io2', after: () => { store.set('trace', trace); scopes(); } })] : [])); nodes(); library(); drawBend(); scopes();
  }
  const prims = () => [primWheel('Lift', 'lift', .22, -.3, .3), primWheel('Gamma', 'gamma', .5, -1, 1), primWheel('Gain', 'gain', .5, -.8, 1, 1), primWheel('Offset', 'off', .18, -.3, .3)];
  const scopes = () => { drawBend(); const [px, bins] = c.px(); drawScope($('#scv'), scope, c.cur() ? px : null, bins, { gain: trace / 100, luma }); };
  /* Palet yüksekliği */
  const grip = $('#grip'), H0 = () => store.get('ph', 0), size = v => { if (v) document.body.style.setProperty('--ph', clamp(v, 250, Math.max(260, innerHeight * .6)) + 'px'); else document.body.style.removeProperty('--ph'); store.set('ph', v); drawBend(); c.redraw(); scopes(); }; if (H0()) size(H0());
  let g0 = null; grip.onpointerdown = e => { grip.setPointerCapture(e.pointerId); g0 = { y: e.clientY, h: $('#deck2').offsetHeight }; }; grip.onpointermove = e => { if (g0) size(g0.h + g0.y - e.clientY); }; grip.onpointerup = grip.onpointercancel = () => g0 = null; grip.ondblclick = () => size(0); grip.onkeydown = e => { const d = { ArrowUp: 16, ArrowDown: -16 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); size($('#deck2').offsetHeight + d); } };
  return { build, node, bind, wheelsIn, prims, nodes, library, scopes, setPal, bendAt, drawBend, pal: () => pal, fromTool: t => { if (t === 'edit') { if (['crop', 'heal', 'mask', 'ai', 'light'].includes(pal)) pal = 'wheels'; } else if (t === 'mask') { if (pal !== 'ai') pal = 'mask'; } else if (t === 'crop' || t === 'heal' || t === 'light') pal = t; store.set('pal', pal); }, left: k => { left = k; store.set('left', k); library(); } };
}
