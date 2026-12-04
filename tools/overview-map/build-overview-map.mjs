/* ════════════════════════════════════════════════════════════════════
   중점관리분야 맞춤형 사업 종합도 — SVG 생성기

   실행:  node tools/overview-map/build-overview-map.mjs namhae
          (tools 폴더 안에서  npm run overview -- namhae)

   ── 무엇을 만드는가 ────────────────────────────────────────────────
   tools/overview-map/regions/<지역>.json 에 적힌 사업지(존)·문장·동선을
   연속수치지형도(1:5,000) 위에 얹어 **1920×1080 SVG 한 장**을 만듭니다.

     output/overview-map/<지역>/<지역>_종합도.svg

   ── 쓰는 자료 (지자체마다 이것만 있으면 됩니다) ──────────────────────
   연속수치지형도 SHP (data/raw/SDM_5K/<코드_지역>/ 아래 폴더째)
     N3A_A0010000  도로경계(면)        → 도로
     N3A_B0010000  건물(면)            → 건물
     N3A_E0010001  하천경계(면)        → 하천
     N3A_E0032111  실폭하천(면)        → 하천
     N3A_E0052114  호수·저수지(면)     → 저수지
     N3A_G0100000  행정경계 시군구(면) → 굵은 경계선 · 바다(육지 밖) 판정
     N3A_G0110000  행정경계 읍면동(면) → 경계선 · 바다 판정
     N3A_D0010000  경지계(면) — 논·밭  → 전답 (★ 폴더에 있으면 자동으로 얹음, 없으면 건너뜀)
   조사지 SHP       data/raw/gis_0901/최종 조사지/<지역>_OverlapUnion_1.shp
   바탕 위성영상    브이월드 Satellite 타일 (인증키 불필요) — data/raw/tiles/ 에 캐시

   ── 좌표 ──────────────────────────────────────────────────────────
   SHP 는 EPSG:5179(UTM-K), 조사지는 EPSG:5186(중부원점). 둘 다 WGS84 를
   거쳐 **웹 메르카토르 타일 픽셀 좌표**로 바꿔 그립니다. 그래야 위성 타일을
   비틀지 않고 그대로 깔 수 있습니다(이 축척에서 왜곡 차이는 1px 미만).
   ════════════════════════════════════════════════════════════════════ */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import proj4 from '../node_modules/proj4/dist/proj4-src.js';
import { readDbf, readPolygons } from '../lib/shapefile.mjs';
import { ICONS } from './icons.mjs';
import { ITEM_ICONS } from './item-icons.mjs';
import { loadRaster, heatPng, extractZone, findHotspots, DEFAULTS as RISK_DEFAULTS, AURI_COLORS } from './risk.mjs';
import * as V3 from './v3.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const P5186 = '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
const P5179 = '+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
const WGS = 'EPSG:4326';

/* ── 색·선 (회사 예시 톤 + 앱 테마 색) ─────────────────────────────── */
const C = {
  main: '#D83D64', contrast: '#2793C9', navy: '#1E2A44', ink: '#1F2A33',
  sea: '#DCE8F0', land: '#E9ECEE',
  road: '#A8A8A8', roadLine: '#A8A8A8', building: '#C9C9C9', buildingIn: '#666666', buildingLine: '#A3A3A3', buildingInLine: '#333333',   // 11/10 담당자 '지도가 너무 어둡다' — 도로 #666→#A8A8A8 · 건물 #999→#C9C9C9 · 테두리 #666→#A3A3A3
  water: '#8FBFDD', farm: '#BFC9BC', umd: '#2B3A48', sgg: '#101820',
  dim: '#13233A', box: '#FFFFFF', text: '#1F2A33', sub: '#5A6670', line: '#333333',
};
const SAT = { saturate: 0.14, slope: 0.36, intercept: 0.64 };   // 11/10 밝게(전 slope 0.60 · intercept 0.47) —   // 채도 아주 낮게 (담당자 2026-10-06)   // 위성영상 채도 낮추고 밝게

/* ════════════════════════════════════════════════════════════════════ */
const regionId = process.argv[2];
if (!regionId) { console.error('사용법: node build-overview-map.mjs <지역슬러그>'); process.exit(1); }
const cfgPath = path.join(HERE, 'regions', regionId + '.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const F = { ...cfg.frame };
const SURVEY_COLOR = (cfg.style && cfg.style.surveyColor) || '#2793C9';   // 기존 조사지 선 색 (담당자: 흰색 대신 다른 색)
const ARGS = Object.fromEntries(process.argv.slice(3).map(a => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true]; }));
if (ARGS.width) F.widthMeters = +ARGS.width;
if (ARGS.center) { const [x, y] = ARGS.center.split(',').map(Number); F.center = proj4(P5179, WGS, [x, y]); }   // --center=5179x,5179y
if (!ARGS.center && F.center5179) F.center = proj4(P5179, WGS, F.center5179);
if (ARGS.width && !ARGS.keepOffset) F.offset = [0, 0];
const DEBUG_GRID = !!ARGS.grid;
const W = F.width, H = F.height, Z = F.zoom || 17;

/* ── 조사지 읽기 (5186 → lng/lat) ───────────────────────────────────── */
const surveyShp = path.join(ROOT, cfg.survey);
const survey = readPolygons(surveyShp);
const surveyLL = survey.map(s => s.rings.map(r => r.map(p => proj4(P5186, WGS, p))));

/* ── 지도 창: 조사지 중심 + widthMeters ─────────────────────────────── */
const allPts = surveyLL.flat(2);
const cLng = F.center ? F.center[0] : allPts.reduce((a, p) => a + p[0], 0) / allPts.length;
const cLat = F.center ? F.center[1] : allPts.reduce((a, p) => a + p[1], 0) / allPts.length;

/* 웹 메르카토르 "월드 픽셀" (확대 Z 기준) */
const WORLD = 256 * 2 ** Z;
const toWorld = ([lng, lat]) => {
  const x = (lng + 180) / 360 * WORLD;
  const s = Math.sin(lat * Math.PI / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD;
  return [x, y];
};
const mPerWorldPx = 156543.03392 * Math.cos(cLat * Math.PI / 180) / 2 ** Z;
const scale = W / (F.widthMeters / mPerWorldPx);           // 화면 px / 월드 px
const [cwx, cwy] = toWorld([cLng, cLat]);
const off = F.offset || [0, 0];                              // 화면 px 단위로 중심 밀기
const originX = cwx - (W / 2 + off[0]) / scale, originY = cwy - (H / 2 + off[1]) / scale;
const toPx = (ll) => { const [x, y] = toWorld(ll); return [(x - originX) * scale, (y - originY) * scale]; };
const mPerPx = mPerWorldPx / scale;
const from5179 = (p) => toPx(proj4(P5179, WGS, p));
/* AURI 초안 이미지(1280×720 등)의 픽셀 좌표 → 지도 px.
   cfg.draft.transform = { x0, y0, scale }  :  mapX = x0 + draftX*scale , mapY = y0 + draftY*scale
   (초안을 지도 위에 반투명으로 겹쳐 놓고 해안선이 맞을 때까지 숫자를 맞춘 값. --draft 로 확인) */
const DRAFT = cfg.draft || null;
const draftToPx = ([dx, dy]) => {
  const af = DRAFT && DRAFT.affine5179;              // X = c + x*s · Y = d - y*s  (최종본: 시설 위치로 맞춤)
  if (af) { const A = af.a ?? af.s, B = af.b ?? 0; return from5179([A * dx + B * dy + af.c, B * dx - A * dy + af.d]); }   // 회전 있으면 a·b, 없으면 s
  const wt = DRAFT && DRAFT.world;                 // fit-draft 가 적는 값: 초안 px → 월드 px (zoom 기준)
  if (wt) { const k = 2 ** (Z - wt.zoom); const wx = (wt.x0 + dx * wt.scale) * k, wy = (wt.y0 + dy * wt.scale) * k; return [(wx - originX) * scale, (wy - originY) * scale]; }
  const t = DRAFT && DRAFT.transform; if (!t) throw new Error('cfg.draft.world 가 없습니다 — fit-draft.mjs 를 먼저 돌리세요');
  return [t.x0 + dx * t.scale, t.y0 + dy * t.scale];   // 옛 방식(화면 px) — 지도 폭이 바뀌면 틀어집니다
};
const anchorPx = (a) => a.draftPx ? draftToPx(a.draftPx) : a.lnglat ? toPx(a.lnglat) : from5179(a.epsg5179);
const pxToLL = (px, py) => {
  const wx = px / scale + originX, wy = py / scale + originY;
  const lng = wx / WORLD * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * wy / WORLD))) * 180 / Math.PI;
  return [lng, lat];
};
const pxTo5186 = (px, py) => proj4(WGS, P5186, pxToLL(px, py));
const from5186 = (p) => toPx(proj4(P5186, WGS, p));

const MARGIN = 40;
const inFrame = (bboxPx) => bboxPx[2] >= -MARGIN && bboxPx[0] <= W + MARGIN && bboxPx[3] >= -MARGIN && bboxPx[1] <= H + MARGIN;

/* ── SHP 레이어 읽기 → 화면 px 경로 ────────────────────────────────── */
/* cfg.sdm 은 폴더 하나(문자열) 또는 여러 개(배열). 부천처럼 구 단위로 나뉘어 온 지자체는
   폴더를 배열로 적으면 같은 코드의 SHP 를 전부 읽어 하나로 합칩니다. */
function findLayers(code) {
  const out = [];
  for (const sd of (Array.isArray(cfg.sdm) ? cfg.sdm : [cfg.sdm])) {
    const dir = path.join(ROOT, sd);
    for (const d of fs.readdirSync(dir)) {
      const sub = path.join(dir, d);
      if (!fs.statSync(sub).isDirectory()) continue;
      const shp = fs.readdirSync(sub).find(f => /\.shp$/i.test(f) && f.includes(code));
      if (shp) out.push(path.join(sub, shp));
    }
  }
  return out;
}
function findLayer(code) { return findLayers(code)[0] || null; }
function readLayer(code, withRows) {
  const files = findLayers(code), shapes = [], rows = [];
  for (const f of files) { for (const sh of readPolygons(f)) shapes.push(sh); if (withRows) for (const r of readDbf(f.replace(/\.shp$/i, '.dbf'), { encoding: 'auto' })) rows.push(r); }   // spread(...) 는 24만 동(포천)에서 스택 초과
  return { files, shapes, rows: withRows ? rows : null };
}

