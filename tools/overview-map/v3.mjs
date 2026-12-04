/* ════════════════════════════════════════════════════════════════════
   종합도 v3 — 담당자 금천구 수정본(2026-10-20, geumcheon_종합도_최종.svg)에서 읽어 낸 규칙

   수정본과 생성본을 맞대어 본 차이:
     ① 사업지 구역: AURI 가 그린 다각형을 그대로 쓰지 않고, **도로로 둘러싸인 블록(대지)** 단위로
        그 유형에 엮이는 땅을 다시 그림 (병원 블록·상가 블록·아파트 단지·교차로 모퉁이). 칠 40%.
     ② 번호: 상자 읽는 순서 — 왼쪽 열 위→아래 1·2·3·4, 오른쪽 열 위→아래 5·6·7.
        번호 원은 구역 **가장자리**, 상자 쪽 변의 제목 줄 높이에. 지시선은 거기서 수평(필요하면 한 번 꺾음).
     ③ 상자는 좌·우 두 열만(바닥 줄 없음). 키맵·범례는 **우하단**에 위아래로.
     ④ 방위표: 원 + 세로선 + N (우상단).
     ⑤ 시설 이름은 점 **아래 가운데**, 지명은 큰 글자(자간 .3em)로 **구역·상자·시설과 겹치지 않는 자리**에.
        상자에 가리는 지명은 뺌(미성동).

   이 파일은 순수 계산만 합니다(픽셀 단위). SVG 는 build-overview-map.mjs 가 그립니다.
   2026-12-04: ①(구역 모양)·②(열 배치)를 다시 썼습니다 — 조각별 모양, 같은 지역 묶기, 바닥 상자 없앰(각 함수 주석).
   켜는 법: regions/<지역>.json 의 "style": {"v3": true} 또는 --v3.
   ════════════════════════════════════════════════════════════════════ */

