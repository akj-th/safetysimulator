/* 정합(affine)을 바꾼 뒤 지도 창을 사업지에 다시 맞춥니다 (2026-10-20)
   사업지 다각형·번호 원·시설(draftPx)을 새 affine 으로 5179 에 놓고, 그 범위가 상자 사이 띠
   (가로 520~1400px · 세로 60~1020px of 1920×1080)에 들어오도록 중심·폭을 정합니다.
     node tools/overview-map/reframe.mjs <지역> [--margin=1.08] [--write]   */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const slug = process.argv[2];
const ARGS = Object.fromEntries(process.argv.slice(3).map(a => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const cfgPath = path.join(HERE, 'regions', slug + '.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const A = cfg.draft && cfg.draft.affine5179; if (!A) { console.error('affine 없음'); process.exit(1); }
const T = ([x, y]) => [A.a * x + (A.b || 0) * y + A.c, (A.b || 0) * x - A.a * y + A.d];
const pts = [];
for (const z of cfg.zones || []) {
  for (const pg of z.polygons || []) { if (pg.draftPx) pts.push(...pg.draftPx.map(T)); else if (pg.epsg5179) pts.push(...pg.epsg5179); }
  for (const m of z.markers || []) { const a = m.at || m; if (!(z.polygons || []).length) { if (a.draftPx) pts.push(T(a.draftPx)); else if (a.epsg5179) pts.push(a.epsg5179); } }   // 번호 원은 구역에 맞춰 다시 놓으므로 구역이 없을 때만
}
/* 시설은 사업지 범위 둘레 12% 안의 것만 — 멀리 있는 시설 하나 때문에 지도가 작아지지 않게 (2026-12-04) */
{ const X = pts.map(p => p[0]), Y = pts.map(p => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), m = 0.12 * Math.max(x1 - x0, y1 - y0);
  for (const p of cfg.pois || []) { const q = p.draftPx ? T(p.draftPx) : p.epsg5179; if (q && q[0] > x0 - m && q[0] < x1 + m && q[1] > y0 - m && q[1] < y1 + m) pts.push(q); } }
const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
const margin = +(ARGS.margin || 1.08);
const widthMeters = Math.ceil(Math.max(bw / (860 / 1920), bh * (1920 / 900), 1000) * margin / 10) * 10;
console.log(`[${slug}] 사업지 범위 ${bw.toFixed(0)}×${bh.toFixed(0)} m → 중심 (${cx.toFixed(0)}, ${cy.toFixed(0)}) · 폭 ${widthMeters} m (전 ${cfg.frame.widthMeters} m)`);
if (ARGS.write) {
  cfg.frame.center5179 = [Math.round(cx), Math.round(cy)]; cfg.frame.widthMeters = widthMeters; cfg.frame.offset = [0, 50];   // 제목 상자(위 128px)를 피해 조금 아래로 — 가운데를 화면 y 590 에 delete cfg.frame.center; delete cfg.frame.zoomOut;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n'); console.log('→ frame 갱신');
}