/* 더글러스-포이커 단순화 (px 단위) */
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let d;
      if (L === 0) d = Math.hypot(px - ax, py - ay);
      else { const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)); d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy)); }
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/* 아트보드(0,0)-(W,H) 밖은 잘라냅니다. 일러스트레이터가 화면 밖 오브젝트까지 들고 있으면 버벅입니다. */
function clipRing(ring) {
  const edges = [[0, 0, 1], [1, 0, 1], [2, W, -1], [3, H, -1]];     // [축, 경계값, 방향]
  let out = ring;
  for (const [e, v, dir] of edges) {
    const ax = e === 0 || e === 2 ? 0 : 1;
    const inside = (p) => dir > 0 ? p[ax] >= v : p[ax] <= v;
    const inter = (p, q) => { const t = (v - p[ax]) / (q[ax] - p[ax]); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
    const res = [];
    for (let i = 0; i < out.length; i++) {
      const p = out[i], q = out[(i + 1) % out.length];
      if (inside(p)) { res.push(p); if (!inside(q)) res.push(inter(p, q)); }
      else if (inside(q)) res.push(inter(p, q));
    }
    out = res; if (!out.length) break;
  }
  return out;
}
function clipPolyline(pts) {
  const inF = (p) => p[0] >= 0 && p[0] <= W && p[1] >= 0 && p[1] <= H;
  const runs = []; let cur = [];
  const clipSeg = (p, q) => {   // 리앙-바스키
    let t0 = 0, t1 = 1; const dx = q[0] - p[0], dy = q[1] - p[1];
    for (const [pk, qk] of [[-dx, p[0]], [dx, W - p[0]], [-dy, p[1]], [dy, H - p[1]]]) {
      if (pk === 0) { if (qk < 0) return null; continue; }
      const r = qk / pk; if (pk < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
    }
    return [[p[0] + dx * t0, p[1] + dy * t0], [p[0] + dx * t1, p[1] + dy * t1]];
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = clipSeg(pts[i], pts[i + 1]);
    if (!seg) { if (cur.length > 1) runs.push(cur); cur = []; continue; }
    if (!cur.length || !inF(pts[i])) { if (cur.length > 1) runs.push(cur); cur = [seg[0]]; }
    cur.push(seg[1]);
  }
  if (cur.length > 1) runs.push(cur);
  return runs;
}
function ringPath(ring, tol = 0.35) {
  const pts = clipRing(simplify(ring, tol));
  if (pts.length < 3) return '';
  return 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';
}

/** 레이어를 읽어 창 안의 도형만 px 경로 문자열 배열로 */
function layerPaths(code, opts = {}) {
  const Lr = readLayer(code, !!opts.attrs);
  if (!Lr.files.length) { console.warn(`  ⚠ ${code} 레이어 없음 — 건너뜀`); return { paths: [], rows: [], n: 0, rings5179: [] }; }
  const shapes = Lr.shapes, rows = Lr.rows;
  const paths = [], keptRows = [], rings5179 = [];
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i];
    const b1 = from5179([s.bbox[0], s.bbox[1]]), b2 = from5179([s.bbox[2], s.bbox[3]]);
    const bb = [Math.min(b1[0], b2[0]), Math.min(b1[1], b2[1]), Math.max(b1[0], b2[0]), Math.max(b1[1], b2[1])];
    if (!inFrame(bb)) continue;
    if (opts.minPx && (bb[2] - bb[0]) < opts.minPx && (bb[3] - bb[1]) < opts.minPx) continue;
    if (opts.filter && rows && !opts.filter(rows[i])) continue;
    const d = s.rings.map(r => ringPath(r.map(from5179), opts.tol)).join('');
    if (!d) continue;
    paths.push(d); if (rows) keptRows.push(rows[i]); rings5179.push(...s.rings);
  }
  console.log(`  ${code}: ${shapes.length}개 중 창 안 ${paths.length}개`);
  return { paths, rows: keptRows, n: shapes.length, rings5179 };
}

console.log(`[${cfg.region}] 지도 창 중심 ${cLng.toFixed(5)}, ${cLat.toFixed(5)} · 폭 ${F.widthMeters}m · ${mPerPx.toFixed(2)} m/px · 타일 z${Z}`);

const roads = layerPaths('A0010000', { tol: 0.3 });
const bldg = layerPaths('B0010000', { tol: 0.3, minPx: 1.2 });
const river = layerPaths('E0010001', { tol: 0.3 });
const stream = layerPaths('E0032111', { tol: 0.3 });
const lake = layerPaths('E0052114', { tol: 0.3 });
const farm = layerPaths('D0010000', { tol: 0.4 });          // 없으면 비어 있음
const sgg = layerPaths('G0100000', { tol: 0.3 });

/* 키맵: 시군구 폴리곤 전체(창 밖 포함)를 작은 패널에 그립니다 */
function keymapSvg() {
  const K = cfg.keymap; if (!K) return '';
  if (K.below && rectOf[K.below]) K.y = rectOf[K.below].y + rectOf[K.below].h + (K.gap ?? 12);
  const Lr = readLayer('G0100000', true); if (!Lr.files.length) return '';
  const shapes = Lr.shapes, rows = Lr.rows;
  const want = K.name || (cfg.title || '').slice(0, 3);
  let idxs = rows.map((r, i) => (r.NAME || '').includes(want) ? i : -1).filter(i => i >= 0);
  if (K.all) idxs = shapes.map((_, i) => i);                                   // 폴더가 여러 개(부천 원미·소사구)면 전부 합쳐 그림
  if (!idxs.length) idxs = [shapes.map((sh, i) => [i, (sh.bbox[2] - sh.bbox[0]) * (sh.bbox[3] - sh.bbox[1])]).sort((a, b) => b[1] - a[1])[0][0]];
  const idx = idxs[0];
  const sh = { rings: idxs.flatMap(i => shapes[i].rings), bbox: idxs.reduce((b, i) => { const q = shapes[i].bbox; return [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])]; }, [Infinity, Infinity, -Infinity, -Infinity]) };
  const pad = 10, labelH = 24;
  const bw = K.w - pad * 2, bh = K.h - pad * 2 - labelH;
  const sx = bw / (sh.bbox[2] - sh.bbox[0]), sy = bh / (sh.bbox[3] - sh.bbox[1]), k = Math.min(sx, sy);
  const ox = K.x + pad + (bw - (sh.bbox[2] - sh.bbox[0]) * k) / 2, oy = K.y + pad + labelH + (bh - (sh.bbox[3] - sh.bbox[1]) * k) / 2;
  const T = ([x, y]) => [ox + (x - sh.bbox[0]) * k, oy + (sh.bbox[3] - y) * k];
  const d = sh.rings.map(r => { const pts = simplify(r.map(T), 0.4); return pts.length > 2 ? 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z' : ''; }).join('');
  /* 지금 지도 창(화면 네 모서리)을 5179 로 되돌려 사각형으로 */
  const corner = (px, py) => T(proj4(WGS, P5179, pxToLL(px, py)));
  const c = [corner(0, 0), corner(W, 0), corner(W, H), corner(0, H)];
  const rect = 'M' + c.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';
  return `<rect x="${K.x}" y="${K.y}" width="${K.w}" height="${K.h}" rx="6" fill="#fff" opacity="0.96" stroke="${C.line}" stroke-width="1"/>
<text x="${K.x + pad + 4}" y="${K.y + pad + 14}" font-family="${FONT}" font-size="14" font-weight="700" fill="${C.text}">${esc(K.label || (rows[idx].NAME + ' 전체 · 대상지 위치'))}</text>
<path d="${d}" fill="#DCE3E8" stroke="${C.ink}" stroke-width="0.8"/>
<path d="${rect}" fill="${C.main}" opacity="0.18"/>
<path d="${rect}" fill="none" stroke="${C.main}" stroke-width="2"/>`;
}
const umd = layerPaths('G0110000', { tol: 0.3 });

/* 읍면 폴리곤에서 "두 읍면이 함께 쓰는 변"만 행정경계로, 나머지(바다와 닿는 변)는 해안선으로 나눕니다.
   폴리곤 경계선을 통째로 점선으로 그리면 해안선까지 행정경계처럼 보이기 때문입니다. */
function splitSharedEdges(code) {
  const Lr = readLayer(code); if (!Lr.files.length) return { shared: [], coast: [] };
  const shapes = Lr.shapes;
  const key = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1);
  const owner = new Map();                       // 변 → 그 변을 쓰는 폴리곤 번호들
  const segs = [];
  shapes.forEach((s, si) => {
    const b1 = from5179([s.bbox[0], s.bbox[1]]), b2 = from5179([s.bbox[2], s.bbox[3]]);
    if (!inFrame([Math.min(b1[0], b2[0]), Math.min(b1[1], b2[1]), Math.max(b1[0], b2[0]), Math.max(b1[1], b2[1])])) return;
    for (const ring of s.rings) for (let i = 0; i < ring.length - 1; i++) {
      const a = key(ring[i]), b = key(ring[i + 1]); const k = a < b ? a + '|' + b : b + '|' + a;
      if (!owner.has(k)) { owner.set(k, new Set()); segs.push([k, ring[i], ring[i + 1]]); }
      owner.get(k).add(si);
    }
  });
  /* 링을 따라가며 같은 종류(공유/해안)가 이어지는 구간을 한 폴리라인으로 묶고 단순화합니다.
     변마다 M…L… 을 쓰면 남해 한 장에 4만 개가 넘어 그림판이 버벅입니다. */
  const shared = [], coast = [];
  const kind = (p, q) => { const a = key(p), b = key(q); const k = a < b ? a + '|' + b : b + '|' + a; return (owner.get(k) || new Set()).size >= 2 ? 'shared' : 'coast'; };
  const flush = (run, k) => { if (run.length < 2) return; for (const pts of clipPolyline(simplify(run.map(from5179), 0.35))) (k === 'shared' ? shared : coast).push('M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L')); };
  shapes.forEach((s, si) => {
    const b1 = from5179([s.bbox[0], s.bbox[1]]), b2 = from5179([s.bbox[2], s.bbox[3]]);
    if (!inFrame([Math.min(b1[0], b2[0]), Math.min(b1[1], b2[1]), Math.max(b1[0], b2[0]), Math.max(b1[1], b2[1])])) return;
    for (const ring of s.rings) {
      let run = [ring[0]], cur = null;
      for (let i = 0; i < ring.length - 1; i++) {
        const k = kind(ring[i], ring[i + 1]);
        if (cur && k !== cur) { flush(run, cur); run = [ring[i]]; }
        run.push(ring[i + 1]); cur = k;
      }
      flush(run, cur);
    }
  });
  return { shared, coast };
}
const umdEdges = splitSharedEdges('G0110000');
console.log(`  읍면 경계: 행정경계 변 ${umdEdges.shared.length} · 해안선 변 ${umdEdges.coast.length}`);

/* 조사지 (px) */
function chaikin(pts, iters) {
  let out = pts;
  for (let k = 0; k < iters; k++) {
    const next = [];
    for (let i = 0; i < out.length; i++) { const p = out[i], q = out[(i + 1) % out.length]; next.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]); }
    out = next;
  }
  return out;
}
/* 100m 격자 계단을 지우고(허용 55m) 모서리를 둥글립니다 — AURI 조사지 참고선이 계단형이라 어색하다는 지적(2026-10-06) */
const smoothRing = (pxRing) => (cfg.surveySmoothM ?? 55) > 0 ? chaikin(simplify(pxRing, cfg.surveySmoothM / mPerPx), 3) : pxRing;
const surveyPaths = surveyLL.map(rings => rings.map(r => ringPath(smoothRing(r.map(toPx)), 0.2)).join(''));
const surveyPathAll = surveyPaths.join('');
const surveyPts = surveyLL.flat(1).flat(1).map(toPx);
const sBox = [Math.min(...surveyPts.map(p => p[0])), Math.min(...surveyPts.map(p => p[1])), Math.max(...surveyPts.map(p => p[0])), Math.max(...surveyPts.map(p => p[1]))];

