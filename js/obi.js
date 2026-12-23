// Obi: diyafram gözlü yardımcı. Çizimi, ruh hâlleri ve ışık ölçümü burada; ne zaman konuşacağına app.js karar verir.
const N = 7, R = 66, at = (a, r) => `${(150 + Math.cos(a) * r).toFixed(1)} ${(150 + Math.sin(a) * r).toFixed(1)}`;
const blade = (i, open) => { const a = i * Math.PI * 2 / N, b = a + Math.PI * 2 / N, r = R * open; return `M${at(a, R + 8)}A${R + 8} ${R + 8} 0 0 1 ${at(b, R + 8)}L${at(b + .9, r)}L${at(a + .9, r)}Z`; };
const SVG = `<svg viewBox="0 0 300 330" aria-hidden="true"><defs><radialGradient id="obA" cx=".36" cy=".25" r=".9"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#d7fff0"/><stop offset="1" stop-color="#6fc3ae"/></radialGradient><clipPath id="obC"><circle cx="150" cy="150" r="72"/></clipPath></defs>
<g class="flame"><path class="glow" d="M126 262h48l-24 62z" opacity=".55"/><path d="M136 262h28l-14 36z" fill="#fff"/></g>
<path d="M150 38V14" stroke="#6fc3ae" stroke-width="7"/><circle class="glow" cx="150" cy="12" r="11"/>
<g fill="#ff5c9e"><path d="M42 104Q4 116 10 160Q34 176 46 176z"/><path d="M258 104Q296 116 290 160Q266 176 254 176z"/></g>
<circle cx="150" cy="150" r="116" fill="url(#obA)"/><path d="M58 222a116 116 0 00184 0q-92 42-184 0z" fill="#4fae98" opacity=".5"/>
<rect x="126" y="252" width="48" height="16" rx="8" fill="#0d4a44"/><circle cx="150" cy="150" r="84" fill="#04211f"/><circle class="glow" cx="150" cy="150" r="72"/><circle cx="150" cy="150" r="20" fill="#fff" opacity=".6"/>
<g clip-path="url(#obC)"><g class="iris">${Array.from({ length: N }, (_, i) => `<path fill="${i % 2 ? '#0d4a44' : '#125d54'}" stroke="#04211f" stroke-width="2"/>`).join('')}</g>
<path class="lid warn" d="M82 128L150 112L218 92V60H82z"/><path class="lid done" d="M70 172q80-46 160 0v60H70z"/><rect class="lid blink" x="70" y="70" width="160" height="160"/></g>
<circle cx="150" cy="150" r="78" fill="none" stroke="#8dffcf" stroke-width="3" stroke-dasharray="3 9"/><g class="eye"><circle cx="124" cy="118" r="13" fill="#fff"/><circle cx="180" cy="178" r="6" fill="#fff" opacity=".8"/></g>
<path class="star" d="M262 44l6 18 18 6-18 6-6 18-6-18-18-6 18-6zM34 30l4 12 12 4-12 4-4 12-4-12-12-4 12-4z" fill="#ffe27a"/></svg>`;

export function createObi(host) {
  host.innerHTML = SVG; const blades = [...host.querySelectorAll('.iris path')], calm = matchMedia('(prefers-reduced-motion:reduce)');
  let open = .5, goal = .5, raf = 0;
  const put = () => blades.forEach((b, i) => b.setAttribute('d', blade(i, open)));
  const step = () => { raf = 0; open += (goal - open) * (calm.matches ? 1 : .2); if (Math.abs(goal - open) < .004) open = goal; else raf = requestAnimationFrame(step); put(); };
  let light = .5, state = 'idle';
  const aim = () => { goal = { work: .14, warn: .26, done: .66 }[state] ?? light; raf ||= requestAnimationFrame(step); };
  put();
  return {
    state(s) { if (s !== state) { state = host.dataset.state = s; aim(); } },
    // Gerçek diyafram gibi: kare aydınlıksa kısılır, karanlıksa açılır.
    light(mean) { light = .72 - .5 * Math.min(1, Math.max(0, mean)); aim(); },
  };
}

/* ---------- ışık ölçümü ---------- */
const burnt = (d, i) => Math.max(d[i], d[i + 1], d[i + 2]) >= 254 && .2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2] >= 210;
const black = (d, i) => Math.max(d[i], d[i + 1], d[i + 2]) <= 2;
export const share = (d, kind) => { const f = kind === 'hi' ? burnt : black; let n = 0; for (let i = 0; i < d.length; i += 4) if (f(d, i)) n++; return n / (d.length / 4); };
// En yoğun kayıp bölgesinin fotoğraf içindeki yeri: [x, y, genişlik, yükseklik], 0–1.
export function where(d, w, h, kind) {
  const f = kind === 'hi' ? burnt : black, X = 24, Y = 16, c = new Float32Array(X * Y);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (f(d, (y * w + x) * 4)) c[Math.floor(y * Y / h) * X + Math.floor(x * X / w)]++;
  let s = 0; c.forEach((v, i) => { if (v > c[s]) s = i; }); const lim = c[s] * .3, seen = new Set([s]), q = [s]; let x0 = X, y0 = Y, x1 = 0, y1 = 0;
  while (q.length) { const i = q.pop(), x = i % X, y = Math.floor(i / X); x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
    for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { const j = b * X + a; if (a >= 0 && b >= 0 && a < X && b < Y && !seen.has(j) && c[j] > lim) { seen.add(j); q.push(j); } } }
  return [x0 / X, y0 / Y, (x1 - x0) / X, (y1 - y0) / Y];
}
function best(shot, list, kind, now, ok) {
  let b = null; for (const fix of list) { const left = share(shot(fix), kind); if (left < ok) return { fix, left }; if (left < now * .45 && left < (b?.left ?? 1) * .8) b = { fix, left }; } return b;
}
/* Öneri: her adayı küçük karede gerçekten işler. Kaybı bitiren ilk değeri, o yoksa yarıdan aza indiren en iyi değeri döndürür.
   left: öneri uygulanınca kalan kayıp.
   shot(değişiklik) işlenmiş pikselleri, base ise ayarsız kareyi verir. raw değilse baştan yanmış alan geri gelmez. */
export function advise(shot, edit, base, raw, mute) {
  const now = shot({}), hi = share(now, 'hi');
  if (hi > .008 && !mute?.hi) {
    if (!raw && share(base, 'hi') > hi * .6) return { kind: 'hi', share: hi, fix: null };
    const v = []; for (let x = Math.ceil(edit.hi / 10) * 10 - 10; x >= -100; x -= 10) v.push({ hi: x });
    return { kind: 'hi', share: hi, fix: null, ...best(shot, v, 'hi', hi, .008) };
  }
  const lo = share(now, 'lo');
  if (lo > .03 && !mute?.lo && lo > share(base, 'lo') * 1.5 + .02) {
    const v = []; for (const k of ['bl', 'sh']) for (let x = Math.floor(edit[k] / 10) * 10 + 10; x <= 100; x += 10) v.push({ [k]: x });
    const b = best(shot, v, 'lo', lo, .03); if (b) return { kind: 'lo', share: lo, ...b };
  }
  return null;
}