/* ── 격자 래스터 ─────────────────────────────────────────────────── */
export function makeGrid(W, H, g) {
  const GW = Math.ceil(W / g), GH = Math.ceil(H / g);
  return { W, H, g, GW, GH, idx: (i, j) => j * GW + i };
}
/** 다각형(px 링들)을 격자에 칠합니다 (각 링 독립 OR, 구멍 무시). */
export function fillRings(grid, rings, mask, value = 1) {
  const { g, GW, GH } = grid;
  for (const ring of rings) {
    if (!ring || ring.length < 3) continue;
    let minY = Infinity, maxY = -Infinity;
    for (const p of ring) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
    const j0 = Math.max(0, Math.floor(minY / g)), j1 = Math.min(GH - 1, Math.ceil(maxY / g));
    for (let j = j0; j <= j1; j++) {
      const y = (j + 0.5) * g; const xs = [];
      for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
        const p = ring[a], q = ring[b];
        if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1]));
      }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.round(xs[k] / g)), i1 = Math.min(GW - 1, Math.round(xs[k + 1] / g) - 1);
        for (let i = i0; i <= i1; i++) mask[j * GW + i] = value;
      }
    }
  }
  return mask;
}
/** 1 인 칸의 4-이웃 연결 성분 번호 (0 = 막힘). labels[cell] = 1.. */
export function components(grid, free) {
  const { GW, GH } = grid; const n = GW * GH;
  const labels = new Int32Array(n); const area = [0]; let L = 0;
  const q = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (!free[s] || labels[s]) continue;
    L++; let h = 0, t = 0; q[t++] = s; labels[s] = L; let cnt = 0;
    while (h < t) {
      const c = q[h++]; cnt++;
      const i = c % GW, j = (c / GW) | 0;
      if (i > 0 && free[c - 1] && !labels[c - 1]) { labels[c - 1] = L; q[t++] = c - 1; }
      if (i < GW - 1 && free[c + 1] && !labels[c + 1]) { labels[c + 1] = L; q[t++] = c + 1; }
      if (j > 0 && free[c - GW] && !labels[c - GW]) { labels[c - GW] = L; q[t++] = c - GW; }
      if (j < GH - 1 && free[c + GW] && !labels[c + GW]) { labels[c + GW] = L; q[t++] = c + GW; }
    }
    area[L] = cnt;
  }
  return { labels, area, count: L };
}
function dilate(grid, mask, r) {
  const { GW, GH } = grid; const out = new Uint8Array(mask);
  const r2 = r * r;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    if (!mask[j * GW + i]) continue;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (di * di + dj * dj > r2) continue;
      const x = i + di, y = j + dj; if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
      out[y * GW + x] = 1;
    }
  }
  return out;
}
function fillHoles(grid, mask) {
  const { GW, GH } = grid; const n = GW * GH;
  const outside = new Uint8Array(n); const q = new Int32Array(n); let h = 0, t = 0;
  const push = (c) => { if (!mask[c] && !outside[c]) { outside[c] = 1; q[t++] = c; } };
  for (let i = 0; i < GW; i++) { push(i); push((GH - 1) * GW + i); }
  for (let j = 0; j < GH; j++) { push(j * GW); push(j * GW + GW - 1); }
  while (h < t) { const c = q[h++]; const i = c % GW, j = (c / GW) | 0; if (i > 0) push(c - 1); if (i < GW - 1) push(c + 1); if (j > 0) push(c - GW); if (j < GH - 1) push(c + GW); }
  const out = new Uint8Array(n); for (let c = 0; c < n; c++) out[c] = mask[c] || !outside[c] ? 1 : 0;
  return out;
}
/** 1 영역의 테두리를 칸 모서리를 따라 닫힌 링으로 (화면 px) */
export function traceRings(grid, mask) {
  const { GW, GH, g } = grid;
  const at = (i, j) => (i < 0 || j < 0 || i >= GW || j >= GH) ? 0 : mask[j * GW + i];
  const edges = new Map();            // 시작 꼭짓점 → [끝 꼭짓점…]  (시계 방향: 위→오른→아래→왼)
  const key = (i, j) => i + ',' + j;
  const add = (a, b) => { const k = key(a[0], a[1]); if (!edges.has(k)) edges.set(k, []); edges.get(k).push(b); };
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    if (!mask[j * GW + i]) continue;
    if (!at(i, j - 1)) add([i, j], [i + 1, j]);
    if (!at(i + 1, j)) add([i + 1, j], [i + 1, j + 1]);
    if (!at(i, j + 1)) add([i + 1, j + 1], [i, j + 1]);
    if (!at(i - 1, j)) add([i, j + 1], [i, j]);
  }
  const rings = [];
  for (const [k0, list0] of edges) {
    while (list0.length) {
      const start = k0.split(',').map(Number); let cur = list0.pop(); const ring = [start];
      let guard = 0;
      while (!(cur[0] === start[0] && cur[1] === start[1]) && guard++ < 1e6) {
        ring.push(cur);
        const nk = key(cur[0], cur[1]); const nl = edges.get(nk); if (!nl || !nl.length) break;
        /* 꼭짓점에 나가는 변이 둘이면(대각선 접촉) 방금 온 방향에서 오른쪽으로 도는 쪽을 고릅니다 */
        let next = nl.pop();
        if (nl.length) { const prev = ring[ring.length - 2]; const dx = cur[0] - prev[0], dy = cur[1] - prev[1]; const want = [cur[0] + dy, cur[1] - dx]; const alt = nl.findIndex(p => p[0] === want[0] && p[1] === want[1]); if (alt >= 0) { nl.push(next); next = nl.splice(alt, 1)[0]; } }
        cur = next;
      }
      if (ring.length >= 4) rings.push(ring.map(p => [p[0] * g, p[1] * g]));
    }
  }
  return rings;
}
export const ringArea = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
export const centroidOf = (rings) => { let sx = 0, sy = 0, n = 0; for (const r of rings) for (const p of r) { sx += p[0]; sy += p[1]; n++; } return n ? [sx / n, sy / n] : [0, 0]; };
export const pointIn = (pt, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

/* ── ① 구역 모양 (2026-12-04 다시 씀) ─────────────────────────────────
   AURI 다각형 하나 = 조각(part) 하나. 조각마다 따로 모양을 잡습니다(전에는 사업지 단위로 묶어 작은 조각이 빠졌음).
     · 도로로 둘러싸인 블록을 절반 이상 덮으면 블록 전체
     · 큰 블록의 일부만 덮으면 그 안의 건물 무리·경지(논밭 필지)를 따라 — 둘 다 없으면 다각형 그대로
     · 물 위가 절반을 넘으면: 교량이면 도로 폭, 방파제·부두면 뭍 모양, 항만이면 해안선에 맞춘 수면
     · 하천 둔치(하천경계 안쪽의 뭍)는 시가지와 따로 세어 둔치 공원이 둔치 모양대로 나오게
     · 교차로형은 도로 십자, 아주 작은 원(학교·병원 표시)은 그 점이 든 블록
   서로 같은 지역을 가리키는 조각(겹침 비율 sameIoU 이상)은 하나로 묶어 한 번만 그립니다 — 색은 번호가 가장 앞선 사업지. */
function erode(grid, mask, r) { const n = mask.length; const inv = new Uint8Array(n); for (let c = 0; c < n; c++) inv[c] = mask[c] ? 0 : 1; const d = dilate(grid, inv, r); const out = new Uint8Array(n); for (let c = 0; c < n; c++) out[c] = d[c] ? 0 : 1; return out; }
function maskToRings(grid, m, simplifyFn, tol, minPartRatio) {
  let rings = traceRings(grid, m).map(r => simplifyFn ? simplifyFn(r, tol) : r).filter(r => r.length >= 3);
  if (!rings.length) return [];
  const maxA = Math.max(...rings.map(ringArea));
  rings = rings.filter(r => ringArea(r) >= (minPartRatio ?? 0.08) * maxA);
  return rings.filter(r => !rings.some(o => o !== r && ringArea(o) > ringArea(r) && pointIn(r[0], o)));   // 구멍(안쪽 링)은 버림
}
const bboxOf = (ring) => { const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
/** 바탕 격자: 도로·물·둔치·건물·경지 + 블록(연결 성분) */
export function makeBase(W, H, base, g = 2) {
  const grid = makeGrid(W, H, g), n = grid.GW * grid.GH; const M = (rings) => { const m = new Uint8Array(n); fillRings(grid, rings || [], m, 1); return m; };
  const road = M(base.roads), stream = M(base.stream), river = M(base.river), lake = M(base.lake), bldg = M(base.buildings), hasLand = !!(base.land && base.land.length), land = hasLand ? M(base.land) : new Uint8Array(n).fill(1);
  const hasStream = stream.some(v => v); const water = new Uint8Array(n), flood = new Uint8Array(n), fLand = new Uint8Array(n), fFlood = new Uint8Array(n);
  for (let c = 0; c < n; c++) { water[c] = lake[c] || stream[c] || !land[c] || (river[c] && !hasStream) ? 1 : 0; flood[c] = river[c] && !water[c] ? 1 : 0; const fr = !road[c] && !water[c]; fLand[c] = fr && !flood[c] ? 1 : 0; fFlood[c] = fr && flood[c] ? 1 : 0; }
  const A = components(grid, fLand), B = components(grid, fFlood); const labels = A.labels, area = [...A.area]; for (let c = 0; c < n; c++) if (B.labels[c]) labels[c] = B.labels[c] + A.count; for (let k = 1; k <= B.count; k++) area.push(B.area[k]);
  return { grid, n, road, water, flood, land, lake, river, stream, bldg, farms: base.farms || [], labels, area };
}
/** 조각 하나의 모양. opt: { kind:'blocks'|'intersection', keep, simplify } → { rings, note } */
export function fitPart(B, ring, opt = {}) {
  const { grid, n } = B, g = grid.g, px = (v) => Math.max(1, Math.round(v / g)); const pm = fillRings(grid, [ring], new Uint8Array(n), 1); const bb = bboxOf(ring), cen = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
  let cells = 0, wat = 0, rw = 0; const cnt = new Map(); for (let c = 0; c < n; c++) if (pm[c]) { cells++; if (B.road[c] && B.water[c]) rw++; if (B.water[c]) wat++; const l = B.labels[c]; if (l) cnt.set(l, (cnt.get(l) || 0) + 1); }
  if (opt.keep || !cells) return { rings: [ring], note: opt.keep ? '원 다각형 유지' : '화면 밖' };
  const done = (m, note, o = {}) => { m = fillHoles(grid, m); if (o.dil) m = dilate(grid, m, px(o.dil)); const rings = maskToRings(grid, m, opt.simplify, o.tol ?? 2.6, o.min ?? 0.12); let k = 0; for (let c = 0; c < n; c++) k += m[c]; return rings.length ? { rings, note: `${note} · 원 다각형 대비 ${Math.round(k / cells * 100)}%` } : { rings: [ring], note: note + ' 실패 → 원 다각형' }; };
  const near = dilate(grid, pm, px(opt.reachPx ?? 34));
  if (opt.kind === 'intersection') {
    const R = px(Math.max(34, Math.min(80, (bb[2] - bb[0] + bb[3] - bb[1]) / 4 * 1.25))), ci = Math.round(cen[0] / g), cj = Math.round(cen[1] / g); const rc = new Uint8Array(n); let any = 0;
    for (let j = Math.max(0, cj - R); j <= Math.min(grid.GH - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(grid.GW - 1, ci + R); i++) if ((i - ci) ** 2 + (j - cj) ** 2 <= R * R && B.road[j * grid.GW + i]) { rc[j * grid.GW + i] = 1; any++; }
    if (any > R * R * 0.08) { let m = dilate(grid, rc, px(13)); for (let j = 0; j < grid.GH; j++) for (let i = 0; i < grid.GW; i++) if (m[j * grid.GW + i] && (i - ci) ** 2 + (j - cj) ** 2 > (R + 4) ** 2) m[j * grid.GW + i] = 0; m = erode(grid, dilate(grid, m, px(10)), px(10)); return done(m, '교차로 — 도로 십자', { min: 0.3 }); }
    return { rings: [ring], note: '교차로 주변에 도로 없음 → 원 다각형' };
  }
  /* 길·복개천을 따라 그은 길쭉한 구역(중앙대로·심곡천) → 그 길·하천의 폭대로 */
  { let per = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) per += Math.hypot(ring[i][0] - ring[j][0], ring[i][1] - ring[j][1]); const slim = 4 * Math.PI * ringArea(ring) / (per * per); let lin = 0; for (let c = 0; c < n; c++) if (pm[c] && (B.road[c] || B.water[c])) lin++;
    if (slim < 0.36 && lin / cells >= 0.42 && wat / cells < 0.85) { const nr = dilate(grid, pm, px(7)), m = new Uint8Array(n); for (let c = 0; c < n; c++) m[c] = nr[c] && (B.road[c] || B.water[c]) ? 1 : 0; const q = dilate(grid, erode(grid, erode(grid, dilate(grid, m, px(7)), px(7)), px(4)), px(6)); return done(q, '길·하천 폭', { min: 0.3 }); } }
  if (wat / cells > 0.5) {
    if (rw / cells > 0.1) { const m = new Uint8Array(n); for (let c = 0; c < n; c++) m[c] = near[c] && B.road[c] && (pm[c] || B.water[c]) ? 1 : 0; return done(erode(grid, dilate(grid, m, px(12)), px(8)), '교량 — 도로 폭', { min: 0.25 }); }
    /* 저수지·하천(뭍 안의 물) — 물가 선대로. 하천은 둔치까지 */
    let inl = 0, lk = 0; for (let c = 0; c < n; c++) if (pm[c] && B.water[c] && B.land[c]) { inl++; if (B.lake[c]) lk++; }
    if (inl / wat > 0.6) { const z = new Uint8Array(n); for (let c = 0; c < n; c++) z[c] = pm[c] && (B.water[c] || B.flood[c] || B.river[c]) ? 1 : 0; return done(erode(grid, dilate(grid, z, px(14)), px(8)), lk / inl > 0.5 ? '저수지 — 물가 선' : '하천 — 물가·둔치 선', { min: 0.2 }); }
    const m = new Uint8Array(n); let lc = 0; for (let c = 0; c < n; c++) if (pm[c] && !B.water[c]) lc++;
    if (lc / cells > 0.16) { for (let c = 0; c < n; c++) m[c] = near[c] && !B.water[c] && pm[c] ? 1 : 0; return done(erode(grid, dilate(grid, m, px(14)), px(7)), '방파제·부두 — 뭍 모양', { min: 0.1 }); }
    for (let c = 0; c < n; c++) m[c] = pm[c] && B.water[c] ? 1 : 0; return done(m, '수면 — 해안선에 맞춤', { min: 0.2 });
  }
  /* 블록 */
  const m = new Uint8Array(n); const whole = new Set(), partial = new Set(); let wc = 0;
  for (const [l, k] of cnt) { const r = k / B.area[l]; if (r >= (opt.minRatio ?? 0.5)) { whole.add(l); wc += B.area[l]; } else if (k >= 0.06 * cells) partial.add(l); }
  const small = Math.max(bb[2] - bb[0], bb[3] - bb[1]) < 70;
  if (small && !whole.size) { const l = B.labels[Math.floor(cen[1] / g) * grid.GW + Math.floor(cen[0] / g)]; if (l && B.area[l] <= Math.max(5 * cells, 5200 / (g * g))) { for (let c = 0; c < n; c++) m[c] = B.labels[c] === l ? 1 : 0; return done(erode(grid, dilate(grid, m, px(6)), px(6)), '작은 표시 → 그 자리 블록', { dil: 4 }); } }
  const inPart = new Uint8Array(n); if (partial.size) for (let c = 0; c < n; c++) if (pm[c] && partial.has(B.labels[c])) inPart[c] = 1;
  if (partial.size) {
    /* 건물 무리: 다각형 안에 절반 넘게 든 건물 → 넓혀 잇고 되깎음 · 경지: 절반 넘게 덮인 필지 전체 */
    const seed = new Uint8Array(n); let sc = 0, pc = 0; const comp = components(grid, B.bldg); const hit = new Map(); for (let c = 0; c < n; c++) { if (inPart[c]) pc++; if (comp.labels[c] && pm[c]) hit.set(comp.labels[c], (hit.get(comp.labels[c]) || 0) + 1); }
    for (let c = 0; c < n; c++) { const l = comp.labels[c]; if (l && partial.has(B.labels[c]) && hit.get(l) / comp.area[l] >= 0.5) { seed[c] = 1; sc++; } }
    const cl = px(opt.clusterPx ?? 20); let sh = sc ? erode(grid, dilate(grid, seed, cl), px((opt.clusterPx ?? 20) * 0.55)) : new Uint8Array(n);
    for (const r of B.farms) { const fb = bboxOf(r); if (fb[2] < bb[0] || fb[0] > bb[2] || fb[3] < bb[1] || fb[1] > bb[3]) continue; const fm = fillRings(grid, [r], new Uint8Array(n), 1); let a = 0, b = 0; for (let c = 0; c < n; c++) if (fm[c]) { a++; if (pm[c]) b++; } if (a && b / a >= 0.5) for (let c = 0; c < n; c++) if (fm[c]) sh[c] = 1; }
    let cov = 0; for (let c = 0; c < n; c++) if (inPart[c] && sh[c]) cov++;
    const use = cov >= (opt.minCluster ?? 0.45) * pc; for (let c = 0; c < n; c++) if (use ? (sh[c] && near[c] && !B.water[c]) : inPart[c]) m[c] = 1;
    opt._part = use ? '건물·경지 무리' : '다각형 경계';
  }
  for (let c = 0; c < n; c++) if (whole.has(B.labels[c])) m[c] = 1;
  const sr = px(opt.smoothPx ?? 18); let q = erode(grid, dilate(grid, m, sr), sr); for (let c = 0; c < n; c++) if (q[c] && !m[c] && !near[c]) q[c] = 0;   // 골목을 메워 이음
  q = dilate(grid, erode(grid, q, px(5)), px(5));                                                                                                     // 실오라기 제거
  let a = 0, inter = 0; for (let c = 0; c < n; c++) { if (q[c]) { a++; if (pm[c]) inter++; } } const iou = inter / (a + cells - inter);
  if (iou < (opt.minIoU ?? 0.36)) {
    /* 큰 블록 안의 작은 구역 — 다각형에 절반 넘게 든 건물들을 묶은 모양, 건물이 거의 없으면 다각형에서 길·물만 뺌 */
    const comp = components(grid, B.bldg), hit = new Map(); for (let c = 0; c < n; c++) if (comp.labels[c] && pm[c]) hit.set(comp.labels[c], (hit.get(comp.labels[c]) || 0) + 1); const z = new Uint8Array(n); let sc = 0; for (let c = 0; c < n; c++) { const l = comp.labels[c]; if (l && hit.get(l) / comp.area[l] >= 0.5) { z[c] = 1; sc++; } }
    if (sc > 0.08 * cells) { let w = erode(grid, dilate(grid, z, px(26)), px(16)); for (let c = 0; c < n; c++) if (w[c] && (!near[c] || B.water[c])) w[c] = 0; let k = 0, ii = 0; for (let c = 0; c < n; c++) if (w[c]) { k++; if (pm[c]) ii++; } if (ii / (k + cells - ii) >= 0.42) return done(w, `건물 무리(블록 겹침 ${Math.round(iou * 100)}%)`); }
    for (let c = 0; c < n; c++) z[c] = pm[c] && !B.water[c] ? 1 : 0; const w = erode(grid, dilate(grid, z, px(8)), px(8)); return done(w, `블록이 안 맞음(겹침 ${Math.round(iou * 100)}%) → 원 다각형에서 물만 뺌`); }
  return done(q, `블록 ${whole.size}${partial.size ? ` + 일부 ${partial.size}(${opt._part})` : ''} · 겹침 ${Math.round(iou * 100)}%`, { dil: 4 });
}
/** 조각 묶기: parts [{zi, ring}] → [{ members:[zi…], ring(가장 큰 것), idx:[조각 번호…] }] */
/*   같은 지역 = 겹침 비율 66% 이상, 또는 하나가 다른 하나 안에 들어 있고 가운데가 거의 같음, 또는 장소 이름이 같고 절반 이상 겹침(AURI 가 여러 분야를 나타내려고 테두리만 조금씩 줄여 겹쳐 그린 것) */
export function groupParts(W, H, parts, sameIoU = 0.66) {
  const g = 3, grid = makeGrid(W, H, g), n = grid.GW * grid.GH; const ms = parts.map(p => fillRings(grid, [p.ring], new Uint8Array(n), 1)); const ar = ms.map(m => m.reduce((a, v) => a + v, 0)); const cen = ms.map(m => { let x = 0, y = 0, k = 0; for (let c = 0; c < n; c++) if (m[c]) { x += (c % grid.GW) * g; y += ((c / grid.GW) | 0) * g; k++; } return k ? [x / k, y / k] : [0, 0]; }); const par = parts.map((_, i) => i); const find = (i) => par[i] === i ? i : (par[i] = find(par[i])); const pairs = [];
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) { if (parts[i].zi === parts[j].zi || !ar[i] || !ar[j]) continue; let k = 0; for (let c = 0; c < n; c++) if (ms[i][c] && ms[j][c]) k++; const iou = k / (ar[i] + ar[j] - k); const ci = cen[i], cj = cen[j], size = Math.sqrt(Math.max(ar[i], ar[j])) * g; const same = iou >= sameIoU || (iou >= 0.5 && parts[i].place && parts[i].place === parts[j].place) || (iou >= 0.5 && k / Math.min(ar[i], ar[j]) >= 0.93 && Math.hypot(ci[0] - cj[0], ci[1] - cj[1]) < 0.13 * size); if (iou > 0.35) pairs.push({ i, j, iou, same }); if (same) par[find(j)] = find(i); }
  const G = new Map(); parts.forEach((p, i) => { const r = find(i); if (!G.has(r)) G.set(r, { members: [], idx: [] }); const o = G.get(r); if (!o.members.includes(p.zi)) o.members.push(p.zi); o.idx.push(i); });
  return { groups: [...G.values()].map(o => ({ ...o, ring: parts[o.idx.slice().sort((a, b) => ar[b] - ar[a])[0]].ring })), pairs };
}
/** 링 안쪽에서 가장자리로부터 가장 먼 점(번호 원을 줄 세울 자리). 가로로 w 만큼 여유가 있는 자리를 먼저 */
export function innerSpot(rings, w = 0, avoid = []) {
  const r = rings.slice().sort((a, b) => ringArea(b) - ringArea(a))[0], b = bboxOf(r); let best = null; const seg = (p) => { let m = Infinity; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[j], q = r[i], dx = q[0] - a[0], dy = q[1] - a[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); m = Math.min(m, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)); } return m; };
  const st = Math.max(4, Math.min(b[2] - b[0], b[3] - b[1]) / 24); for (let y = b[1] + st / 2; y < b[3]; y += st) for (let x = b[0] + st / 2; x < b[2]; x += st) { const ok = [-w / 2, 0, w / 2].filter(d => pointIn([x + d, y], r)).length; if (!ok) continue; const hitDot = avoid.filter(q => Math.abs(q[1] - y) < 34 && Math.abs(q[0] - x) < w / 2 + 34).length; const s = ok * 1000 - hitDot * 700 + Math.min(...[-w / 2, 0, w / 2].map(d => pointIn([x + d, y], r) ? seg([x + d, y]) : 0)) + seg([x, y]) * 0.3; if (!best || s > best.s) best = { s, p: [x, y] }; }
  return best ? best.p : centroidOf([r]);
}