/* ── 위험도: 중점 3분야 TIF 히트맵 + 현실적 대상지 (risk.mjs) ─────────── */
const RISK = { ...RISK_DEFAULTS, ...(cfg.risk || {}) };
for (const k of Object.keys(RISK)) if (ARGS[k] !== undefined && ARGS[k] !== true) RISK[k] = Number(ARGS[k]);   // --overlapT=0.2 처럼 명령줄에서 바꿔 볼 수 있음
const LABEL2KEY = { 교통사고: 'traffic', 화재: 'fire', 범죄: 'crime', 생활안전: 'life', 산업재해: 'industrial', 자살: 'suicide', 감염병: 'infection' };
let riskLayers = [], heat = null, zone = null;
if (RISK.enabled !== false) {
  const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/stats/index.json'), 'utf8'));
  const me = (Array.isArray(idx) ? idx : idx.regions || Object.values(idx)).find(r => r.region === cfg.region);
  const focus = (cfg.risk && cfg.risk.focus) || (me ? (me.focusTypesKangwon || me.focusTypes).map(l => LABEL2KEY[l] || l) : []);   // 2026-10-22: 종합도는 AURI 자료(강원대 확정 3분야) 기준 — index.json focusTypes 는 지수 기준으로 바뀜
  for (const key of focus) {
    const L = loadRaster(ROOT, key, cfg.region, RISK);
    if (L) { riskLayers.push(L); console.log(`  위험도 ${L.label}: 만점(p${RISK.topQuantile * 100}) ${L.top.toFixed(3)} · 유효 칸 ${L.n}`); }
    else console.warn(`  ⚠ ${key} TIF 없음 (data/raw/gis_0901/density)`);
  }
  if (riskLayers.length) {
    heat = heatPng(riskLayers, W, H, RISK.heatStepPx || 2, pxTo5186, RISK);
    /* 대상지: 조사지 둘레 + 여유 안에서 판정 */
    const s86 = survey[0].bbox, pad = RISK.searchPadM ?? 300;
    const bbox = [s86[0] - pad, s86[1] - pad, s86[2] + pad, s86[3] + pad];
    const to5186ring = (r) => r.map(p => proj4(P5179, P5186, p));
    const built = [...bldg.rings5179, ...roads.rings5179].map(to5186ring);
    zone = extractZone(riskLayers, built, bbox, RISK);
    console.log(`  대상지 추출: 중첩 칸 ${zone.stats.nOverlap} → 시가지 교집합 ${zone.stats.nBoth} → 조각 ${zone.stats.pieces} · ${zone.areaHa.toFixed(1)}ha (조사지 ${(me ? me.areaHa : '?')}ha)`);
  }
}
/* ── 주요 거점 — 2026-12-04 담당자 "거점은 종합도에서 빼자": 그림에는 안 그림(risk.showHotspots: true 면 다시 그림). 아래 geojson 은 그대로 저장 ──
   (2026-10-16, 10/14 회의 ①: 복합위험지구 밖 밀도 높은 거점도 자동 표시) ─────────────
   화면 안: 중점 분야 밀도가 함께 높은 꼭대기(반경 250m 안 최대)를 최대 hotCount 개. 이미 사업지 번호 원이 150m 안에 있으면 뺌.
   지자체 전체: TIF 범위 전체에서 50m 격자로 10곳 → <지역>_거점.geojson (현장 사진 촬영 좌표·개선 이미지 대상 고를 때 쓰도록) */
let hotspots = [], hotspotsAll = [];
if (riskLayers.length && RISK.hotspots !== false) {
  const corners = [pxTo5186(0, 0), pxTo5186(W, 0), pxTo5186(W, H), pxTo5186(0, H)];
  const fb = [Math.min(...corners.map(c => c[0])), Math.min(...corners.map(c => c[1])), Math.max(...corners.map(c => c[0])), Math.max(...corners.map(c => c[1]))];
  const markerPts = cfg.zones.flatMap(z => (z.markers || []).map(m => { const [x, y] = anchorPx(m.at); return pxTo5186(x, y); }));
  const cand = findHotspots(riskLayers, fb, { cellM: RISK.hotCellM || 20, radiusM: RISK.hotRadiusM || 250, minT: RISK.hotMinT ?? 0.15, minScore: RISK.hotMinScore ?? 0.22, count: (RISK.hotCount || 6) + 8 });
  /* 상자 사이 빈 띠(가로 530~1390 · 세로 60~830) 안에 있는 것만 — 가장자리·상자 뒤에 숨는 거점은 geojson 에만 남김 */
  const inBand = (h) => { const [px, py] = from5186([h.x, h.y]); return px > 530 && px < 1390 && py > 60 && py < 830; };
  if (RISK.showHotspots) hotspots = cand.filter(h => inBand(h) && markerPts.every(p => Math.hypot(p[0] - h.x, p[1] - h.y) > (RISK.hotExcludeM || 120))).slice(0, RISK.hotCount || 6);
  const ex = riskLayers.map(L => L.extent); const eb = [Math.max(...ex.map(e => e[0])), Math.max(...ex.map(e => e[1])), Math.min(...ex.map(e => e[2])), Math.min(...ex.map(e => e[3]))];
  hotspotsAll = findHotspots(riskLayers, eb, { cellM: 50, radiusM: 400, minT: RISK.hotMinT ?? 0.15, minScore: RISK.hotMinScore ?? 0.22, count: 10 });
  console.log(`  주요 거점: 화면 안 ${hotspots.length}곳 (후보 ${cand.length}) · 지자체 전체 ${hotspotsAll.length}곳`);
}
/* 화면에서 "대상지" 로 쓰는 경계: 추출 결과가 있으면 그것, 없으면 공식 조사지 */
const zonePaths = zone && zone.rings.length ? zone.rings.map(r => ringPath(r.map(from5186), 0.2)) : null;
const zonePathAll = zonePaths ? zonePaths.join('') : surveyPathAll;
/* 대상지 안 건물: 경로의 첫 점이 대상지 링 안에 있는 것 (클리핑 없이 그리기 위해) */
const zoneRingsPx = zone && zone.rings.length ? zone.rings.map(r => r.map(from5186)) : surveyLL.flat(1).map(r => r.map(toPx));
const inZone = (x, y) => { let c = 0; for (const ring of zoneRingsPx) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c++; } return c % 2 === 1; };
const bldgIn = bldg.paths.filter(d => { const m = d.match(/^M([\d.-]+) ([\d.-]+)/); return m && inZone(+m[1], +m[2]); });

/* ── 위성 타일 (브이월드) ───────────────────────────────────────────── */
const TILE_DIR = path.join(ROOT, 'data/raw/tiles/vworld-satellite', String(Z));
fs.mkdirSync(TILE_DIR, { recursive: true });
async function fetchTile(x, y) {
  const f = path.join(TILE_DIR, `${x}_${y}.jpeg`);
  if (fs.existsSync(f)) return fs.readFileSync(f);
  const url = `https://xdworld.vworld.kr/2d/Satellite/service/${Z}/${x}/${y}.jpeg`;
  const r = await fetch(url);
  if (!r.ok) { console.warn('  타일 실패', x, y, r.status); return null; }
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(f, buf);
  return buf;
}
function findChrome() {
  const cands = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return cands.find(p => p && fs.existsSync(p)) || null;
}
/** 타일 SVG 를 크롬 헤드리스로 찍어 PNG 한 장으로. 실패하면 null (타일을 그대로 씀) */
function rasterizeBackground(tilesInner, outDir) {
  const chrome = findChrome();
  if (!chrome || ARGS.tiles) return null;
  const bgSvg = path.join(outDir, '_bg.svg'), bgPng = path.join(outDir, '_bg.png');
  fs.writeFileSync(bgSvg, `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><filter id="sat" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="${SAT.saturate}"/><feComponentTransfer><feFuncR type="linear" slope="${SAT.slope}" intercept="${SAT.intercept}"/><feFuncG type="linear" slope="${SAT.slope}" intercept="${SAT.intercept}"/><feFuncB type="linear" slope="${SAT.slope}" intercept="${SAT.intercept}"/></feComponentTransfer></filter></defs><rect width="${W}" height="${H}" fill="${C.sea}"/><g filter="url(#sat)">${tilesInner}</g></svg>`);
  const dsf = F.bgScale || 1.5;                      // 1.5배(2880×1620). 2 로 올리면 PNG 가 7MB 를 넘습니다
  try {
    execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--force-device-scale-factor=${dsf}`, `--window-size=${W},${H}`, `--screenshot=${bgPng}`, 'file:///' + bgSvg.replace(/\\/g, '/')], { stdio: 'ignore', timeout: 120000 });
    const png = fs.readFileSync(bgPng);
    fs.unlinkSync(bgSvg);
    console.log(`  바탕 PNG ${(png.length / 1e6).toFixed(2)} MB (크롬, ${dsf}배)`);
    return png.toString('base64');
  } catch (e) { console.warn('  ⚠ 바탕 PNG 실패 — 타일을 그대로 씁니다:', e.message); return null; }
}
async function tilesSvg() {
  const x0 = Math.floor(originX / 256), y0 = Math.floor(originY / 256);
  const x1 = Math.floor((originX + W / scale) / 256), y1 = Math.floor((originY + H / scale) / 256);
  const out = [];
  let n = 0;
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    const buf = await fetchTile(tx, ty); if (!buf) continue; n++;
    const px = (tx * 256 - originX) * scale, py = (ty * 256 - originY) * scale, sz = 256 * scale;
    const uri = 'data:image/jpeg;base64,' + buf.toString('base64');
    out.push(`<image x="${px.toFixed(2)}" y="${py.toFixed(2)}" width="${(sz + 0.5).toFixed(2)}" height="${(sz + 0.5).toFixed(2)}" preserveAspectRatio="none" xlink:href="${uri}"/>`);
  }
  console.log(`  위성 타일 ${n}장 (z${Z})`);
  return out.join('\n');
}

/* ── 글 줄바꿈 (대략적 폭 계산: 한글 0.95em · 영숫자 0.55em) ─────────── */
const charW = (ch, fs) => (/[ᄀ-ᇿ　-鿿가-힯＀-￯]/.test(ch) ? 0.95 : /[ .,·()\-]/.test(ch) ? 0.32 : 0.56) * fs;
const textW = (s, fs) => [...s].reduce((a, ch) => a + charW(ch, fs), 0);
function wrap(s, fs, maxW) {
  const words = s.split(' '); const lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (textW(t, fs) <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  /* 한 단어가 너무 길면 글자 단위로 자름 */
  return lines.flatMap(l => {
    if (textW(l, fs) <= maxW) return [l];
    const out = []; let c = '';
    for (const ch of l) { if (textW(c + ch, fs) > maxW) { out.push(c); c = ch; } else c += ch; }
    if (c) out.push(c); return out;
  });
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ── 사업지 설명 상자 ─────────────────────────────────────────────── */
const FONT = "Pretendard, 'Malgun Gothic', sans-serif";
function zoneBox(z, i) {
  const { x, w } = z.box;
  const BX = Object.assign({ pad: 20, fsT: 24, fsP: 16, fsI: 17, lh: 24, rowGap: 5, ic: 36 }, (cfg.style && cfg.style.box) || {});
  const { pad, fsT, fsP, fsI, lh, rowGap, ic } = BX;   // ic = 항목 아이콘 크기 (담당자: 36~40px)
  const textX = x + pad + ic + 10;
  const items = z.items.map(t => ({ icon: typeof t === 'string' ? null : t.icon, lines: wrap(typeof t === 'string' ? t : t.text, fsI, x + w - pad - textX) }));
  const rowH = (it) => Math.max(ic, it.lines.length * lh);
  const bodyH = items.reduce((a, it) => a + rowH(it) + rowGap, 0) - rowGap;
  const headH = pad + fsT + 6 + fsP + 12;                  // 제목 + 장소 + 구분선까지
  const h = Math.round(headH + 14 + bodyH + pad);
  const y = z.box.y ?? z.box.top ?? (z.box.bottom - h);    // top 또는 bottom 으로 맞춤
  const num = z.num || String(i + 1).padStart(2, '0');
  const sc = z.safety && AURI_COLORS[z.safety] ? `rgb(${AURI_COLORS[z.safety].rgb.join(',')})` : C.main;   // 안전사고 유형 색 (자살 청·범죄 녹·생활안전 보라)
  const out = [];
  out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${C.box}" opacity="0.96" stroke="${C.line}" stroke-width="1"/>`);
  out.push(`<path d="M${x + 6} ${y}H${x}V${y + h}H${x + 6}Z" fill="${sc}"/>`);
  let cy = y + pad + fsT - 5;
  out.push(`<text x="${x + pad}" y="${cy}" font-family="${FONT}" font-size="${fsT}" font-weight="700" fill="${C.text}"><tspan fill="${sc}" font-size="${fsT - 3}">${num}</tspan><tspan dx="8">${esc(z.type)}</tspan></text>`);
  cy += fsP + 6;
  out.push(`<text x="${x + pad}" y="${cy}" font-family="${FONT}" font-size="${fsP}" fill="${C.sub}">${esc(z.place)}</text>`);
  cy += 12;
  out.push(`<line x1="${x + pad}" y1="${cy}" x2="${x + w - pad}" y2="${cy}" stroke="#CCCCCC" stroke-width="1"/>`);
  cy += 14;
  for (const it of items) {
    const rh = rowH(it);
    const g = it.icon && ITEM_ICONS[it.icon];
    out.push(`<g transform="translate(${x + pad} ${cy + (rh - ic) / 2}) scale(${ic / 40})"><rect width="40" height="40" rx="8" fill="${C.ink}"/>${g || ''}</g>`);
    const firstY = cy + (rh - it.lines.length * lh) / 2 + fsI - 1;   // 아이콘 세로 중앙에 글 묶음 맞춤
    it.lines.forEach((l, k) => out.push(`<text x="${textX}" y="${(firstY + k * lh).toFixed(1)}" font-family="${FONT}" font-size="${fsI}" fill="${C.text}">${esc(l)}</text>`));
    cy += rh + rowGap;
  }
  return { svg: out.join('\n'), h, rect: { x, y, w, h } };
}

