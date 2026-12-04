/* ════════════════════════════════════════════════════════════════════
   AURI 최종 종합도 ↔ EPSG:5179 정합 (2026-12-04) — refit-norot · fit-buildings · check-pois 를 대신함

   AURI 지도 바탕에는 ① 흰 건물 면 ② 검은 행정경계·해안선이 그려져 있습니다. 이 둘을 연속수치지형도(1:5,000)의
   건물(B0010000)·읍면동 경계(G0110000)와 **통째로 겹쳐**(FFT 상호상관) 가장 잘 맞는 이동·축척을 찾습니다.
   회전은 0(북쪽이 위인 웹지도), 축척은 축척 막대 값 ±4% 안에서만.
   건물 겹침만 쓰던 전 방식은 분별력이 약했고, PPT 좌표 배율이 10% 틀려 있어(pptx-extract 머리 주석) 더 나빴습니다.
   검증: 시설 이름이 같은 건물(ANNO)까지의 거리 — 정합에는 쓰지 않고 결과를 확인하는 데만 씁니다.

     node tools/overview-map/register.mjs <지역 …|all> [--write] [--kr=0.04] [--range=2500] [--poi] [--anchor=px,py,X,Y]
   경계선·건물이 적은 농촌은 먼 거짓 자리가 나올 수 있음(꼭대기 ÷ 둘째 < 1.35 면 ⚠) → --poi --range=120 또는 --anchor 로 출발점을 주고 좁게.
   축척 막대 값은 아래 MPP(최종 PNG 1px 이 몇 m 인지 — 막대의 검은 반 토막 px 로 읽음).
   ════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readDbf, readPolygons } from '../lib/shapefile.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const MPP = { andong: 1.69, bukgu: 1.695, cheongsong: 0.532, dangjin: 1.05, gangjin: 0.526, goheung: 0.787, gongju: 1.28, jangheung: 0.465, michuhol: 0.76, naju: 0.962, ongjin: 0.637, seocheon: 0.676, yeongju: 1.29, mokpo: 1.2, yeongcheon: 1.055, jindo: 0.676, bucheon: 0.762, hongcheon: 0.755, pocheon: 0.775,
  hamyang: 0.625, jinan: 0.645, ujunggu: 0.909, taebaek: 0.581, jeongseon: 0.685, yeongdogu: 0.645, gwanak: 0.714, danyang: 0.775, sejong: 2.315, jecheon: 0.912, donggu: 0.467, jeju: 2.841, gjunggu: 0.621, sasanggu: 0.493, jjunggu: 1.037, jangsu: 0.493, jeongeup: 1.078, namwon: 1.5625, miryang: 1.5625, sacheon: 1.2285, namhae: 0.3657 };
const ARGS = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return [m[1], m[2] ?? true]; }));
let list = process.argv.slice(2).filter(a => !a.startsWith('--')); if (list[0] === 'all') list = Object.keys(MPP);
const KR = +(ARGS.kr || 0.04), RANGE = +(ARGS.range || 2500);

function readPng(f) { const b = fs.readFileSync(f); const w = b.readUInt32BE(16), h = b.readUInt32BE(20), ct = b[25], ch = ct === 6 ? 4 : 3; let off = 8; const parts = []; while (off < b.length) { const len = b.readUInt32BE(off), t = b.toString('latin1', off + 4, off + 8); if (t === 'IDAT') parts.push(b.subarray(off + 8, off + 8 + len)); off += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(parts)), st = w * ch, o = Buffer.alloc(w * h * ch);
  for (let y = 0; y < h; y++) { const ft = raw[y * (st + 1)], s = y * (st + 1) + 1, q = y * st; for (let i = 0; i < st; i++) { const a = i >= ch ? o[q + i - ch] : 0, u = y ? o[q - st + i] : 0, c = i >= ch && y ? o[q - st + i - ch] : 0; let v = raw[s + i]; if (ft === 1) v += a; else if (ft === 2) v += u; else if (ft === 3) v += (a + u) >> 1; else if (ft === 4) { const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; } o[q + i] = v; } }
  return { w, h, ch, d: o }; }

/* ── FFT (2의 거듭제곱) ─────────────────────────────────────────────── */
function fft1(re, im, n, inv) { for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) { const ang = (inv ? 2 : -2) * Math.PI / len, half = len >> 1; const { c, s } = tw(len, ang); for (let i = 0; i < n; i += len) for (let k = 0; k < half; k++) { const a = i + k, b = a + half, xr = re[b] * c[k] - im[b] * s[k], xi = re[b] * s[k] + im[b] * c[k]; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; } } }
const TW = new Map(); function tw(len, ang) { const key = len * (ang > 0 ? 1 : -1); let t = TW.get(key); if (!t) { const h = len >> 1; t = { c: new Float64Array(h), s: new Float64Array(h) }; for (let k = 0; k < h; k++) { t.c[k] = Math.cos(ang * k); t.s[k] = Math.sin(ang * k); } TW.set(key, t); } return t; }
function fft2(re, im, N, inv) { const r = new Float64Array(N), q = new Float64Array(N); for (let y = 0; y < N; y++) { const o = y * N; for (let x = 0; x < N; x++) { r[x] = re[o + x]; q[x] = im[o + x]; } fft1(r, q, N, inv); for (let x = 0; x < N; x++) { re[o + x] = r[x]; im[o + x] = q[x]; } }
  for (let x = 0; x < N; x++) { for (let y = 0; y < N; y++) { r[y] = re[y * N + x]; q[y] = im[y * N + x]; } fft1(r, q, N, inv); for (let y = 0; y < N; y++) { re[y * N + x] = r[y]; im[y * N + x] = q[y]; } } }