/** 구역 링에서 막힌 사각형(상자·제목·키맵·범례) 안쪽을 떼어 냅니다. 다 가려지면 빈 목록. */
export function clipRingsOutside(W, H, rings, blockRects, simplifyFn, opt = {}) {
  if (!rings.length || !blockRects.length) return rings;
  const g = opt.g || 2, grid = makeGrid(W, H, g); const n = grid.GW * grid.GH;
  const m = new Uint8Array(n); fillRings(grid, rings, m, 1);
  let any = false;
  for (const r of blockRects) {
    const i0 = Math.max(0, Math.floor(r.x / g)), i1 = Math.min(grid.GW - 1, Math.ceil((r.x + r.w) / g)), j0 = Math.max(0, Math.floor(r.y / g)), j1 = Math.min(grid.GH - 1, Math.ceil((r.y + r.h) / g));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const c = j * grid.GW + i; if (m[c]) { m[c] = 0; any = true; } }
  }
  if (!any) return rings;
  return maskToRings(grid, m, simplifyFn, opt.simplifyPx ?? 2, 0.08);
}

/* ── ② 열 배치 · 번호 · 번호 원 자리 ─────────────────────────────── */
/**
 * @param zones  [{ rings(대표 조각), h(상자 높이) }]   @param groups 같은 지역으로 묶인 사업지 번호들([[0,3],…]) — 같은 열에 두려고
 * @param opt    { W, H, boxW:440, margin:60, top:150, gap:11, bottom:30, keymapH:110, legendH }
 * 2026-12-04: 왼쪽/오른쪽 나누기를 모두 따져(2^사업지 수) 넘치지 않으면서 구역과 가장 가까운 쪽으로. 바닥에 내리는 상자는 없앰.
 */