/* 지시선 — 꺾임 최대 1번, 모두 수직·수평.
   · 지점이 상자 세로 범위 안이면: 옆 변에서 수평 직선 (꺾임 0)
   · 지점이 상자 가로 범위 안이면: 위/아래 변에서 수직 직선 (꺾임 0)
   · 그 밖: 옆 변의 제목 줄 높이(sy)에서 수평으로 나가 지점 x 에서 한 번 꺾어 수직  */
function leader(rect, anchor, noDot) {
  const [ax, ay] = anchor;
  const right = ax > rect.x + rect.w;
  let d;
  if (ay >= rect.y + 14 && ay <= rect.y + rect.h - 14) {
    const sx = right ? rect.x + rect.w : rect.x;
    d = `M${sx} ${ay.toFixed(1)}H${ax.toFixed(1)}`;
  } else if (ax >= rect.x + 14 && ax <= rect.x + rect.w - 14) {
    const sy = ay > rect.y ? rect.y + rect.h : rect.y;
    d = `M${ax.toFixed(1)} ${sy}V${ay.toFixed(1)}`;
  } else {
    const sx = right ? rect.x + rect.w : rect.x;
    const top = rect.y + 38, bot = rect.y + rect.h - 38;      // 제목 줄 또는 마지막 줄 높이 중 지점에 가까운 쪽에서 나감
    const sy = Math.abs(ay - top) <= Math.abs(ay - bot) ? top : bot;
    d = `M${sx} ${sy}H${ax.toFixed(1)}V${ay.toFixed(1)}`;
  }
  return `<path d="${d}" fill="none" stroke="#FFFFFF" stroke-width="4" opacity="0.75" stroke-linejoin="round"/>
<path d="${d}" fill="none" stroke="${C.ink}" stroke-width="1.4" stroke-linejoin="round"/>` + (noDot ? '' : `
<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="7" fill="#FFFFFF" stroke="${C.ink}" stroke-width="1.4"/>
<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="3.2" fill="${C.main}"/>`);
}

function anchorDot([ax, ay], id) {
  return `<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="7" fill="#FFFFFF" stroke="${C.ink}" stroke-width="1.4"/><circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="3.2" fill="${C.main}"/><text x="${(ax + 10).toFixed(1)}" y="${(ay - 8).toFixed(1)}" font-size="13" font-weight="700" fill="${C.main}">${id}</text>`;
}
/* 동선 화살표 — 부드러운 곡선(카드멀-롬) */
function smoothPath(pts) {
  if (pts.length < 3) return 'M' + pts.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L');
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}
const ROUTE_STYLE = {
  patrol: { color: C.main, w: 4, dash: '2 9' },
  link: { color: C.navy, w: 5, dash: '12 8' },
  yellow: { color: '#F2C400', w: 5, dash: null, noHead: true },
  reddash: { color: '#E03C3C', w: 4, dash: '3 8', noHead: true },
};
/* 도로 꼭짓점(px) 목록 — 검정 화살표를 초안 자리가 아니라 우리 지도의 도로 위로 옮길 때 씁니다 */
let roadVertsPx = null;
function snapToRoad([x, y], maxPx) {
  if (!roadVertsPx) roadVertsPx = roads.rings5179.flatMap(r => r.map(from5179));
  let best = null, bd = maxPx * maxPx;
  for (const v of roadVertsPx) { const dx = v[0] - x, dy = v[1] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = v; } }
  return best || [x, y];
}
function routeSvg(r) {
  const st = ROUTE_STYLE[r.style] || ROUTE_STYLE.link;
  let pts = r.points.map(p => r.draftPx ? draftToPx(p) : r.lnglat ? toPx(p) : from5179(p));
  if (r.snapM) {                                   // 초안과 우리 지도의 바탕이 달라, 도로에 붙입니다
    const snapped = pts.map(p => snapToRoad(p, r.snapM / mPerPx));
    pts = snapped.filter((p, i) => i === 0 || Math.hypot(p[0] - snapped[i - 1][0], p[1] - snapped[i - 1][1]) > 2);
    if (pts.length < 2) pts = snapped.slice(0, 2);
    /* 도로 가장자리 꼭짓점을 번갈아 잡아 잘게 흔들리므로 양끝은 두고 두 번 둥글립니다 */
    for (let k = 0; k < 2 && pts.length > 2; k++) { const o = [pts[0]]; for (let i = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1]; if (i > 0) o.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25]); if (i < pts.length - 2) o.push([p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]); } o.push(pts[pts.length - 1]); pts = o; }
  }
  const d = smoothPath(pts);
  const heads = r.heads || (st.noHead ? [false, false] : [false, true]);
  const head = (tip, from) => {        // tip 을 꼭짓점으로, from→tip 방향의 삼각형
    const L = st.w * 3.2, Wd = st.w * 1.9;
    const ang = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
    const bx = tip[0] - Math.cos(ang) * L, by = tip[1] - Math.sin(ang) * L;
    const nx = -Math.sin(ang) * Wd, ny = Math.cos(ang) * Wd;
    return `<path d="M${tip[0].toFixed(1)} ${tip[1].toFixed(1)}L${(bx + nx).toFixed(1)} ${(by + ny).toFixed(1)}L${(bx - nx).toFixed(1)} ${(by - ny).toFixed(1)}Z" fill="${st.color}" stroke="#FFFFFF" stroke-width="1.5" stroke-linejoin="round"/>`;
  };
  const n = pts.length;
  return `<path d="${d}" fill="none" stroke="#FFFFFF" opacity="0.8" stroke-width="${st.w + 4}" stroke-linecap="round"/>
<path d="${d}" fill="none" stroke="${st.color}" stroke-width="${st.w}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''} stroke-linecap="round"/>
${heads[0] ? head(pts[0], pts[1]) : ''}${heads[1] ? head(pts[n - 1], pts[n - 2]) : ''}`;
}