const F = (a, N) => { const re = Float64Array.from(a), im = new Float64Array(N * N); fft2(re, im, N, false); return { re, im }; };
/** corr[s] = Σ A[p]·B[p+s] */
function corr(FA, FB, N) { const re = new Float64Array(N * N), im = new Float64Array(N * N); for (let i = 0; i < N * N; i++) { const ar = FA.re[i], ai = -FA.im[i], br = FB.re[i], bi = FB.im[i]; re[i] = ar * br - ai * bi; im[i] = ar * bi + ai * br; } fft2(re, im, N, true); return re; }

/* ── 수치지형도 ───────────────────────────────────────────────────────── */
function layerFiles(sdm, code) { const out = []; for (const d of Array.isArray(sdm) ? sdm : [sdm]) { const base = path.join(ROOT, d); if (!fs.existsSync(base)) continue; for (const x of fs.readdirSync(base)) { const sub = path.join(base, x); if (!fs.statSync(sub).isDirectory()) continue; const f = fs.readdirSync(sub).find(q => /\.shp$/i.test(q) && q.includes(code)); if (f) out.push(path.join(sub, f)); } } return out; }
const ringsIn = (files, bb) => { const out = []; for (const f of files) for (const s of readPolygons(f)) if (s.bbox[2] >= bb[0] && s.bbox[0] <= bb[2] && s.bbox[3] >= bb[1] && s.bbox[1] <= bb[3]) out.push(...s.rings); return out; };
function fill(g, N, rings, X0, Y1, res) { for (const r of rings) { let y0 = Infinity, y1 = -Infinity; for (const p of r) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } const a = Math.max(0, Math.floor((Y1 - y1) / res)), b = Math.min(N - 1, Math.floor((Y1 - y0) / res)); for (let j = a; j <= b; j++) { const y = Y1 - (j + .5) * res, xs = []; for (let i = 0, k = r.length - 1; i < r.length; k = i++) if ((r[i][1] > y) !== (r[k][1] > y)) xs.push(r[i][0] + (y - r[i][1]) * (r[k][0] - r[i][0]) / (r[k][1] - r[i][1])); xs.sort((p, q) => p - q); for (let m = 0; m + 1 < xs.length; m += 2) { const c = Math.max(0, Math.round((xs[m] - X0) / res)), d = Math.min(N - 1, Math.round((xs[m + 1] - X0) / res) - 1); for (let i = c; i <= d; i++) g[j * N + i] = 1; } } } return g; }
function stroke(g, N, rings, X0, Y1, res) { for (const r of rings) for (let i = 0; i + 1 < r.length; i++) { const [ax, ay] = r[i], [bx, by] = r[i + 1], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / (res * .5))); for (let t = 0; t <= n; t++) { const x = Math.floor((ax + (bx - ax) * t / n - X0) / res), y = Math.floor((Y1 - ay - (by - ay) * t / n) / res); if (x >= 1 && y >= 1 && x < N - 1 && y < N - 1) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const w = dx && dy ? .4 : dx || dy ? .7 : 1, q = (y + dy) * N + x + dx; if (g[q] < w) g[q] = w; } } } return g; }