export function layoutColumns(zones, opt, groups = []) {
  const { W, H } = opt; const boxW = opt.boxW || 440, mg = opt.margin || 60, top = opt.top || 150, bottom = opt.bottom || 30, gap = opt.gap || 11;
  const cents = zones.map(z => z.rings.length ? centroidOf(z.rings) : [W / 2, H / 2]); const tops = zones.map(z => Math.min(...z.rings.flat().map(p => p[1]), Infinity));
  const rightX = W - mg - boxW, legendH = opt.legendH || 130, keymapH = opt.keymapH || 110;
  const legend = { x: rightX, y: H - bottom - legendH, w: boxW, h: legendH }, keymap = { x: rightX, y: legend.y - gap - keymapH, w: boxW, h: keymapH };
  const capL = H - bottom - top, capR = keymap.y - 6 - top; const N = zones.length; let best = null;
  for (let mask = 0; mask < 1 << N; mask++) {
    let hl = 0, hr = 0, nl = 0, nr = 0, cost = 0;
    for (let i = 0; i < N; i++) { const R = mask >> i & 1; if (R) { hr += zones[i].h + 6; nr++; } else { hl += zones[i].h + 6; nl++; } const dx = (cents[i][0] - W / 2) * (R ? -1 : 1); if (dx > 0) cost += dx; }
    for (const g of groups) if (g.length > 1 && new Set(g.map(i => mask >> i & 1)).size > 1) cost += 260;
    const over = Math.max(0, hl - 6 - capL) + Math.max(0, hr - 6 - capR); cost += over * 40 + Math.max(0, Math.abs(nl - nr) - 1) * 70 + Math.abs(hl / capL - hr / capR) * 40;
    if (!best || cost < best.cost) best = { cost, mask, over };
  }
  const col = zones.map((_, i) => best.mask >> i & 1 ? 'R' : 'L'); const order = (c) => zones.map((_, i) => i).filter(i => col[i] === c).sort((a, b) => Math.abs(tops[a] - tops[b]) > 24 ? tops[a] - tops[b] : cents[a][1] - cents[b][1] || a - b);
  const left = order('L'), right = order('R'); const num = new Array(N); [...left, ...right].forEach((zi, k) => { num[zi] = k + 1; });
  const place = (ids, x, cap) => { const sum = ids.reduce((a, i) => a + zones[i].h, 0); const gp = ids.length > 1 ? Math.max(4, Math.min(gap, (cap - sum) / (ids.length - 1))) : gap; let y = top; return ids.map(i => { const r = { x, y, w: boxW, h: zones[i].h, col: col[i], num: num[i], zi: i }; y += zones[i].h + gp; return r; }); };
  const boxes = new Array(N); [...place(left, mg, capL), ...place(right, rightX, capR)].forEach(r => { boxes[r.zi] = r; });
  return { boxes, keymap, legend, col, num, overflow: best.over > 0 ? { total: best.over } : null, cents };
}