/* ── 범례·축척·제목 ──────────────────────────────────────────────── */
function legendSvg2() {
  const LP = cfg.legendPos; if (!LP || !(cfg.legend || []).length) return { svg: '', rect: null };
  const w = LP.w || 440, fs = LP.fs || 14, rowH = LP.rowH || 24, pad = 12;
  const rows = [...cfg.legend, ...(hotspots.length && !cfg.legend.some(r => r.kind === 'hotspot') ? [{ kind: 'hotspot', label: '주요 거점 — 중점 분야 밀도가 함께 높은 지점 (자동 추출)' }] : [])];
  const h = rows.length * rowH + pad * 2 - 4;
  if (LP.below && rectOf[LP.below]) LP.y = rectOf[LP.below].y + rectOf[LP.below].h + (LP.gap ?? 12);   // 상자 아래에 붙이기 (키맵과 같은 방식)
  const x = LP.x ?? (W - 60 - w), y = LP.y ?? (LP.bottom - h);
  const out = [`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#fff" fill-opacity="0.96" stroke="${C.line}" stroke-width="1"/>`];
  rows.forEach((r, i) => {
    const cy = y + pad + 10 + i * rowH, lx = x + pad, sw = 44;
    let g = '';
    switch (r.kind) {
      case 'multi': g = [0, 1].map(k => `<circle cx="${lx + 13 + k * 18}" cy="${cy}" r="8.5" fill="#fff" stroke="${C.ink}" stroke-width="1.4"/><text x="${lx + 13 + k * 18}" y="${cy + 4}" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="700" fill="${C.ink}">${k + 1}</text>`).join(''); break;
      case 'link': g = `<line x1="${lx}" y1="${cy}" x2="${lx + sw}" y2="${cy}" stroke="${C.navy}" stroke-width="4" stroke-dasharray="7 5" stroke-linecap="round"/><path d="M${lx + sw + 2} ${cy}l-8 -4.5v9z" fill="${C.navy}"/><path d="M${lx - 2} ${cy}l8 -4.5v9z" fill="${C.navy}"/>`; break;
      case 'patrol': g = `<line x1="${lx}" y1="${cy}" x2="${lx + sw}" y2="${cy}" stroke="${C.main}" stroke-width="3.5" stroke-dasharray="2 6" stroke-linecap="round"/><path d="M${lx + sw + 2} ${cy}l-8 -4.5v9z" fill="${C.main}"/><path d="M${lx - 2} ${cy}l8 -4.5v9z" fill="${C.main}"/>`; break;
      case 'survey': g = `<line x1="${lx}" y1="${cy}" x2="${lx + sw}" y2="${cy}" stroke="${SURVEY_COLOR}" stroke-width="1.6"/>`; break;
      case 'zone': g = `<rect x="${lx}" y="${cy - 8}" width="${sw}" height="16" fill="#fff" fill-opacity=".3" stroke="${C.main}" stroke-width="2.6"/>`; break;
      case 'yellow': g = `<line x1="${lx}" y1="${cy}" x2="${lx + sw}" y2="${cy}" stroke="#F2C400" stroke-width="5" stroke-linecap="round"/>`; break;
      case 'reddash': g = `<line x1="${lx}" y1="${cy}" x2="${lx + sw}" y2="${cy}" stroke="#E03C3C" stroke-width="4" stroke-dasharray="3 8" stroke-linecap="round"/>`; break;
      case 'zonepoly': { const c = AURI_COLORS[r.key] ? AURI_COLORS[r.key].rgb : [128, 128, 128]; const col = `rgb(${c.join(',')})`; g = `<rect x="${lx}" y="${cy - 8}" width="${sw}" height="16" fill="${col}" opacity=".13"/><rect x="${lx}" y="${cy - 8}" width="${sw}" height="16" fill="none" stroke="${col}" stroke-width="2.4"/>`; break; }
      case 'poi': g = `<circle cx="${lx + sw / 2}" cy="${cy}" r="6" fill="#E03C3C" stroke="#fff" stroke-width="2"/>`; break;
      case 'hotspot': { const hx = lx + sw / 2; g = `<path d="M${hx} ${cy - 9}L${hx + 9} ${cy}L${hx} ${cy + 9}L${hx - 9} ${cy}Z" fill="${C.ink}" stroke="#fff" stroke-width="1.5"/>`; break; }
      case 'heat': { const keys = r.keys || [r.key]; const each = Math.floor((sw - (keys.length - 1) * 3) / keys.length); g = keys.map((k, j) => `<rect x="${lx + j * (each + 3)}" y="${cy - 8}" width="${each}" height="16" fill="url(#lg-${k})"/>`).join(''); break; }
    }
    out.push(g, `<text x="${lx + sw + 12}" y="${cy + 5}" font-family="${FONT}" font-size="${fs}" fill="${C.text}">${esc(r.label)}</text>`);
  });
  return { svg: out.join('\n'), rect: { x, y, w, h } };
}
function legendSvg(x, y) {
  const rows = cfg.legend || [];
  const w = 250, rowH = 24, h = rows.length * rowH + 22;
  const out = [`<g id="legend"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#fff" fill-opacity="0.94" stroke="${C.line}" stroke-width="1"/>`];
  rows.forEach((r, i) => {
    const cy = y + 16 + i * rowH, lx = x + 14;
    let sw = '';
    switch (r.kind) {
      case 'survey': sw = `<rect x="${lx}" y="${cy - 7}" width="34" height="14" fill="#fff" fill-opacity=".4" stroke="${C.main}" stroke-width="2.5"/>`; break;
      case 'umd': sw = `<line x1="${lx}" y1="${cy}" x2="${lx + 34}" y2="${cy}" stroke="${C.umd}" stroke-width="1.8" stroke-dasharray="7 4"/>`; break;
      case 'sgg': sw = `<line x1="${lx}" y1="${cy}" x2="${lx + 34}" y2="${cy}" stroke="${C.sgg}" stroke-width="2.6"/>`; break;
      case 'patrol': sw = `<line x1="${lx}" y1="${cy}" x2="${lx + 34}" y2="${cy}" stroke="${C.main}" stroke-width="4" stroke-dasharray="2 8" stroke-linecap="round"/>`; break;
      case 'link': sw = `<line x1="${lx}" y1="${cy}" x2="${lx + 34}" y2="${cy}" stroke="${C.navy}" stroke-width="5" stroke-dasharray="10 7" stroke-linecap="round"/>`; break;
      case 'building': sw = `<rect x="${lx + 4}" y="${cy - 6}" width="12" height="12" fill="${C.building}"/><rect x="${lx + 19}" y="${cy - 4}" width="10" height="10" fill="${C.building}"/>`; break;
      case 'road': sw = `<rect x="${lx}" y="${cy - 4}" width="34" height="8" fill="${C.road}" stroke="${C.roadLine}"/>`; break;
      case 'water': sw = `<rect x="${lx}" y="${cy - 6}" width="34" height="12" fill="${C.water}"/>`; break;
      case 'farm': sw = `<rect x="${lx}" y="${cy - 6}" width="34" height="12" fill="${C.farm}"/>`; break;
      case 'survey-ref': sw = `<line x1="${lx}" y1="${cy}" x2="${lx + 34}" y2="${cy}" stroke="${C.ink}" stroke-width="1.4" stroke-dasharray="5 4"/>`; break;
      case 'heat': { sw = `<rect x="${lx}" y="${cy - 6}" width="34" height="12" fill="url(#lg-${r.key})"/>`; break; }
    }
    out.push(sw, `<text x="${lx + 46}" y="${cy + 5}" font-family="${FONT}" font-size="14" fill="${C.text}">${esc(r.label)}</text>`);
  });
  out.push('</g>');
  return { svg: out.join('\n'), w, h };
}
function scaleBar(x, y) {
  const m = F.widthMeters >= 8000 ? 1000 : 500, px = m / mPerPx;
  return `<g id="scale"><rect x="${x}" y="${y}" width="${px.toFixed(1)}" height="6" fill="${C.ink}"/><rect x="${x}" y="${y}" width="${(px / 2).toFixed(1)}" height="6" fill="#fff" stroke="${C.ink}" stroke-width="1"/>
<text x="${x}" y="${y - 5}" font-family="${FONT}" font-size="12" fill="${C.ink}">0</text><text x="${(x + px).toFixed(1)}" y="${y - 5}" text-anchor="end" font-family="${FONT}" font-size="12" fill="${C.ink}">${m}m</text></g>`;
}
/* v3 방위표 — 원 + 중심에서 위로 선 + N (담당자 수정본) */
function northCircle(x, y) {
  return `<g id="north" transform="translate(${x} ${y})"><circle r="27" fill="none" stroke="${C.ink}" stroke-width="1.5"/><line x1="0" y1="0" x2="0" y2="-26.5" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/><text x="0" y="-33" text-anchor="middle" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.ink}">N</text></g>`;
}
function northArrow(x, y) {
  return `<g id="north" transform="translate(${x} ${y})"><path d="M0 -22L9 10 0 4 -9 10Z" fill="${C.ink}"/><path d="M0 -22L-9 10 0 4Z" fill="#fff" stroke="${C.ink}" stroke-width="1"/><text x="0" y="26" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="700" fill="${C.ink}">N</text></g>`;
}

/* ════════════════════════════════════════════════════════════════════
   조립
   ════════════════════════════════════════════════════════════════════ */
const outDir = path.join(ROOT, 'output/overview-map', cfg.region);
fs.mkdirSync(outDir, { recursive: true });
const tilesRaw = await tilesSvg();
const bg64 = rasterizeBackground(tilesRaw, outDir);
const tiles = bg64 ? `<image x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" xlink:href="data:image/png;base64,${bg64}"/>` : tilesRaw;
const frameRect = `M0 0H${W}V${H}H0Z`;
const landAll = umd.paths.join('') || sgg.paths.join('');
const P = (arr) => arr.length ? `<path d="${arr.join('')}"/>` : '';

const titleW = Math.max(560, textW(cfg.title, 30) + 60, textW(cfg.subtitle || '', 15) + 60).toFixed(0);   // 부제가 길면(목포·포천·사천) 제목 상자도 넓게

/* ════════════════════════════════════════════════════════════════════
   v3 — 담당자 금천구 수정본 규칙 (v3.mjs 머리 주석 참고). style.v3 또는 --v3 로 켭니다.
   ① 구역을 도로 블록으로 다시 그림 ② 좌·우 열 배치 + 읽는 순서 번호 + 가장자리 번호 원
   ③ 키맵·범례 우하단 ⑤ 시설·지명 라벨 겹침 회피. 상자 글(zoneBox)은 그대로.
   ════════════════════════════════════════════════════════════════════ */
