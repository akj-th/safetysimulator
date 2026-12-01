/* ════════════════════════════════════════════════════════════════════
   5.1 기존 안전관리계획·유관 사업 검토표(<표 5-1>) — AURI 결과보고서(hwpx)에서 꺼내기  (2026-12-01)

   왜: 결과보고서 5.2 「부서 간 협업 거버넌스(TF)」는 AURI 작업 가이드상 5.1 표가 반드시 있어야 씁니다
       (소관 부서·유관 사업·연계 방식이 모두 5.1 표에서 나옴). 5.1 표는 지자체 계획을 조사해 AURI 가 씁니다.
       → 받은 hwpx 에서 표를 그대로 꺼내 두면 결과보고서가 표 5-1 을 싣고, 표 5-2 초안을 규칙으로 만듭니다
         (assets/result-report.js tf52 · 연결표 assets/tf-indicators.json).

   입력   tools/config/tf51.json — regions.<slug>.file (docs/02_수신자료 의 hwpx, 커밋 안 됨)
   출력   data/stats/tf51/<slug>.json — { intro[], rows[{ codes[], projects, related[], depts[], synergy[] }] }
          (부서 이름·사업 이름뿐 — 개인정보 없음)
   실행   node tools/build-tf51.mjs            ← 설정 전부
          node tools/build-tf51.mjs --only=jeongeup
   ════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hwpxBlocks } from './lib/hwpx.mjs';
import { REGIONS } from './lib/regions.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARGS = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return [m[1], m[2] ?? true]; }));
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/config/tf51.json'), 'utf8'));
const OUT_DIR = path.join(ROOT, 'data/stats/tf51');
const lines = (t) => String(t || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
/* 소관 부서 칸 — 한 줄에 한 부서지만 칸 폭 때문에 꺾인 줄이 있음(남원 "상하수도 / 사업소", "(협조)").
   "(…)"로 시작하는 줄·꼬리만 남은 줄은 앞 줄에 붙이고, "·"·"/"로 이은 부서 둘은 나눔(앞 조각이 과·서·센터 등으로 끝날 때만 —
   "금동·죽항동·왕정동 행정복지센터"는 한 부서로 둠) */
function deptsOf(t) {
  const out = [];
  for (const raw of lines(t)) {
    if (out.length && (/^\(/.test(raw) || /^(사업소|센터|사무소)$/.test(raw))) { out[out.length - 1] += raw; continue; }
    out.push(raw);
  }
  return out.flatMap((s) => s.split(/\s*\/\s*/)).flatMap((s) => {
    const parts = s.split('·');
    return parts.length > 1 && parts.slice(0, -1).every((p) => /(과|서|센터|원|소|청|팀|단)$/.test(p.trim())) ? parts.map((p) => p.trim()) : [s.trim()];
  }).filter(Boolean);
}

function extract(file) {
  const blocks = hwpxBlocks(path.resolve(ROOT, file));
  const ti = blocks.findIndex((b) => b.type === 'table' && /<표\s*5-1>/.test(b.caption || ''));
  /* 캡션이 표 밖 문단에 있는 판도 있음 — 그 문단 다음 표 */
  let tbl = ti >= 0 ? blocks[ti] : null, at = ti;
  if (!tbl) { const ci = blocks.findIndex((b) => b.type !== 'table' && /<표\s*5-1>/.test(b.text || '')); if (ci >= 0) { at = blocks.findIndex((b, i) => i > ci && b.type === 'table'); tbl = blocks[at]; } }
  if (!tbl) throw new Error('<표 5-1> 을 찾지 못함: ' + file);
  /* 5.1 소제목과 표 사이 문단(“○ ○○시에서 수행하는 관내 안전 사업과 …”) */
  let hi = -1; for (let i = at; i >= 0; i--) if (blocks[i].type !== 'table' && /^5\.1\s/.test(blocks[i].text || '')) { hi = i; break; }
  const intro = hi >= 0 ? blocks.slice(hi + 1, at).filter((b) => b.type !== 'table' && b.type !== 'img' && b.text && !/<표\s*5-1>/.test(b.text)).map((b) => ({ type: b.type, text: b.text })) : [];
  const [head, ...body] = tbl.rows;
  const rows = body.filter((r) => r.length >= 4).map((r) => {
    const t0 = r[0].text || '';
    const m = t0.match(/^\s*\[([^\]]+)\]\s*/);
    return {
      codes: m ? m[1].split(/\s*,\s*/).map((s) => s.trim()).filter(Boolean) : [],
      projects: (m ? t0.slice(m[0].length) : t0).replace(/\s*\n\s*/g, ' ').trim(),
      related: lines(r[1].text),
      depts: deptsOf(r[2].text),
      synergy: lines(r[3].text),
    };
  });
  return { caption: tbl.caption || '<표 5-1> 안전관리계획 관련 기존 사업 및 소관 부서', head: head.map((c) => c.text.replace(/\s*\n\s*/g, ' ')), intro, rows };
}

const only = ARGS.only ? String(ARGS.only).split(',') : null;
fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [slug, spec] of Object.entries(CFG.regions)) {
  if (only && !only.includes(slug)) continue;
  if (!REGIONS[slug]) { console.log(`${slug}: 모르는 지자체 — 건너뜀`); continue; }
  const full = path.resolve(ROOT, spec.file);
  if (!fs.existsSync(full)) { console.log(`${slug}: 파일 없음 ${spec.file} — 건너뜀`); continue; }
  const r = extract(spec.file);
  const out = { region: slug, label: REGIONS[slug].label || slug, source: spec.source || null, file: path.basename(spec.file), generatedAt: new Date().toISOString().slice(0, 10), ...r };
  fs.writeFileSync(path.join(OUT_DIR, slug + '.json'), JSON.stringify(out, null, 1));
  const depts = [...new Set(r.rows.flatMap((x) => x.depts))];
  console.log(`${slug}: 사업군 ${r.rows.length}줄 · 사업코드 ${r.rows.reduce((s, x) => s + x.codes.length, 0)}개 · 소관 부서 ${depts.length}곳(${depts.join('·')}) · 머리말 ${r.intro.length}줄 → data/stats/tf51/${slug}.json`);
}