/** 번호 원 자리: 상자 쪽 변의 제목 줄 높이에서 수평선이 구역과 만나는 가장 바깥 점.
    못 만나면 구역 무게중심 x 의 수직선이 상자 쪽(위/아래)으로 만나는 점. */
export function placeMarker(rings, box, titleDy = 20) {
  const left = box.col === 'L';
  const ys = rings.flat().map(p => p[1]); const minY = Math.min(...ys), maxY = Math.max(...ys);
  let yStar = Math.max(minY + 22, Math.min(maxY - 22, box.y + titleDy));
  const hitsAt = (y) => { const h = []; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y)) h.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); } return h; };
  let hits = [];
  if (yStar >= box.y + 14 && yStar <= box.y + box.h - 14) { for (const dy of [0, -12, 12, -24, 24, -36, 36]) { hits = hitsAt(yStar + dy); if (hits.length) { yStar += dy; break; } } }
  if (hits.length) {
    let x = left ? Math.min(...hits) : Math.max(...hits);
    const lim = left ? box.x + box.w + 28 : box.x - 28;            // 상자 가장자리에서 28px 는 띄움
    if (left ? x < lim : x > lim) x = lim;
    return [x, yStar];
  }
  const [cx] = centroidOf(rings); const yv = [];
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[0] > cx) !== (b[0] > cx)) yv.push(a[1] + (cx - a[0]) * (b[1] - a[1]) / (b[0] - a[0])); }
  if (!yv.length) return centroidOf(rings);
  const boxMid = box.y + box.h / 2; const above = Math.max(...yv) < boxMid;   // 구역이 상자보다 위면 아래 변, 아래면 위 변
  return [cx, above ? Math.max(...yv) : Math.min(...yv)];
}