const IS_V3 = !!((cfg.style && cfg.style.v3) || ARGS.v3);
let v3 = null;
if (IS_V3 && !DEBUG_GRID) {
  const ZO = Object.assign({ debug: !!ARGS.debug }, (cfg.style && cfg.style.zoneFit) || {});
  const pgPx = (pg) => pg.draftPx ? pg.draftPx.map(draftToPx) : pg.lnglat ? pg.lnglat.map(toPx) : pg.epsg5179.map(from5179);
  const poiPx = (cfg.pois || []).map(p => ({ name: p.name, px: anchorPx(p) }));
  /* 조각(AURI 다각형 하나씩) → 같은 지역끼리 묶기 → 모양 잡기 (v3.mjs 머리 주석) */
  const parts = []; cfg.zones.forEach((z, zi) => (z.polygons || []).forEach(pg => { const ring = pgPx(pg); if (ring.length >= 3) { const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]); const small = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 150; parts.push({ zi, ring, place: (z.place || '').replace(/[s·()~,]/g, '').replace(/(일대|인근)$/, ''), keep: z.fit === false || pg.fit === false, kind: pg.fitKind || z.fitKind || (/교차로/.test(z.type || '') && small && Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 1.6 * Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) ? 'intersection' : 'blocks'), minRatio: pg.minRatio }); } }));
  const VB = V3.makeBase(W, H, { roads: roads.rings5179.map(r => r.map(from5179)), river: river.rings5179.map(r => r.map(from5179)), stream: stream.rings5179.map(r => r.map(from5179)), lake: lake.rings5179.map(r => r.map(from5179)), buildings: bldg.rings5179.map(r => r.map(from5179)), farms: farm.rings5179.map(r => r.map(from5179)), land: umd.rings5179.length ? umd.rings5179.map(r => r.map(from5179)) : [] }, 2);
  const SAME = (cfg.style && cfg.style.sameIoU) ?? 0.66; const { groups, pairs } = V3.groupParts(W, H, parts, SAME);
  pairs.forEach(p => console.log(`  겹침 ${(p.iou * 100).toFixed(0)}% ${cfg.zones[parts[p.i].zi].num}↔${cfg.zones[parts[p.j].zi].num}${p.same ? ' → 같은 지역' : ''}`));
  groups.forEach(G => { const ps = G.idx.map(i => parts[i]); const f = V3.fitPart(VB, G.ring, { ...ZO, kind: ps.every(p => p.kind === 'intersection') ? 'intersection' : 'blocks', keep: ps.some(p => p.keep), ...(ps.some(p => p.minRatio) ? { minRatio: ps.find(p => p.minRatio).minRatio, minIoU: 0.25 } : {}), simplify }); G.rings = f.rings; G.raw = G.ring; console.log(`  구역 ${G.members.map(m => cfg.zones[m].num).join('')} ${cfg.zones[G.members[0]].type}: ${f.note}`); });
  /* 사업지마다 대표 조각(가장 넓은 것) — 상자 열·번호 순서·지시선이 이 조각을 따라감 */
  const areaOf = (G) => G.rings.reduce((t, r) => t + V3.ringArea(r), 0); const inView = (G) => { const c = V3.centroidOf(G.rings); return c[0] > 0 && c[0] < W && c[1] > 0 && c[1] < H; };
  const mainOf = cfg.zones.map((z, zi) => groups.filter(G => G.members.includes(zi)).sort((p, q) => (inView(q) - inView(p)) || areaOf(q) - areaOf(p))[0] || null);
  const zrings = mainOf.map(G => G ? G.rings : []);

  /* 상자 높이 → 열 배치. 넘치면 글자를 조금씩 줄임 */
  const boxW = (cfg.zones[0] && cfg.zones[0].box && cfg.zones[0].box.w) || 440;
  const LPx = cfg.legendPos || {}; const lpRowH = LPx.rowH || 24;
  if (groups.some(G => G.members.length > 1) && cfg.legend && !cfg.legend.some(r => r.kind === 'multi')) { const k = cfg.legend.findIndex(r => r.kind !== 'zonepoly'); cfg.legend.splice(k < 0 ? cfg.legend.length : k, 0, { kind: 'multi', label: '번호 여러 개 — 같은 구역에 여러 분야 사업' }); }
  const legendRows = (cfg.legend || []).length + (hotspots.length && !(cfg.legend || []).some(r => r.kind === 'hotspot') ? 1 : 0);
  const legendH = legendRows ? legendRows * lpRowH + 24 - 4 : 0;
  const keymapH = (cfg.keymap && cfg.keymap.h) || 110;
  const heights = () => cfg.zones.map((z, i) => zoneBox({ ...z, box: { x: 60, top: 0, w: boxW } }, i).h);
  const B0 = Object.assign({ pad: 20, fsT: 24, fsP: 16, fsI: 17, lh: 24, rowGap: 5, ic: 36 }, (cfg.style && cfg.style.box) || {}); cfg.style = cfg.style || {};
  const memberSets = groups.filter(G => G.members.length > 1).map(G => G.members); let lay = null;
  for (const k of [1, 0.96, 0.92, 0.88, 0.84, 0.8, 0.76, 0.72]) { cfg.style.box = Object.fromEntries(Object.entries(B0).map(([q, x]) => [q, +(x * k).toFixed(1)])); lay = V3.layoutColumns(zrings.map((r, i) => ({ rings: r, h: heights()[i] })), { W, H, boxW, margin: 60, top: 150, gap: 11, bottom: 30, keymapH, legendH }, memberSets); if (!lay.overflow) { if (k < 1) console.log(`  상자 글자 ${Math.round(k * 100)}%`); break; } }
  if (lay.overflow) console.warn('  ⚠ 상자가 열에서 넘칩니다 — 항목을 손보세요');
  const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮';
  /* 상자·제목·키맵·범례 밑으로 들어간 구역은 잘라냅니다 (가장자리 10px 는 겹쳐도 둠 — 담당자 수정본도 그 정도는 겹침) */
  const shrink = (r, d) => ({ x: r.x + d, y: r.y + d, w: r.w - 2 * d, h: r.h - 2 * d });
  const blockRects = [...lay.boxes.map(b => shrink(b, 10)), shrink({ x: 40, y: 36, w: +titleW, h: 92 }, 6)];
  if (cfg.keymap) blockRects.push(shrink({ x: lay.keymap.x, y: lay.keymap.y, w: boxW, h: keymapH }, 10));
  if (legendRows) blockRects.push(shrink({ x: lay.legend.x, y: lay.legend.y, w: boxW, h: legendH }, 10));
  groups.forEach(G => { const c = V3.clipRingsOutside(W, H, G.rings, blockRects, simplify); G.hidden = !c.length; G.rings = c; if (G.hidden) console.warn(`  ⚠ 구역 ${G.members.map(m => cfg.zones[m].num).join('')} 한 곳이 상자·화면 밖에 가려짐`); });
  cfg.zones.forEach((z, i) => { const b = lay.boxes[i]; z.box = { x: b.x, top: b.y, w: boxW }; z.num = CIRC[b.num - 1] || String(b.num); z._v3 = { label: String(b.num), box: b, marker: null, extra: [] }; });
  /* 번호 원 — 조각마다 하나씩. 사업지의 대표 조각에만 지시선. 같은 지역으로 묶인 조각은 안쪽에 번호를 나란히(상자에서 가까운 쪽부터, 지시선이 엇갈리지 않는 순서) */
  groups.forEach(G => { G.members.sort((p, q) => lay.boxes[p].num - lay.boxes[q].num); G.first = G.members[0]; });
  const visMain = cfg.zones.map((z, zi) => groups.filter(G => G.members.includes(zi) && !G.hidden).sort((p, q) => (q === mainOf[zi]) - (p === mainOf[zi]) || areaOf(q) - areaOf(p))[0] || null);
  groups.filter(G => !G.hidden).forEach(G => {
    if (G.members.length === 1) { const zi = G.members[0], b = lay.boxes[zi]; const pt = V3.placeMarker(G.rings, b, 20); if (visMain[zi] === G) cfg.zones[zi]._v3.marker = pt; else cfg.zones[zi]._v3.extra.push(pt); return; }
    const D = 41, n = G.members.length, [cx, cy] = V3.innerSpot(G.rings, (n - 1) * D, poiPx.map(p => p.px)); const dist = (m) => { const b = lay.boxes[m]; return cy >= b.y + 14 && cy <= b.y + b.h - 14 ? 0 : Math.min(Math.abs(cy - b.y - 38), Math.abs(cy - b.y - b.h + 38)); };
    const Ls = G.members.filter(m => lay.boxes[m].col === 'L').sort((p, q) => dist(p) - dist(q)), Rs = G.members.filter(m => lay.boxes[m].col !== 'L').sort((p, q) => dist(q) - dist(p));
    [...Ls, ...Rs].forEach((m, k) => { const pt = [cx + (k - (n - 1) / 2) * D, cy]; if (visMain[m] === G) cfg.zones[m]._v3.marker = pt; else cfg.zones[m]._v3.extra.push(pt); }); });
  cfg.zones.forEach((z) => { if (!z._v3.marker) { console.warn(`  ⚠ 사업지 ${z.num} 번호 원을 놓을 구역이 없음`); z._v3.marker = [W / 2, H / 2]; z._v3.noLeader = true; } });
  /* 번호 원끼리 겹치면 세로로 조금 밀어 떼어 놓음 (묶음 안의 나란한 원은 그대로) */
  { const single = []; cfg.zones.forEach(z => { single.push({ z, p: z._v3.marker, set: q => { z._v3.marker = q; } }); z._v3.extra.forEach((e, k) => single.push({ z, p: e, set: q => { z._v3.extra[k] = q; } })); }); const lock = new Set(); groups.filter(G => G.members.length > 1).forEach(G => G.members.forEach(m => { const z = cfg.zones[m]; single.forEach(o => { if (o.z === z && G.rings.some(r => V3.pointIn(o.p, r))) lock.add(o); }); }));
    for (let it = 0; it < 30; it++) { let mv = false; for (let i = 0; i < single.length; i++) for (let j = i + 1; j < single.length; j++) { const P = single[i], Q = single[j], d = Math.hypot(P.p[0] - Q.p[0], P.p[1] - Q.p[1]); if (d >= 39 || (lock.has(P) && lock.has(Q))) continue; const t = lock.has(P) ? Q : lock.has(Q) ? P : (P.p[1] <= Q.p[1] ? Q : P), o = t === P ? Q : P; const ux = t.p[0] - o.p[0], uy = t.p[1] - o.p[1], L = Math.hypot(ux, uy); const q = L > 1 ? [o.p[0] + ux / L * 40, o.p[1] + uy / L * 40] : [o.p[0], o.p[1] + 40]; t.p = q; t.set(q); mv = true; } if (!mv) break; } }
  if (cfg.keymap) Object.assign(cfg.keymap, { x: lay.keymap.x, y: lay.keymap.y, w: boxW, h: keymapH, below: undefined });
  if (legendRows) cfg.legendPos = Object.assign({}, LPx, { x: lay.legend.x, y: lay.legend.y, w: boxW, bottom: undefined, below: undefined });

  /* 라벨 자리 — 상자·제목·키맵·범례는 단단한 장애물, 번호 원·시설 점은 무른 장애물 */
  const hard = [...lay.boxes.map(b => ({ x: b.x, y: b.y, w: b.w, h: b.h })), { x: 40, y: 36, w: +titleW, h: 92 }];
  if (cfg.keymap) hard.push({ x: lay.keymap.x, y: lay.keymap.y, w: boxW, h: keymapH });
  if (legendRows) hard.push({ x: lay.legend.x, y: lay.legend.y, w: boxW, h: legendH });
  const markerRects = cfg.zones.flatMap(z => [z._v3.marker, ...z._v3.extra].map(p => ({ x: p[0] - 20, y: p[1] - 20, w: 40, h: 40 })));
  const dotRects = poiPx.map(p => ({ x: p.px[0] - 8, y: p.px[1] - 8, w: 16, h: 16 }));
  const leaderRects = cfg.zones.flatMap(z => { const b = z._v3.box, [mx, my] = z._v3.marker; const right = mx > b.x + b.w; const sx = right ? b.x + b.w : b.x;
    if (my >= b.y + 14 && my <= b.y + b.h - 14) return [{ x: Math.min(sx, mx), y: my - 4, w: Math.abs(sx - mx), h: 8 }];
    if (mx >= b.x + 14 && mx <= b.x + b.w - 14) { const sy = my > b.y ? b.y + b.h : b.y; return [{ x: mx - 4, y: Math.min(sy, my), w: 8, h: Math.abs(sy - my) }]; }
    const top = b.y + 38, bot = b.y + b.h - 38; const sy = Math.abs(my - top) <= Math.abs(my - bot) ? top : bot;
    return [{ x: Math.min(sx, mx), y: sy - 4, w: Math.abs(sx - mx), h: 8 }, { x: mx - 4, y: Math.min(sy, my), w: 8, h: Math.abs(sy - my) }]; });
  /* 주요 거점 라벨도 같은 규칙으로 자리를 잡습니다 (마름모 15px 라 점 대신 반경 17 의 장애물) */
  const hotPx = hotspots.map((h, i) => { const [x, y] = from5186([h.x, h.y]); const top = Object.entries(h.parts).sort((a, b) => b[1] - a[1]).filter(e => e[1] >= 0.15).map(e => AURI_COLORS[e[0]].label).join('·'); return { name: `거점 ${String.fromCharCode(65 + i)} · ${top}`, px: [x, y], r: 17 }; });
  const hotRects = hotPx.map(p => ({ x: p.px[0] - 17, y: p.px[1] - 17, w: 34, h: 34 }));
  const hot = V3.placePoiLabels(hotPx, [...hard, ...markerRects, ...dotRects, ...leaderRects, ...hotRects], textW, W, H, { fs: 12, gap: 20 });
  const pois = V3.placePoiLabels(poiPx, [...hard, ...markerRects, ...dotRects, ...leaderRects, ...hotRects, ...hot.map(p => p.label.rect)], textW, W, H);
  const labelsIn = (cfg.labels || []).map(l => ({ ...l, px: anchorPx(l) }));
  const labels = V3.placeNameLabels(labelsIn, groups.flatMap(G => G.rings), hard, [...markerRects, ...dotRects, ...leaderRects, ...hotRects, ...hot.map(p => p.label.rect), ...pois.map(p => p.label.rect)], textW, W, H, { fs: 20, letterSpacing: 6, maxShift: 200 });
  labels.forEach(l => { if (!l.at) console.warn(`  ⚠ 지명 "${l.text}" 자리 없음 → 뺌`); else if (l.moved > 1) console.log(`  지명 "${l.text}" ${Math.round(l.moved)}px 옮김`); });
  /* 상자 밑에 깔린 시설은 뺌 */ const under = (p) => hard.some(r => p.px[0] > r.x - 4 && p.px[0] < r.x + r.w + 4 && p.px[1] > r.y - 4 && p.px[1] < r.y + r.h + 4) || p.px[0] < 6 || p.px[0] > W - 6 || p.px[1] < 6 || p.px[1] > H - 6;
  v3 = { pois: pois.filter(p => !under(p)), hot, labels: labels.filter(l => l.at), groups: groups.filter(G => !G.hidden) };
}