const norm = (s) => String(s || '').normalize('NFC').replace(/\(.*?\)/g, '').replace(/[\s·.,]/g, '').replace(/(일대|인근|앞|주변|부근)$/, '');
for (const slug of list) {
  const cp = path.join(HERE, 'regions', slug + '.json'), cfg = JSON.parse(fs.readFileSync(cp, 'utf8')), D = cfg.draft, s0 = MPP[slug], img = readPng(path.join(ROOT, D.file));
  const { w, h, ch, d } = img; const mapR = Math.round(D.mapRight || w * 0.795), mapT = Math.round(D.mapTop ?? (D.crop && D.crop.y0 < 100 ? h * 0.115 : 0));   // 오른쪽 범례·제목 띠 제외
  /* 이미지 → 건물(주변보다 밝은 면) · 경계선(어둡고 가는 선) 마스크 + 적분 */
  const lum = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) { const o = i * ch; lum[i] = (d[o] + d[o + 1] + d[o + 2]) / 3; }
  const I = new Float64Array((w + 1) * (h + 1)); for (let y = 1; y <= h; y++) { let r = 0; for (let x = 1; x <= w; x++) { r += lum[(y - 1) * w + x - 1]; I[y * (w + 1) + x] = I[(y - 1) * (w + 1) + x] + r; } }
  const mean = (x, y, R) => { const a = Math.max(0, x - R), b = Math.max(0, y - R), c = Math.min(w, x + R + 1), e = Math.min(h, y + R + 1), W1 = w + 1; return (I[e * W1 + c] - I[b * W1 + c] - I[e * W1 + a] + I[b * W1 + a]) / ((c - a) * (e - b)); };
  const mk = (fn) => { const S = new Float64Array((w + 1) * (h + 1)); for (let y = 1; y <= h; y++) { let r = 0; for (let x = 1; x <= w; x++) { if (y > mapT && x < mapR) r += fn(x - 1, y - 1); S[y * (w + 1) + x] = S[(y - 1) * (w + 1) + x] + r; } } return S; };
  const bS = mk((x, y) => { const L = lum[y * w + x]; return L > 140 && L > mean(x, y, 25) + 8 && L < 253 ? 1 : 0; });
  const sat = (i) => { const o = i * ch; return Math.max(d[o], d[o + 1], d[o + 2]) - Math.min(d[o], d[o + 1], d[o + 2]); };
  const lS = mk((x, y) => { const i = y * w + x; return lum[i] < 95 && sat(i) < 45 && mean(x, y, 14) > 150 ? 1 : 0; });
  const cell = (S, x0, y0, x1, y1) => { const a = Math.max(0, Math.min(w, Math.round(x0))), b = Math.max(0, Math.min(h, Math.round(y0))), c = Math.max(a, Math.min(w, Math.round(x1))), e = Math.max(b, Math.min(h, Math.round(y1))), W1 = w + 1, n = (c - a) * (e - b); return n ? (S[e * W1 + c] - S[b * W1 + c] - S[e * W1 + a] + S[b * W1 + a]) / n : 0; };
  /* 격자: 이미지 중심 ↔ 지금 affine 의 중심 */
  const A = D.affine5179, aa = A.a ?? A.s, bb = A.b || 0; const mx = mapR / 2, my = (mapT + h) / 2; const k0 = D.crop ? 1 / D.crop.k : 1;   // 전 affine 은 '작게 들어간' 좌표 기준이었으므로 대략만
  const ux = D.crop && !D.registered ? mx / D.crop.k + D.crop.x0 : mx, uy = D.crop && !D.registered ? my / D.crop.k + D.crop.y0 : my; void k0;
  let CX = aa * ux + bb * uy + A.c, CY = bb * ux - aa * uy + A.d;
  if (ARGS.anchor) { const [px, py, X, Y] = String(ARGS.anchor).split(',').map(Number); CX = X + (mx - px) * s0 * 1.012; CY = Y - (my - py) * s0 * 1.012; }   // 손으로 짚은 한 점(최종 PNG px ↔ 5179)
  if (ARGS.poi) {   // 이름이 같은 건물들이 가장 많이 모이는 이동값을 출발점으로 (경계선이 적은 농촌)
    const s1 = s0 * 1.012, V = []; for (const f of layerFiles(cfg.sdm, 'B0010000')) { const po = readPolygons(f), ro = readDbf(f.replace(/.shp$/i, '.dbf'), { encoding: 'auto' }); po.forEach((p, i) => { const n = norm((ro[i] || {}).ANNO); if (n.length < 2) return; for (const q of cfg.pois || []) { const m = norm(q.name); if (!q.draftPx || m.length < 3 || !(n === m || n.includes(m) || (n.length >= 4 && m.includes(n)))) continue; const X = (p.bbox[0] + p.bbox[2]) / 2 + (mx - q.draftPx[0]) * s1, Y = (p.bbox[1] + p.bbox[3]) / 2 - (my - q.draftPx[1]) * s1; if (Math.hypot(X - CX, Y - CY) < 4000) V.push({ q: q.name, X, Y, n }); } }); }
    let b = null; for (const v of V) { const m = V.filter(w => Math.hypot(w.X - v.X, w.Y - v.Y) < 70), k = new Set(m.map(w => w.q)).size; if (!b || k > b.k) b = { k, X: m.reduce((t, w) => t + w.X, 0) / m.length, Y: m.reduce((t, w) => t + w.Y, 0) / m.length, names: [...new Set(m.map(w => w.q + '↔' + w.n))] }; }
    if (b) { console.log(`  시설 ${b.k}곳이 가리키는 자리: ${b.names.join(' · ')}`); CX = b.X; CY = b.Y; } else console.log('  이름 맞는 시설 없음'); }
  const spanM = Math.max(mapR, h) * s0 + 2 * RANGE; let N = 2048, res = Math.max(2.5, spanM / N); if (res > 4.2) { N = 4096; res = Math.max(2.5, spanM / N); }
  const X0 = CX - N * res / 2, Y1 = CY + N * res / 2, box = [X0, Y1 - N * res, X0 + N * res, Y1];
  const B = fill(new Float64Array(N * N), N, ringsIn(layerFiles(cfg.sdm, 'B0010000'), box), X0, Y1, res), Lr = stroke(new Float64Array(N * N), N, ringsIn(layerFiles(cfg.sdm, 'G0110000'), box), X0, Y1, res);
  const sub = (g) => { let m = 0; for (const v of g) m += v; m /= g.length; return Math.sqrt(g.reduce((a, v) => a + (v - m) ** 2, 0)); }; const nB = sub(B) || 1, nL = sub(Lr) || 1; const FB = F(B, N), FL = F(Lr, N);
  const grab = (S, s) => { const g = new Float64Array(N * N), q = res / s; let m = 0, c = 0; const j0 = Math.max(0, Math.floor(N / 2 - my / q)), j1 = Math.min(N, Math.ceil(N / 2 + (h - my) / q)), i0 = Math.max(0, Math.floor(N / 2 - mx / q)), i1 = Math.min(N, Math.ceil(N / 2 + (mapR - mx) / q)); for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const v = cell(S, mx + (i - N / 2) * q, my + (j - N / 2) * q, mx + (i + 1 - N / 2) * q, my + (j + 1 - N / 2) * q); g[j * N + i] = v; m += v; c++; } m /= c; let n = 0; for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { g[j * N + i] -= m; n += g[j * N + i] ** 2; } return { g, n: Math.sqrt(n) || 1 }; };
  const R = Math.round(RANGE / res); const peaks = [];
  const scan = (s) => { const b = grab(bS, s), l = grab(lS, s), cb = corr(F(b.g, N), FB, N), cl = corr(F(l.g, N), FL, N), z = new Float64Array((2 * R + 1) ** 2), zz = (dx, dy) => { const i = ((dy + N) % N) * N + (dx + N) % N; return [cb[i] / (b.n * nB) / (N * N), cl[i] / (l.n * nL) / (N * N)]; };
    let sb = 0, sl = 0, n = 0, vb = 0, vl = 0; for (let dy = -R; dy <= R; dy += 3) for (let dx = -R; dx <= R; dx += 3) { const [p, q] = zz(dx, dy); sb += p; sl += q; vb += p * p; vl += q * q; n++; } const mb = sb / n, ml = sl / n, eb = Math.sqrt(vb / n - mb * mb) || 1, el = Math.sqrt(vl / n - ml * ml) || 1;
    let best = { v: -1 }; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const [p, q] = zz(dx, dy), a = (p - mb) / eb, e = (q - ml) / el, v = a + e; z[(dy + R) * (2 * R + 1) + dx + R] = v; if (v > best.v) best = { v, dx, dy, zb: a, zl: e }; }
    let sec = 0; const ex = Math.round(80 / res); for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (Math.hypot(dx - best.dx, dy - best.dy) > ex) sec = Math.max(sec, z[(dy + R) * (2 * R + 1) + dx + R]);
    /* 소수 자리: 포물선 */ const at = (dx, dy) => z[(dy + R) * (2 * R + 1) + dx + R] ?? 0; const par = (a, b, c) => { const q = a - 2 * b + c; return q ? Math.max(-.5, Math.min(.5, .5 * (a - c) / q)) : 0; };
    const fx = best.dx + par(at(best.dx - 1, best.dy), best.v, at(best.dx + 1, best.dy)), fy = best.dy + par(at(best.dx, best.dy - 1), best.v, at(best.dx, best.dy + 1)); return { s, ...best, fx, fy, sec }; };
  for (let k = 1 - KR; k <= 1 + KR + 1e-9; k += 0.005) peaks.push(scan(s0 * k)); peaks.sort((a, b) => b.v - a.v); const s1 = peaks[0].s; for (const k of [-.003, -.0015, .0015, .003]) peaks.push(scan(s1 * (1 + k))); peaks.sort((a, b) => b.v - a.v);
  const P = peaks[0]; const a = P.s, c = CX + P.fx * res - a * mx, e = CY - P.fy * res + a * my;   // X = a·x + c · Y = −a·y + e
  /* 검증: 시설 이름 */
  const names = []; for (const f of layerFiles(cfg.sdm, 'B0010000')) { const po = readPolygons(f), ro = readDbf(f.replace(/\.shp$/i, '.dbf'), { encoding: 'auto' }); po.forEach((p, i) => { const n = norm((ro[i] || {}).ANNO); if (n.length > 1) names.push({ n, b: p.bbox }); }); }
  const chk = []; for (const p of cfg.pois || []) { if (!p.draftPx) continue; const n = norm(p.name); if (n.length < 2) continue; const X = a * p.draftPx[0] + c, Y = -a * p.draftPx[1] + e; let m = Infinity, nm = ''; for (const q of names) if (q.n === n || (n.length >= 3 && q.n.includes(n)) || (q.n.length >= 4 && n.includes(q.n))) { const dx = Math.max(q.b[0] - X, 0, X - q.b[2]), dy = Math.max(q.b[1] - Y, 0, Y - q.b[3]), dd = Math.hypot(dx, dy); if (dd < m) { m = dd; nm = q.n; } } if (m < 1500) chk.push(`${p.name} ${m.toFixed(0)}m`); }
  const move = Math.hypot(a * mx + c - CX, -a * my + e - CY);
  console.log(`${slug.padEnd(11)} 축척 ${a.toFixed(4)} (막대 ${s0} ×${(a / s0).toFixed(3)}${Math.abs(Math.abs(a / s0 - 1) - KR) < .004 ? ' ⚠한계' : ''}) · 이동 ${move.toFixed(0)}m · 꼭대기 ${P.v.toFixed(1)}(건물 ${P.zb.toFixed(1)} 경계 ${P.zl.toFixed(1)}) 둘째 ${P.sec.toFixed(1)} ${P.v / P.sec > 1.35 ? '✓' : '⚠'} · 시설 ${chk.join(' · ') || '-'}`);
  if (ARGS.write) { D.affine5179 = { a: +a.toFixed(5), b: 0, c: +c.toFixed(2), d: +e.toFixed(2) }; for (const k of Object.keys(D)) if (/^affine5179_prev/.test(k)) delete D[k]; D.registered = '2026-12-04'; D.note = `정합 2026-12-04 register.mjs — 건물 면·행정경계 겹침(꼭대기 ${P.v.toFixed(1)}σ, 둘째 ${P.sec.toFixed(1)}σ) · 축척 ${a.toFixed(4)} m/px · 회전 0`; fs.writeFileSync(cp, JSON.stringify(cfg, null, 2) + '\n'); }
}