/* ── ⑤ 라벨 자리 (겹침 회피) ───────────────────────────────────────── */
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const inFrame = (r, W, H) => r.x >= 4 && r.y >= 4 && r.x + r.w <= W - 4 && r.y + r.h <= H - 4;
/** 시설 이름: 아래 가운데 → 위 → 오른쪽 → 왼쪽 순으로 비는 자리. */
export function placePoiLabels(pois, obstacles, textW, W, H, opt = {}) {
  const placed = []; const out = []; const fs = opt.fs || 13, gp = opt.gap || 10;
  for (const p of pois) {
    const w = textW(p.name, fs) + 4, h = fs + 3; const [x, y] = p.px;
    const cands = [
      { x: x - w / 2, y: y + gp, anchor: 'middle', tx: x, ty: y + gp + fs - 1 },
      { x: x - w / 2, y: y - gp - h, anchor: 'middle', tx: x, ty: y - gp - 3 },
      { x: x + gp + 1, y: y - h / 2, anchor: 'start', tx: x + gp + 2, ty: y + 4.5 },
      { x: x - gp - 1 - w, y: y - h / 2, anchor: 'end', tx: x - gp - 2, ty: y + 4.5 },
    ];
    const ovArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const cost = (c) => { const r = { x: c.x, y: c.y, w, h }; if (!inFrame(r, W, H)) return 1e9; return [...obstacles, ...placed].reduce((a, o) => a + ovArea(r, o), 0); };
    let pick = cands.map(c => ({ c, k: cost(c) })).sort((a, b) => a.k - b.k)[0].c;
    const rect = { x: pick.x, y: pick.y, w, h }; placed.push(rect);
    out.push({ ...p, label: { x: pick.tx, y: pick.ty, anchor: pick.anchor, rect } });
  }
  return out;
}
/** 지명: 구역 다각형·상자·시설 라벨·번호 원과 겹치지 않는 가장 가까운 자리. 못 찾으면 null. */
export function placeNameLabels(labels, zoneRings, hardRects, softRects, textW, W, H, opt = {}) {
  const fs = opt.fs || 20, ls = opt.letterSpacing ?? 6; const out = []; const placed = [];
  const hitsZone = (r) => zoneRings.some(ring => {
    const corners = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h], [r.x + r.w / 2, r.y + r.h / 2]];
    return corners.some(c => pointIn(c, ring)) || ring.some(p => p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h);
  });
  for (const l of labels) {
    const w = textW(l.text, fs) + ls * Math.max(0, l.text.length - 1), h = fs + 4;
    const [x0, y0] = l.px;
    const steps = [[0, 0]]; for (let d = 24; d <= (opt.maxShift || 200); d += 24) for (let a = 0; a < 16; a++) { const t = a / 16 * Math.PI * 2; steps.push([Math.round(Math.cos(t) * d), Math.round(Math.sin(t) * d)]); }
    let found = null;
    for (const [dx, dy] of steps) {
      const r = { x: x0 + dx - w / 2, y: y0 + dy - h + 4, w, h };
      if (!inFrame(r, W, H)) continue;
      if (hardRects.some(o => overlap(r, o))) continue;
      if (hitsZone(r)) continue;
      if (softRects.some(o => overlap(r, o)) || placed.some(o => overlap(r, o))) continue;
      found = { x: x0 + dx, y: y0 + dy, rect: r }; break;
    }
    if (found) { placed.push(found.rect); out.push({ ...l, at: [found.x, found.y], rect: found.rect, moved: Math.hypot(found.x - x0, found.y - y0) }); }
    else out.push({ ...l, at: null });
  }
  return out;
}