const zoneBoxes = []; const rectOf = {};
cfg.zones.forEach((z, i) => {
  if (z.box.below) { const r = rectOf[z.box.below]; if (!r) throw new Error(z.id + ': below 대상 ' + z.box.below + ' 이 먼저 와야 합니다'); z.box.top = r.y + r.h + (z.box.gap ?? 12); }
  const b = zoneBox(z, i); rectOf[z.id] = b.rect; zoneBoxes.push({ z, ...b });
});


/* 디버그 격자 — 100m 마다 EPSG:5179 좌표를 적어 사업지 좌표를 고를 때 씁니다 */
let gridSvg = '';
if (DEBUG_GRID) {
  const c0 = proj4(WGS, P5179, [cLng, cLat]);
  const step = 100, n = Math.ceil(F.widthMeters / step / 2) + 2;
  const g = [];
  for (let i = -n; i <= n; i++) {
    const gx = Math.round(c0[0] / step + i) * step, gy = Math.round(c0[1] / step + i) * step;
    const a = from5179([gx, c0[1] - 5000]), b = from5179([gx, c0[1] + 5000]);
    g.push(`<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="#00E5FF" stroke-width="${gx % 500 ? 0.5 : 1.2}"/>`);
    const c = from5179([c0[0] - 5000, gy]), d = from5179([c0[0] + 5000, gy]);
    g.push(`<line x1="${c[0].toFixed(1)}" y1="${c[1].toFixed(1)}" x2="${d[0].toFixed(1)}" y2="${d[1].toFixed(1)}" stroke="#00E5FF" stroke-width="${gy % 500 ? 0.5 : 1.2}"/>`);
    if (gx % 500 === 0) { const t = from5179([gx, c0[1]]); g.push(`<text x="${t[0].toFixed(0)}" y="14" font-size="11" fill="#00E5FF" text-anchor="middle">${gx}</text>`); }
    if (gy % 500 === 0) { const t = from5179([c0[0], gy]); g.push(`<text x="4" y="${t[1].toFixed(0)}" font-size="11" fill="#00E5FF">${gy}</text>`); }
  }
  gridSvg = '<g id="debug-grid">' + g.join('') + '</g>';
}

const labelsSvg = (IS_V3 && v3 ? v3.labels.map(l => ({ ...l, size: 20 })) : (cfg.labels || [])).map(l => {
  const [x, y] = l.at || anchorPx(l);
  const big = (l.size || 16) >= 20;
  const attrs = `x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="${l.size || 16}" font-weight="${big ? 700 : 500}" letter-spacing="${big ? 6 : 1}"`;
  return `<text ${attrs} fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round">${esc(l.text)}</text><text ${attrs} fill="${C.ink}">${esc(l.text)}</text>`;
}).join('\n');


const L = (id, inner, attrs = '') => inner && inner.trim() ? `<g id="${id}"${attrs ? ' ' + attrs : ''}>\n${inner}\n</g>` : '';
/* --draft : AURI 초안·최종 이미지를 정합값(affine5179 등)대로 반투명하게 얹어 확인 (제출본에는 넣지 않음) */
function draftOverlay() {
  if (!ARGS.draft || !DRAFT || !DRAFT.file) return '';
  const file = path.join(ROOT, DRAFT.file); if (!fs.existsSync(file)) { console.warn('  ⚠ --draft: 이미지 없음 ' + file); return ''; }
  const dw = DRAFT.width, dh = DRAFT.height;
  const [x0, y0] = draftToPx([0, 0]), [x1, y1] = draftToPx([dw, 0]), [x2, y2] = draftToPx([0, dh]);
  const a = (x1 - x0) / dw, b = (y1 - y0) / dw, c = (x2 - x0) / dh, d = (y2 - y0) / dh;
  const mime = /.jpe?g$/i.test(file) ? 'image/jpeg' : 'image/png';
  return `<g id="99_초안겹침" opacity="${+ARGS.draftOpacity || 0.5}"><image xlink:href="data:${mime};base64,${fs.readFileSync(file).toString('base64')}" x="0" y="0" width="${dw}" height="${dh}" transform="matrix(${a} ${b} ${c} ${d} ${x0} ${y0})"/></g>`;
}
const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<title>${esc(cfg.title)}</title>
<defs>
  ${(cfg.legend || []).filter(r => r.kind === 'heat').flatMap(r => r.keys || [r.key]).map(k => { const c = AURI_COLORS[k] ? AURI_COLORS[k].rgb : [128, 128, 128]; return `<linearGradient id="lg-${k}"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="rgb(${c.join(',')})" stop-opacity=".9"/></linearGradient>`; }).join('')}
  <filter id="sat" color-interpolation-filters="sRGB">
    <feColorMatrix type="saturate" values="${SAT.saturate}"/>
    <feComponentTransfer><feFuncR type="linear" slope="${SAT.slope}" intercept="${SAT.intercept}"/><feFuncG type="linear" slope="${SAT.slope}" intercept="${SAT.intercept}"/><feFuncB type="linear" slope="${SAT.slope}" intercept="${SAT.intercept}"/></feComponentTransfer>
  </filter>
</defs>
${L('01_위성영상', `<rect width="${W}" height="${H}" fill="${C.sea}"/>\n${tiles}`, bg64 ? '' : 'filter="url(#sat)"')}
${IS_V3 ? L('02_바다_육지', `<path d="${frameRect}${landAll}" fill-rule="evenodd" fill="${C.sea}"/>`, `opacity="${(cfg.style && cfg.style.seaOpacity) ?? 0.5}"`) : L('02_바다_육지', `<path d="${frameRect}${landAll}" fill-rule="evenodd" fill="${C.sea}" opacity="0.9"/>\n<path d="${landAll}" fill="#FFFFFF" opacity="0.30"/>`)}
${L('03_전답', P(farm.paths), `fill="${C.farm}" stroke="#FFFFFF" stroke-width="0.2" opacity="0.55"`)}
${L('04_수계', P([...river.paths, ...stream.paths, ...lake.paths]), IS_V3 ? `fill="${C.water}" opacity="0.6"` : `fill="${C.water}" stroke="${C.contrast}" stroke-width="0.6" opacity="0.85"`)}
${heat ? L('04-1_위험도_히트맵', `<image x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" xlink:href="${heat.dataUrl}"/>`, IS_V3 ? 'opacity="0.6"' : '') : ''}
${L('05_도로', P(roads.paths), `fill="${C.road}" opacity="0.82"`)}
${L('06_건물', P(bldg.paths), IS_V3 ? `fill="${C.building}" stroke="${C.buildingLine}" stroke-width="0.3"` : `fill="${C.building}" stroke="${C.buildingLine}" stroke-width="0.5" opacity="0.78"`)}
${L('07_건물_대상지안', P(bldgIn), `fill="${IS_V3 ? '#CCCCCC' : C.buildingIn}" stroke="${C.buildingInLine}" stroke-width="0.5" opacity="0.9"`)}
${L('09_해안선', `<path d="${umdEdges.coast.join('')}"/>`, `fill="none" stroke="${C.umd}" stroke-width="0.5" opacity="0.7"`)}
${L('10_행정경계', `${umdEdges.shared.length ? `<path d="${umdEdges.shared.join('')}" stroke-width="${IS_V3 ? 1 : 2.2}" stroke-dasharray="9 5"/>` : ''}${sgg.paths.length ? `<path d="${sgg.paths.join('')}" stroke-width="${IS_V3 ? 1 : 2.6}"/>` : ''}`, `fill="none" stroke="${IS_V3 ? '#333333' : C.sgg}" opacity="0.95"`)}
${(cfg.style && cfg.style.dimOpacity === 0) ? '' : L('11_대상지밖_어둡게', `<path d="${frameRect}${zonePathAll}" fill-rule="evenodd" fill="${C.dim}" opacity="${(cfg.style && cfg.style.dimOpacity) ?? 0.15}"/>`)}
${(cfg.style && cfg.style.hideZoneLines) ? '' : zonePaths ? L('12_조사지_AURI', `<path d="${surveyPathAll}" fill="none" stroke="${SURVEY_COLOR}" stroke-width="1.4" opacity="0.95"/>`) : ''}
${(cfg.style && cfg.style.hideZoneLines) ? '' : L('13_대상지_경계', `<path d="${zonePathAll}" fill="none" stroke="#FFFFFF" stroke-width="8" opacity="0.5" stroke-linejoin="round"/>\n<path d="${zonePathAll}" fill="#FFFFFF" opacity="0.14" stroke="none"/>\n<path d="${zonePathAll}" fill="none" stroke="${C.main}" stroke-width="2.6" stroke-linejoin="round"/>`)}
${L('13-1_사업지_구역', IS_V3 && v3
  ? v3.groups.slice().sort((p, q) => q.rings.reduce((t, r) => t + V3.ringArea(r), 0) - p.rings.reduce((t, r) => t + V3.ringArea(r), 0)).flatMap(G => G.rings.map(r => { const z = cfg.zones[G.first], dz = G.members.map(m => cfg.zones[m]._v3.label).join(','); const col = z.safety && AURI_COLORS[z.safety] ? `rgb(${AURI_COLORS[z.safety].rgb.join(',')})` : C.main; const d = ringPath(r, 0.3); return d ? `<path data-z="${dz}" d="${d}" fill="${col}" opacity="${(cfg.style && cfg.style.zoneFillOpacity) ?? 0.4}"/><path data-z="${dz}" d="${d}" fill="none" stroke="${col}" stroke-width="2.8" stroke-linejoin="round"/>` : ''; })).join('\n')
  : cfg.zones.flatMap(z => (z.polygons || []).map(pg => { const sk = pg.color || z.safety; const col = sk && AURI_COLORS[sk] ? `rgb(${AURI_COLORS[sk].rgb.join(',')})` : C.main; const d = ringPath(pg.draftPx ? pg.draftPx.map(draftToPx) : pg.epsg5179.map(from5179), 0.3); return d ? `<path d="${d}" fill="${col}" opacity="0.13"/><path d="${d}" fill="none" stroke="${col}" stroke-width="${pg.dashed ? 2.2 : 2.8}"${pg.dashed ? ' stroke-dasharray="9 6"' : ''} stroke-linejoin="round"/>` : ''; })).join('\n'))}
${L('14_구간표시', (cfg.routes || []).map(routeSvg).join('\n'))}
${IS_V3 && v3 ? L('16_지시선', zoneBoxes.filter(b => !b.z._v3.noLeader).map(b => leader(b.rect, b.z._v3.marker, true)).join('\n')) : ''}
${L('14-1_사업지_번호', cfg.zones.flatMap(z => (IS_V3 && v3 ? [z._v3.marker, ...z._v3.extra].map(p => ({ p, label: z._v3.label })) : (z.markers || [])).map(m => { const [x, y] = m.p || anchorPx(m.at); const col = z.safety && AURI_COLORS[z.safety] ? `rgb(${AURI_COLORS[z.safety].rgb.join(',')})` : C.main; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="19" fill="${col}" stroke="#fff" stroke-width="2.5"/><text x="${x.toFixed(1)}" y="${(y + 7).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="20" font-weight="700" fill="#fff">${esc(String(m.label))}</text>`; })).join('\n'))}
${L('15-2_주요_거점', IS_V3 && v3 ? v3.hot.map((p, i) => { const [x, y] = p.px, lb = p.label, tag = String.fromCharCode(65 + i); const ta = `x="${lb.x.toFixed(1)}" y="${lb.y.toFixed(1)}" text-anchor="${lb.anchor}" font-family="${FONT}" font-size="12" font-weight="600"`; return `<path d="M${x.toFixed(1)} ${(y - 15).toFixed(1)}L${(x + 15).toFixed(1)} ${y.toFixed(1)}L${x.toFixed(1)} ${(y + 15).toFixed(1)}L${(x - 15).toFixed(1)} ${y.toFixed(1)}Z" fill="${C.ink}" stroke="#fff" stroke-width="2.2"/><text x="${x.toFixed(1)}" y="${(y + 4.5).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="12" font-weight="700" fill="#fff">${tag}</text><text ${ta} fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round" opacity="0.9">${esc(p.name)}</text><text ${ta} fill="${C.text}">${esc(p.name)}</text>`; }).join('\n') : hotspots.map((h, i) => { const [x, y] = from5186([h.x, h.y]); const tag = String.fromCharCode(65 + i); const top = Object.entries(h.parts).sort((a, b) => b[1] - a[1]).filter(e => e[1] >= 0.15).map(e => AURI_COLORS[e[0]].label).join('·'); const txt = `거점 ${tag} · ${top}`; const tw = textW(txt, 12) + 12; return `<path d="M${x.toFixed(1)} ${(y - 15).toFixed(1)}L${(x + 15).toFixed(1)} ${y.toFixed(1)}L${x.toFixed(1)} ${(y + 15).toFixed(1)}L${(x - 15).toFixed(1)} ${y.toFixed(1)}Z" fill="${C.ink}" stroke="#fff" stroke-width="2.2"/><text x="${x.toFixed(1)}" y="${(y + 4.5).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="12" font-weight="700" fill="#fff">${tag}</text><rect x="${(x + 19).toFixed(1)}" y="${(y - 9).toFixed(1)}" width="${tw.toFixed(1)}" height="18" rx="3" fill="#fff" opacity="0.9"/><text x="${(x + 25).toFixed(1)}" y="${(y + 4).toFixed(1)}" font-family="${FONT}" font-size="12" font-weight="600" fill="${C.text}">${esc(txt)}</text>`; }).join('\n'))}
${L('15-1_시설', IS_V3 && v3
  ? v3.pois.map(p => { const [x, y] = p.px, lb = p.label; const ta = `x="${lb.x.toFixed(1)}" y="${lb.y.toFixed(1)}" text-anchor="${lb.anchor}" font-family="${FONT}" font-size="13" font-weight="700"`; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5" fill="#E03C3C" stroke="#fff" stroke-width="2"/><text ${ta} fill="${C.text}">${esc(p.name)}</text>`; }).join('\n')
  : (cfg.pois || []).map(p => { const [x, y] = anchorPx(p); const tw = textW(p.name, 13) + 14; const lx = p.side === 'left' ? x - 12 - tw : x + 12; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5" fill="#E03C3C" stroke="#fff" stroke-width="2"/><rect x="${lx.toFixed(1)}" y="${(y - 10).toFixed(1)}" width="${tw.toFixed(1)}" height="20" rx="3" fill="#fff" opacity="0.92"/><text x="${(lx + 7).toFixed(1)}" y="${(y + 4.5).toFixed(1)}" font-family="${FONT}" font-size="13" font-weight="700" fill="${C.text}">${esc(p.name)}</text>`; }).join('\n'))}
${L('15_지명', labelsSvg)}
${gridSvg}
${IS_V3 ? '' : L('16_지시선', zoneBoxes.flatMap(b => (b.z.anchors || (b.z.markers ? b.z.markers.map(m => m.at) : null) || [b.z.anchor]).map(a => DEBUG_GRID ? anchorDot(anchorPx(a), b.z.id) : leader(b.rect, anchorPx(a)))).join('\n'))}
${DEBUG_GRID ? '' : zoneBoxes.map((b, i) => L(`${String(17 + i).padStart(2, '0')}_사업지_${String(i + 1).padStart(2, '0')}`, b.svg)).join('\n')}
${DEBUG_GRID ? '' : L('21_제목', `<rect x="40" y="36" width="${titleW}" height="92" rx="6" fill="#fff" fill-opacity="0.94" stroke="${C.line}" stroke-width="1"/>
<path d="M48 36H40V128H48Z" fill="${C.ink}"/>
<text x="66" y="76" font-family="${FONT}" font-size="30" font-weight="700" fill="${C.text}">${esc(cfg.title)}</text>
<text x="66" y="106" font-family="${FONT}" font-size="15" fill="${C.sub}">${esc(cfg.subtitle)}</text>`)}
${L('22_방위', IS_V3 ? northCircle(W - 87, 86) : northArrow(W - 60, 72))}
${DEBUG_GRID ? '' : L('24_키맵', keymapSvg())}
${DEBUG_GRID ? '' : L('23_범례', legendSvg2().svg)}
${draftOverlay()}
</svg>`;

/* 초안 맞추기(fit-draft.mjs)가 쓰는 화면 정보: 육지 폴리곤(px) + 투영값 */
fs.writeFileSync(path.join(outDir, '_frame.json'), JSON.stringify({ W, H, originX, originY, scale, zoom: Z, land: umd.paths.length ? umd.paths : sgg.paths }));
const outFile = path.join(outDir, `${cfg.region}_종합도${DEBUG_GRID ? '_debug' : ''}.svg`);
fs.writeFileSync(outFile, svg);
console.log(`→ ${path.relative(ROOT, outFile)}  (${(svg.length / 1e6).toFixed(2)} MB)`);
if (zone && zone.rings.length && !DEBUG_GRID) {
  const gj = { type: 'FeatureCollection', features: zone.rings.map((r, i) => ({ type: 'Feature', properties: { region: cfg.region, part: i + 1, areaHa: +zone.areaHa.toFixed(2), rule: RISK }, geometry: { type: 'Polygon', coordinates: [[...r, r[0]].map(p => proj4(P5186, WGS, p).map(v => +v.toFixed(6)))] } })) };
  fs.writeFileSync(path.join(outDir, `${cfg.region}_대상지.geojson`), JSON.stringify(gj));
  console.log(`  대상지 경계 → output/overview-map/${cfg.region}/${cfg.region}_대상지.geojson`);
}
if (hotspotsAll.length || hotspots.length) {
  const feat = (h, i, scope) => ({ type: 'Feature', properties: { region: cfg.region, scope, rank: i + 1, score: h.score, parts: h.parts, epsg5186: [h.x, h.y] }, geometry: { type: 'Point', coordinates: proj4(P5186, WGS, [h.x, h.y]).map(v => +v.toFixed(6)) } });
  const gj = { type: 'FeatureCollection', rule: { cellM: RISK.hotCellM || 20, radiusM: RISK.hotRadiusM || 250, minT: RISK.hotMinT ?? 0.15, minScore: RISK.hotMinScore ?? 0.22, note: '중점 분야 밀도(p99 기준 0~1) 합 ÷ 분야 수 — 반경 안 최대값. scope=frame 은 종합도 화면 안(사업지 150m 안 제외), region 은 지자체 전체' }, features: [...hotspots.map((h, i) => feat(h, i, 'frame')), ...hotspotsAll.map((h, i) => feat(h, i, 'region'))] };
  fs.writeFileSync(path.join(outDir, `${cfg.region}_거점.geojson`), JSON.stringify(gj));
  console.log(`  주요 거점 → output/overview-map/${cfg.region}/${cfg.region}_거점.geojson (화면 ${hotspots.length} · 전체 ${hotspotsAll.length})`);
}
console.log(`  조사지 화면 범위 x ${sBox[0].toFixed(0)}–${sBox[2].toFixed(0)} · y ${sBox[1].toFixed(0)}–${sBox[3].toFixed(0)}`);
