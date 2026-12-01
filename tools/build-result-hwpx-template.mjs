/* ════════════════════════════════════════════════════════════════════
   결과보고서 한글(hwpx) 내려받기 틀 만들기 (2026-12-01)

   AURI 「지역 안전진단 결과 보고서(안)」 예시안(관악·남원·정읍, 11/18 김가은) 한 곳의 hwpx 에서
   **서식만** 떼어 작은 틀을 만듭니다. 결과보고서 탭의 "한글(hwpx)" 버튼(assets/result-hwpx.js)이 이 틀의
   글자 모양·문단 모양·표 테두리를 써서 화면 내용을 AURI 문서처럼 다시 짭니다.

     가져오는 것  mimetype · version.xml · META-INF · settings.xml · Contents/header.xml(글꼴·글자/문단 모양·테두리)
                  Contents/content.hpf(그림 목록은 뺌) · section0 의 첫 문단(용지·여백 secPr)
                  + 예시안에서 고른 견본 문단·표(장 제목, 절 제목, ○, -, *, ※, □, 표 제목, 표 머리·몸 칸, 그림 칸, 상자) — **글은 전부 지움**
     버리는 것    본문 글·그림(BinData)·미리보기(Preview) — AURI 보고서 내용은 커밋하지 않습니다
     더하는 것    header.xml 에 글자 모양 2개(표 안 작은 회색 글 · 작성 예정 칸 회색 글) + 테두리 1개(회색 점선 칸)

   어떤 견본을 고르는지는 글 모양으로 찾습니다(예시안 3곳 모두 같은 틀 — 번호(ID)만 다름).
     장 제목 "1. …" · 절 제목 "1.1 …" · ○ 문단 "○ (목적) …" · - 문단 · * 주석 · ※ 표 아래 주석(글 조각 하나)
     □ 소제목 · 표 = 캡션이 "<표"로 시작하고 머리 칸(header=1)이 있는 첫 표 · 그림 = 캡션 "<그림" + 그림 · 상자 = ①②③ 1칸 표
   찾은 번호는 data/hwpx/result-template.json 에 적고, 화면 코드는 이 번호만 씁니다(숫자를 코드에 박지 않음).

     node tools/build-result-hwpx-template.mjs [정읍|관악구|남원|<hwpx 경로>]   (기본 정읍)
       → data/hwpx/result-template.hwpx + result-template.json
   ════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip, writeZip } from './lib/hwpx.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RECV = path.join(ROOT, 'docs', '02_수신자료');
const OUT = path.join(ROOT, 'data', 'hwpx');
const arg = process.argv[2] || '정읍';
const SRC = fs.existsSync(arg) ? arg : path.join(RECV, `20261118_AURI_김가은_결과보고서안_${arg}.hwpx`);
if (!fs.existsSync(SRC)) { console.error('예시안 hwpx 가 없습니다: ' + SRC); process.exit(1); }

/* ── XML 도우미 (assets/hwpx-export.js 와 같은 방식 — 문자열로 다룹니다) ── */
function blockEnd(x, start, tag) {
  const re = new RegExp('<(/?)' + tag + '(?=[\\s>/])[^>]*?(/?)>', 'g'); re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(x))) {
    if (m[1]) { depth--; if (depth === 0) return re.lastIndex; }
    else if (!m[2]) depth++;
    else if (depth === 0) return re.lastIndex;
  }
  return -1;
}
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (tag, name) => { const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"')); return m ? m[1] : null; };
const setAttr = (tag, name, v) => tag.replace(new RegExp('(\\s' + name + '=")[^"]*(")'), '$1' + v + '$2');
const stripLineseg = (x) => x.replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/g, '');
/** 문단 안 표·도형 덩어리 빼기 (글만 남겨 읽으려고) */
function removeBlocks(x, tags = ['hp:tbl', 'hp:container', 'hp:rect', 'hp:pic', 'hp:ctrl']) {
  for (const tag of tags) {
    let i;
    while ((i = x.search(new RegExp('<' + tag + '(?=[\\s>])'))) >= 0) { const e = blockEnd(x, i, tag); if (e < 0) break; x = x.slice(0, i) + x.slice(e); }
  }
  return x;
}
const tText = (x) => { let s = ''; x.replace(/<hp:t>([\s\S]*?)<\/hp:t>/g, (m, t) => { s += unesc(t.replace(/<hp:fwSpace\/>/g, '\u3000').replace(/<hp:(tab|nbSpace)[^>]*\/>/g, ' ').replace(/<[^>]+>/g, '')); return m; }); return s; };
/** 섹션 맨 위 문단 [{xml, pp, st, text, runs:[{cp, text, xml}]}] */
function topParas(x) {
  const out = []; const re = /<hp:p(?=[\s>])/g; re.lastIndex = x.indexOf('<hs:sec'); let m;
  while ((m = re.exec(x))) {
    const e = blockEnd(x, m.index, 'hp:p'); if (e < 0) break;
    const xml = x.slice(m.index, e); re.lastIndex = e;
    out.push(paraInfo(xml));
  }
  return out;
}
function paraInfo(xml) {
  const open = xml.slice(0, xml.indexOf('>') + 1);
  const flat = removeBlocks(stripLineseg(xml));
  const runs = [...flat.matchAll(/<hp:run charPrIDRef="(\d+)"(?:\/>|>([\s\S]*?)<\/hp:run>)/g)].map((a) => ({ cp: a[1], text: tText(a[2] || ''), xml: a[0] }));
  return { xml, open, pp: attr(open, 'paraPrIDRef'), st: attr(open, 'styleIDRef'), runs, text: runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim() };
}
/** 문단 안 첫 단계 표 [{xml, host(문단 여는 태그), hostCp}] */
function tablesIn(p) {
  const out = []; let i = 0; const x = p.xml;
  while ((i = x.indexOf('<hp:tbl ', i)) >= 0) {
    const e = blockEnd(x, i, 'hp:tbl'); if (e < 0) break;
    const before = x.slice(0, i); const run = before.match(/<hp:run charPrIDRef="(\d+)">(?![\s\S]*<hp:run )/);
    out.push({ xml: x.slice(i, e), hostPp: p.pp, hostCp: run ? run[1] : '0' });
    i = e;
  }
  return out;
}
function tableInfo(t) {
  const x = t.xml, open = x.slice(0, x.indexOf('>') + 1);
  const capM = x.match(/<hp:caption [^>]*>[\s\S]*?<\/hp:caption>/);
  const cap = capM ? { open: capM[0].match(/^<hp:caption [^>]*>/)[0], para: paraInfo(capM[0].match(/<hp:p [\s\S]*<\/hp:p>/)[0]) } : null;
  const rows = []; let j = 0;
  while ((j = x.indexOf('<hp:tr>', j)) >= 0) {
    const e = blockEnd(x, j, 'hp:tr'); const tr = x.slice(j, e); j = e;
    const cells = []; let k = 0;
    while ((k = tr.indexOf('<hp:tc ', k)) >= 0) {
      const ce = blockEnd(tr, k, 'hp:tc'); const tc = tr.slice(k, ce); k = ce;
      const topen = tc.slice(0, tc.indexOf('>') + 1);
      const paras = []; let q = 0;
      while ((q = tc.indexOf('<hp:p ', q)) >= 0) { const pe = blockEnd(tc, q, 'hp:p'); paras.push(paraInfo(tc.slice(q, pe))); q = pe; }
      const mg = tc.match(/<hp:cellMargin left="(\d+)" right="(\d+)" top="(\d+)" bottom="(\d+)"\/>/);
      cells.push({ xml: tc, header: attr(topen, 'header') === '1', bf: attr(topen, 'borderFillIDRef'), paras, margin: mg ? { l: +mg[1], r: +mg[2], t: +mg[3], b: +mg[4] } : null, hasPic: /<hp:pic /.test(tc) });
    }
    rows.push(cells);
  }
  const im = x.match(/<hp:inMargin left="(\d+)" right="(\d+)" top="(\d+)" bottom="(\d+)"\/><hp:tr>/);   // 표의 안 여백(첫 행 바로 앞) — 그림 요소 안 여백과 헷갈리지 않게
  const om = x.match(/<hp:outMargin left="(\d+)" right="(\d+)" top="(\d+)" bottom="(\d+)"\/>/);
  return { ...t, open, bf: attr(open, 'borderFillIDRef'), rowCnt: +attr(open, 'rowCnt'), colCnt: +attr(open, 'colCnt'), cap, capText: cap ? cap.para.text : '', rows,
    inMargin: im ? { l: +im[1], r: +im[2], t: +im[3], b: +im[4] } : null, outMargin: om ? { l: +om[1], r: +om[2], t: +om[3], b: +om[4] } : null };
}

/* ── 원본 읽기 ── */
const z = readZip(SRC);
const secNames = Object.keys(z).filter((k) => /^Contents\/section\d+\.xml$/.test(k)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
const secXml = secNames.map((n) => z[n].toString('utf8'));
let header = z['Contents/header.xml'].toString('utf8');
const paras = secXml.flatMap(topParas);
const tables = paras.flatMap((p) => tablesIn(p).map(tableInfo));

/* 글자 모양 정보 (굵게 · 크기 · 글꼴 · 색) */
const charPr = {};
for (const m of header.matchAll(/<hh:charPr id="(\d+)"[\s\S]*?<\/hh:charPr>/g)) {
  const s = m[0];
  charPr[m[1]] = { xml: s, height: +attr(s.slice(0, s.indexOf('>') + 1), 'height'), bold: /<hh:bold\/>/.test(s), font: (s.match(/<hh:fontRef hangul="(\d+)"/) || [])[1], ratio: +(s.match(/<hh:ratio hangul="(\d+)"/) || [])[1], spacing: +(s.match(/<hh:spacing hangul="(-?\d+)"/) || [])[1], color: attr(s.slice(0, s.indexOf('>') + 1), 'textColor') };
}
/** 같은 글꼴·크기의 굵은 글자 모양 (없으면 원래 것) — 비율이 가까운 것 먼저 */
function boldOf(cp) {
  const c = charPr[cp]; if (!c) return cp; if (c.bold) return cp;
  const cand = Object.entries(charPr).filter(([, v]) => v.bold && v.font === c.font && v.height === c.height && v.color === c.color).sort((a, b) => (Math.abs(a[1].ratio - c.ratio) - Math.abs(b[1].ratio - c.ratio)) || (Math.abs(a[1].spacing - c.spacing) - Math.abs(b[1].spacing - c.spacing)));
  return cand.length ? cand[0][0] : cp;
}

/* ── 견본 찾기 ── */
const need = (v, what) => { if (!v) { console.error('예시안에서 못 찾음: ' + what); process.exit(1); } return v; };
const find = (re, extra = () => true) => paras.find((p) => re.test(p.text) && extra(p));
const textRun = (p, i = 0) => p.runs.filter((r) => r.text.trim())[i];

const secPara = paras[0];
need(/<hp:secPr/.test(secPara.xml), '첫 문단의 용지 설정(secPr)');
const pagePr = secPara.xml.match(/<hp:pagePr [^>]*width="(\d+)" height="(\d+)"[^>]*>\s*<hp:margin [^>]*left="(\d+)" right="(\d+)"/);
const page = { width: +pagePr[1], height: +pagePr[2], left: +pagePr[3], right: +pagePr[4] };
page.textWidth = page.width - page.left - page.right;

/* 표지 — 제목 상자(도형 묶음) · 날짜 */
const coverP = paras.find((p) => /<hp:container /.test(p.xml) && /보고서/.test(tText(p.xml)));
const coverIdx = coverP ? paras.indexOf(coverP) : -1;
const blankP = coverIdx > 0 ? paras.slice(1, coverIdx).find((p) => !p.text) : null;
const dateP = find(/^\d{4}\.\s*\d{1,2}\.?$/);
const pageHiding = (secXml.join('').match(/<hp:ctrl><hp:pageHiding [^>]*\/><\/hp:ctrl>/) || [null])[0];
const partP = need(find(/결과\s*보고서\s*\((요약|본문)\)/), '요약/본문 표제');
const chapterP = need(find(/^\d{1,2}\.\s+[^\d\s]/), '장 제목 "1. …"');   // "2026. 11." (표지 날짜)는 빼고
const sectionP = need(find(/^\d+\.\d+\s+\S/), '절 제목 "1.1 …"');
const bulletP = need(find(/^○\s*\(/), '○ 문단');
const subP = need(find(/^-\s+\S/), '- 문단');
const noteP = need(find(/^\*\s+\S/), '* 주석');
/* 표 바로 아래(빈 문단은 건너뜀) 첫 "※" 문단 — 표 주석은 본문 주석보다 작은 글(정읍 <표 3-1> 아래 10pt) */
const tnoteP = need((() => {
  let afterTable = false;
  for (const p of paras) {
    if (/<hp:tbl /.test(p.xml) && !p.text) { afterTable = true; continue; }
    if (!p.text) continue;
    if (afterTable && /^※/.test(p.text) && p.runs.filter((r) => r.text.trim()).length === 1) return p;
    afterTable = false;
  }
  return find(/^※/, (p) => p.runs.filter((r) => r.text.trim()).length === 1 && !/<hp:tbl /.test(p.xml));
})(), '※ 표 아래 주석');
const subheadP = need(find(/^□\s+\S/), '□ 소제목');
/* 꾸밈 없는 본문 문단 모양 — 양쪽 정렬 · 들여쓰기 0 · 줄 간격 160% · 위 간격 3~12pt (header 에서). 없으면 ○ 문단 모양 */
const bodyPp = (() => {
  for (const m of header.matchAll(/<hh:paraPr id="(\d+)"[\s\S]*?<\/hh:paraPr>/g)) {
    const s = m[0], cs = s.match(/<hp:case[\s\S]*?<\/hp:case>/); const c = cs ? cs[0] : s;
    const prev = +((c.match(/<hc:prev value="(-?\d+)"/) || [])[1] || 0);
    if (/<hh:align horizontal="JUSTIFY"/.test(s) && /<hc:intent value="0"/.test(c) && /<hc:left value="0"/.test(c) && /<hh:lineSpacing type="PERCENT" value="160"/.test(c) && prev >= 300 && prev <= 1200 && /<hh:heading type="NONE"/.test(s)) return m[1];
  }
  return null;
})();

/* ○ 문단 — "○" 앞 조각(빈칸)은 그대로 앞붙이, "○ " 까지가 기호, 괄호 안 굵은 글이 꼬리표 */
const bi = bulletP.runs.findIndex((r) => r.text.includes('○'));
const bulletRun = bulletP.runs[bi];
const bulletMarker = bulletRun.text.slice(0, bulletRun.text.indexOf('○') + 1) + ' ';
const bulletTagCp = (bulletP.runs[bi + 1] && charPr[bulletP.runs[bi + 1].cp] && charPr[bulletP.runs[bi + 1].cp].bold) ? bulletP.runs[bi + 1].cp : boldOf(bulletRun.cp);
const subRun = subP.runs[0];
const subMarker = /^\s*-\s*$/.test(subRun.text) ? subRun.text : '- ';
const ni = noteP.runs.findIndex((r) => r.text.includes('*'));

/* 표 — 캡션 "<표" · 머리 칸이 있는 첫 표(3행 이상) */
/* 숫자 칸(등급 등)이 있는 표를 먼저 — 숫자·줄 머리·긴 글 칸 모양을 한 표에서 다 얻으려고 (정읍 <표 1-2>) */
const isNum = (t) => /^[\d.,%\-+]+$/.test(t);
const dataCands = tables.filter((t) => /^<표/.test(t.capText) && t.rows.length >= 3 && t.rows[0].some((c) => c.header) && t.rows[1].every((c) => c.paras.length));
const dataT = need(dataCands.find((t) => t.rows.slice(1).some((r) => r.some((c) => !c.header && c.paras.some((p) => isNum(p.text))))) || dataCands[0], '<표> 견본');
const headCell = dataT.rows[0].find((c) => c.header);
const headCps = [...new Set(dataT.rows.filter((r) => r.some((c) => c.header)).flat().filter((c) => c.header).flatMap((c) => c.paras.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.cp))))];
const headCp = headCps.find((cp) => charPr[cp] && charPr[cp].bold) || headCps[0];
const headSubCp = headCps.find((cp) => charPr[cp] && !charPr[cp].bold && charPr[cp].height <= charPr[headCp].height) || headCp;
const bodyRows = dataT.rows.filter((r) => !r.some((c) => c.header));
const bodyBf = [...new Set(bodyRows.map((r) => r[0].bf))].slice(0, 2);
const bodyCells = bodyRows.flat();
const cellP = (test) => { for (const c of bodyCells) for (const p of c.paras) if (p.text && test(p.text, c, p)) return p; return null; };
const numP = cellP((t) => isNum(t)) || cellP(() => true);
const rowHeadP = cellP((t, c) => bodyRows.some((r) => r[0] === c)) || numP;
const cellW = (c) => +((c.xml.match(/<hp:cellSz width="(\d+)"/) || [])[1] || 0);
const widest = bodyRows[0].reduce((a, c) => (cellW(c) > cellW(a) ? c : a));
const textP = widest.paras.find((p) => p.text) || numP;
/* 표 안 "• …" 줄 — 예시안에서 가장 많이 쓴 문단 모양 */
const bulletParas = tables.flatMap((t) => t.rows.flat().filter((c) => !c.header).flatMap((c) => c.paras.filter((p) => /^•/.test(p.text))));
const ppCount = {}; bulletParas.forEach((p) => { ppCount[p.pp] = (ppCount[p.pp] || 0) + 1; });
const topPp = Object.keys(ppCount).sort((a, b) => ppCount[b] - ppCount[a])[0];
const cellBulletP = bulletParas.find((p) => p.pp === topPp) || textP;
const textCp = textRun(textP).cp;

/* 그림 칸 · 상자 */
const figT = tables.find((t) => /^<그림/.test(t.capText) && t.rows.length === 1 && t.rows[0].length === 1 && t.rows[0][0].hasPic);
const boxT = tables.find((t) => t.rows.length === 1 && t.rows[0].length === 1 && t.rows[0][0].paras.filter((p) => /^[①②③]/.test(p.text)).length >= 2);
const figPicPara = figT ? paraInfo(figT.rows[0][0].xml.match(/<hp:p [\s\S]*<\/hp:p>/)[0]) : null;
const figPicCp = figT ? (figT.rows[0][0].xml.match(/<hp:run charPrIDRef="(\d+)"><hp:pic /) || [])[1] : null;

/* ── header.xml — 글자 모양 2개 · 테두리 1개 더하기, 구역 수 1 ── */
let nextCp = Math.max(...Object.keys(charPr).map(Number)) + 1;   // id 는 0 부터 빈틈없이 — 새 것은 맨 뒤 번호
const addCharPr = (base, edit) => {
  const id = String(nextCp++);
  const x = edit(charPr[base].xml.replace(/^<hh:charPr id="\d+"/, `<hh:charPr id="${id}"`));
  charPr[id] = { xml: x };
  header = header.replace('</hh:charProperties>', x + '</hh:charProperties>');
  return id;
};
const cellSubCp = addCharPr(textCp, (x) => setAttr(setAttr(x, 'height', '900'), 'textColor', '#64748B').replace('<hh:bold/>', ''));
const waitCp = addCharPr(textRun(tnoteP).cp, (x) => setAttr(x, 'textColor', '#7F7F7F').replace('<hh:bold/>', ''));
header = header.replace(/(<hh:charProperties itemCnt=")(\d+)/, (m, a, n) => a + (+n + 2));
const bfIds = [...header.matchAll(/<hh:borderFill id="(\d+)"/g)].map((a) => +a[1]);
const waitBf = String(Math.max(...bfIds) + 1);
{
  const baseId = figT ? figT.rows[0][0].bf : dataT.rows[1][0].bf;
  const base = header.match(new RegExp('<hh:borderFill id="' + baseId + '"[\\s\\S]*?</hh:borderFill>'))[0];
  let x = base.replace(/^<hh:borderFill id="\d+"/, `<hh:borderFill id="${waitBf}"`);
  x = x.replace(/<hh:(left|right|top|bottom)Border type="[A-Z_]+" width="[^"]*" color="[^"]*"\/>/g, (m, side) => `<hh:${side}Border type="DASH" width="0.12 mm" color="#A6A6A6"/>`)
    .replace(/<hc:fillBrush>[\s\S]*?<\/hc:fillBrush>/, '');
  header = header.replace('</hh:borderFills>', x + '</hh:borderFills>').replace(/(<hh:borderFills itemCnt=")(\d+)/, (m, a, n) => a + (+n + 1));
}
/* 문단 모양 더하기(복제 + 한 군데만 바꿈)
   · 장·절·소제목 = "다음 문단과 함께"(keepWithNext) — 제목만 쪽 끝에 홀로 남지 않게 (예시안은 손으로 쪽을 맞춤)
   · 표 안 긴 글 = 왼쪽 정렬 — 양쪽 정렬이면 " · " 로 이은 짧은 항목들 사이가 크게 벌어짐 */
let nextPp = Math.max(...[...header.matchAll(/<hh:paraPr id="(\d+)"/g)].map((a) => +a[1])) + 1, addedPp = 0;
const addParaPr = (base, edit) => {
  const src = header.match(new RegExp('<hh:paraPr id="' + base + '"[\\s\\S]*?</hh:paraPr>'))[0];
  const id = String(nextPp++); addedPp++;
  header = header.replace('</hh:paraProperties>', edit(src.replace(/^<hh:paraPr id="\d+"/, `<hh:paraPr id="${id}"`)) + '</hh:paraProperties>');
  return id;
};
const keepNext = (x) => x.replace(/keepWithNext="0"/, 'keepWithNext="1"');
const chapterKeepPp = addParaPr(chapterP.pp, keepNext);
const sectionKeepPp = addParaPr(sectionP.pp, keepNext);
const subheadKeepPp = addParaPr(subheadP.pp, keepNext);
const toLeft = (x) => x.replace(/<hh:align horizontal="[A-Z]+"/, '<hh:align horizontal="LEFT"');
const textLeftPp = addParaPr(textP.pp, toLeft);
const bulletLeftPp = addParaPr(cellBulletP.pp, toLeft);
header = header.replace(/(<hh:paraProperties itemCnt=")(\d+)/, (m, a, n) => a + (+n + addedPp));
header = header.replace(/(<hh:head [^>]*secCnt=")\d+/, '$11');

/* ── 견본 문단 (글은 자리표시로 바꿈) ── */
const P = (pp, st, cp, text, pb = 0) => `<hp:p id="2147483648" paraPrIDRef="${pp}" styleIDRef="${st || 0}" pageBreak="${pb}" columnBreak="0" merged="0"><hp:run charPrIDRef="${cp}"><hp:t>${esc(text)}</hp:t></hp:run></hp:p>`;
/** 복제한 덩어리의 글을 모두 지우고 첫 글 자리에만 label */
function blank(x, label) {
  let n = 0;
  x = stripLineseg(x).replace(/<hp:shapeComment>[\s\S]*?<\/hp:shapeComment>/g, '<hp:shapeComment></hp:shapeComment>');
  return x.replace(/<hp:t>[\s\S]*?<\/hp:t>/g, () => (n++ === 0 ? `<hp:t>${esc(label)}</hp:t>` : '<hp:t></hp:t>'));
}
/** 표 견본 — 머리 1행 + 몸 2행만 남기고 칸마다 글 지움 */
function sampleTable(t, keepRows, labelOf) {
  let x = t.xml.replace(/<hp:caption [\s\S]*?<\/hp:caption>/, (c) => blank(c, labelOf('caption')));
  const trs = []; let j = 0;
  while ((j = x.indexOf('<hp:tr>', j)) >= 0) { const e = blockEnd(x, j, 'hp:tr'); trs.push({ s: j, e }); j = e; }
  const keep = trs.slice(0, keepRows);
  let body = keep.map((r, ri) => {
    let tr = x.slice(r.s, r.e);
    /* 아래 행으로 이어진 병합(rowSpan)은 남긴 행 안으로 줄임 */
    tr = tr.replace(/<hp:cellSpan colSpan="(\d+)" rowSpan="(\d+)"\/>/g, (m, cs, rs) => `<hp:cellSpan colSpan="${cs}" rowSpan="${Math.min(+rs, keepRows - ri)}"/>`);
    let k = 0;
    return tr.replace(/<hp:tc [\s\S]*?<\/hp:tc>/g, (tc) => blank(tc.replace(/<hp:pic [\s\S]*?<\/hp:pic>/g, ''), labelOf(ri === 0 && /header="1"/.test(tc) ? 'head' : 'body', k++)));
  }).join('');
  x = x.slice(0, trs[0].s) + body + x.slice(trs[trs.length - 1].e);
  x = setAttr(x.replace(/^<hp:tbl [^>]*>/, (o) => setAttr(o, 'rowCnt', String(keep.length))), 'id', '1000000001');
  return x;
}
const emptied = (p) => blank(removeBlocks(p.xml, ['hp:tbl', 'hp:ctrl']), '');
const samples = [];
if (blankP) samples.push(P(blankP.pp, blankP.st, blankP.runs[0] ? blankP.runs[0].cp : '0', ''));
let coverXml = null;
if (coverP) {
  /* 제목 상자: 도형 안 글을 {{제목}} · {{지자체}} 두 자리로 — 한 줄 바꿈은 그대로 */
  coverXml = stripLineseg(coverP.xml).replace(/(<hp:drawText [^>]*>[\s\S]*?<hp:p [^>]*>)([\s\S]*?)(<\/hp:p>)/, (m, a, runs, c) => {
    const rr = [...runs.matchAll(/<hp:run charPrIDRef="(\d+)">([\s\S]*?)<\/hp:run>/g)];
    const textRuns = rr.filter((r) => /<hp:t>[^<]+/.test(r[2]));
    const brRun = rr.find((r) => /<hp:lineBreak\/>/.test(r[2]));
    const titleCp = (textRuns.find((r) => charPr[r[1]] && charPr[r[1]].height >= 2600) || textRuns[0])[1];
    const regionCp = textRuns[textRuns.length - 1][1];
    return `${a}<hp:run charPrIDRef="${titleCp}"><hp:t>{{제목}}</hp:t></hp:run>${brRun ? `<hp:run charPrIDRef="${brRun[1]}"><hp:t><hp:lineBreak/></hp:t></hp:run>` : ''}<hp:run charPrIDRef="${regionCp}"><hp:t>{{지자체}}</hp:t></hp:run>${c}`;
  }).replace(/<hp:shapeComment>[\s\S]*?<\/hp:shapeComment>/g, '<hp:shapeComment></hp:shapeComment>');
  samples.push(coverXml);
}
if (dateP) samples.push(P(dateP.pp, dateP.st, textRun(dateP).cp, 'YYYY. MM.'));
samples.push(P(partP.pp, partP.st, textRun(partP).cp, '지역 안전진단 결과 보고서(요약) — 표제', 1));
samples.push(P(chapterP.pp, chapterP.st, textRun(chapterP).cp, '1. 장 제목'));
samples.push(P(sectionP.pp, sectionP.st, textRun(sectionP).cp, '1.1 절 제목'));
samples.push(`<hp:p id="2147483648" paraPrIDRef="${bulletP.pp}" styleIDRef="${bulletP.st}" pageBreak="0" columnBreak="0" merged="0">${bulletP.runs.slice(0, bi).map((r) => r.xml).join('')}<hp:run charPrIDRef="${bulletRun.cp}"><hp:t>${esc(bulletMarker)}(</hp:t></hp:run><hp:run charPrIDRef="${bulletTagCp}"><hp:t>꼬리표</hp:t></hp:run><hp:run charPrIDRef="${bulletRun.cp}"><hp:t>) 문단 견본</hp:t></hp:run></hp:p>`);
samples.push(`<hp:p id="2147483648" paraPrIDRef="${subP.pp}" styleIDRef="${subP.st}" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${subRun.cp}"><hp:t>${esc(subMarker)}문단 견본</hp:t></hp:run></hp:p>`);
samples.push(`<hp:p id="2147483648" paraPrIDRef="${noteP.pp}" styleIDRef="${noteP.st}" pageBreak="0" columnBreak="0" merged="0">${noteP.runs.slice(0, ni).map((r) => r.xml).join('')}<hp:run charPrIDRef="${noteP.runs[ni].cp}"><hp:t>* 주석</hp:t></hp:run></hp:p>`);
samples.push(P(subheadP.pp, subheadP.st, textRun(subheadP).cp, '□ 소제목'));
samples.push(`<hp:p id="2147483648" paraPrIDRef="${dataT.hostPp}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${dataT.hostCp}">${sampleTable(dataT, 3, (k, i) => (k === 'caption' ? '<표 0-0> 표 제목' : k === 'head' ? '머리 칸' : i === 0 ? '줄 머리' : '몸 칸'))}<hp:t/></hp:run></hp:p>`);
samples.push(P(tnoteP.pp, tnoteP.st, textRun(tnoteP).cp, '※ 표 아래 주석'));
if (boxT) samples.push(`<hp:p id="2147483648" paraPrIDRef="${boxT.hostPp}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${boxT.hostCp}">${sampleTable(boxT, 1, (k) => (k === 'caption' ? '<상자 제목>' : '① 상자 항목'))}<hp:t/></hp:run></hp:p>`);
if (figT) samples.push(`<hp:p id="2147483648" paraPrIDRef="${figT.hostPp}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${figT.hostCp}">${sampleTable(figT, 1, (k) => (k === 'caption' ? '<그림 0-0> 그림 제목' : '(그림 자리)'))}<hp:t/></hp:run></hp:p>`);

/* 첫 문단: 용지·여백(secPr)과 쪽 번호 조판만 남기고 글은 비움 */
const firstPara = stripLineseg(secPara.xml).replace(/<hp:t>[\s\S]*?<\/hp:t>/g, '<hp:t/>');
const secHead = secXml[0].slice(0, secXml[0].indexOf('>', secXml[0].indexOf('<hs:sec')) + 1);
const section0 = secHead + firstPara + samples.join('') + '</hs:sec>';
/* 안전 점검 — 예시안 본문 글이 남지 않았는지 (자리표시·서식 이름 말고 한글 글이 있으면 멈춤) */
{
  const left = tText(section0).replace(/\{\{[^}]+\}\}/g, '').replace(/[\s\u3000]+/g, ' ');
  const allowed = ['지역 안전진단 결과 보고서(요약) — 표제', '1. 장 제목', '1.1 절 제목', '꼬리표', '문단 견본', '* 주석', '□ 소제목', '<표 0-0> 표 제목', '머리 칸', '줄 머리', '몸 칸', '※ 표 아래 주석', '<상자 제목>', '① 상자 항목', '<그림 0-0> 그림 제목', '(그림 자리)', 'YYYY. MM.', bulletMarker.trim(), subMarker.trim()];
  let rest = left; for (const a of allowed) rest = rest.split(a).join(' ');
  rest = rest.replace(/[()\-○*\s]/g, '');
  if (rest) { console.error('견본에 예시안 글이 남았습니다: ' + rest.slice(0, 200)); process.exit(1); }
}

/* content.hpf — 그림·다른 구역 목록 빼고 제목 비움 */
let hpf = z['Contents/content.hpf'].toString('utf8')
  .replace(/<opf:item id="[^"]+" href="BinData\/[^"]+"[^>]*\/>/g, '')
  .replace(/<opf:item id="section[1-9]\d*"[^>]*\/>/g, '').replace(/<opf:itemref idref="section[1-9]\d*"[^>]*\/>/g, '')
  .replace(/<opf:title>[\s\S]*?<\/opf:title>/, '<opf:title>지역 안전진단 결과 보고서(안)</opf:title>')
  .replace(/(<opf:meta name="(creator|lastsaveby)" content="text">)[^<]*/g, '$1')
  .replace(/(<opf:meta name="(CreatedDate|ModifiedDate|date)" content="text">)[^<]*/g, '$1');
let rdf = z['META-INF/container.rdf'].toString('utf8')
  .replace(/<rdf:Description rdf:about=""><ns0:hasPart [^>]*rdf:resource="Contents\/section[1-9]\d*\.xml"\/><\/rdf:Description><rdf:Description rdf:about="Contents\/section[1-9]\d*\.xml">[\s\S]*?<\/rdf:Description>/g, '');
const settings = z['settings.xml'].toString('utf8').replace(/<ha:CaretPosition [^>]*\/>/, '<ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/>');

const entries = [
  { name: 'mimetype', data: z.mimetype },
  { name: 'version.xml', data: z['version.xml'] },
  { name: 'Contents/header.xml', data: Buffer.from(header, 'utf8') },
  { name: 'Contents/section0.xml', data: Buffer.from(section0, 'utf8') },
  { name: 'Preview/PrvText.txt', data: Buffer.from('지역 안전진단 결과 보고서(안)\r\n', 'utf8') },
  { name: 'settings.xml', data: Buffer.from(settings, 'utf8') },
  { name: 'META-INF/container.rdf', data: Buffer.from(rdf, 'utf8') },
  { name: 'Contents/content.hpf', data: Buffer.from(hpf, 'utf8') },
  { name: 'META-INF/container.xml', data: z['META-INF/container.xml'] },
  { name: 'META-INF/manifest.xml', data: z['META-INF/manifest.xml'] },
];
fs.mkdirSync(OUT, { recursive: true });
const buf = writeZip(entries);
fs.writeFileSync(path.join(OUT, 'result-template.hwpx'), buf);

/* ── 화면 코드가 쓰는 번호표 ── */
const S = (p, cp) => ({ pp: p.pp, st: p.st || '0', cp: cp || textRun(p).cp });
const map = {
  _about: '결과보고서 한글(hwpx) 내려받기 서식 번호표 — tools/build-result-hwpx-template.mjs 가 만듦(손으로 고치지 않음). 번호는 Contents/header.xml 의 글자 모양(charPr)·문단 모양(paraPr)·스타일(style)·테두리(borderFill) id',
  source: path.basename(SRC) + ' (서식만)',
  page,
  cover: { container: !!coverXml, blank: blankP ? { pp: blankP.pp, st: blankP.st || '0', cp: blankP.runs[0] ? blankP.runs[0].cp : '0' } : null,
    date: dateP ? S(dateP) : null, kicker: coverP ? { pp: dateP ? dateP.pp : partP.pp, st: '0', cp: (coverP.xml.match(/^<hp:p [^>]*><hp:run charPrIDRef="(\d+)">/) || [])[1] || textRun(dateP).cp } : null,
    pageHiding },
  partTitle: { ...S(partP), cpSuffix: (textRun(partP, 1) || textRun(partP)).cp },
  chapter: { ...S(chapterP), pp: chapterKeepPp }, section: { ...S(sectionP), pp: sectionKeepPp }, subhead: { ...S(subheadP), pp: subheadKeepPp },
  body: { pp: bodyPp || bulletP.pp, st: '0', cp: bulletRun.cp, cpBold: bulletTagCp },
  bullet: { pp: bulletP.pp, st: bulletP.st || '0', cp: bulletRun.cp, cpBold: bulletTagCp, prefix: bulletP.runs.slice(0, bi).map((r) => r.xml).join(''), marker: bulletMarker },
  sub: { pp: subP.pp, st: subP.st || '0', cp: subRun.cp, cpBold: boldOf(subRun.cp), marker: subMarker },
  note: { pp: noteP.pp, st: noteP.st || '0', cp: noteP.runs[ni].cp, cpBold: boldOf(noteP.runs[ni].cp), prefix: noteP.runs.slice(0, ni).map((r) => r.xml).join('') },
  tableNote: { ...S(tnoteP), cpBold: boldOf(textRun(tnoteP).cp) },
  caption: { pp: dataT.cap.para.pp, st: dataT.cap.para.st || '0', cp: textRun(dataT.cap.para).cp, side: attr(dataT.cap.open, 'side'), width: +attr(dataT.cap.open, 'width'), gap: +attr(dataT.cap.open, 'gap') },
  table: {
    bf: dataT.bf, host: { pp: dataT.hostPp, cp: dataT.hostCp }, outMargin: dataT.outMargin, inMargin: dataT.inMargin,
    head: { bf: headCell.bf, pp: headCell.paras[0].pp, st: headCell.paras[0].st || '0', cp: headCp, cpSub: headSubCp, margin: headCell.margin },
    body: { bf: bodyBf, margin: bodyRows[0][0].margin,
      text: S(textP, textCp), textLeft: { ...S(textP, textCp), pp: textLeftPp }, num: S(numP), rowHead: S(rowHeadP), bullet: { ...S(cellBulletP, textCp), pp: bulletLeftPp },
      cpBold: boldOf(textCp), cpSub: cellSubCp },
  },
  figure: figT ? { bf: figT.bf, cellBf: figT.rows[0][0].bf, inMargin: figT.inMargin, outMargin: figT.outMargin, cellMargin: figT.rows[0][0].margin,
    pic: { pp: figPicPara.pp, st: figPicPara.st || '0', cp: figPicCp || textCp }, caption: S(figT.cap.para), captionSide: attr(figT.cap.open, 'side'), host: { pp: figT.hostPp, cp: figT.hostCp } } : null,
  box: boxT ? { bf: boxT.bf, cellBf: boxT.rows[0][0].bf, inMargin: boxT.inMargin, cellMargin: boxT.rows[0][0].margin,
    caption: boxT.cap ? S(boxT.cap.para) : null, item: (() => { const p = boxT.rows[0][0].paras.find((q) => /^[①②③]/.test(q.text)); const s = S(p); return { ...s, cpBold: boldOf(s.cp) }; })(), host: { pp: boxT.hostPp, cp: boxT.hostCp } } : null,
  wait: { bf: waitBf, cp: waitCp },
  added: { charPr: { cellSub: cellSubCp, waitText: waitCp }, borderFill: { waitBox: waitBf }, paraPr: { chapterKeep: chapterKeepPp, sectionKeep: sectionKeepPp, subheadKeep: subheadKeepPp, cellTextLeft: textLeftPp, cellBulletLeft: bulletLeftPp } },
};
fs.writeFileSync(path.join(OUT, 'result-template.json'), JSON.stringify(map, null, 1));
console.log(`${path.basename(SRC)} → data/hwpx/result-template.hwpx ${(buf.length / 1024).toFixed(0)}KB + result-template.json`);
console.log(`  용지 ${page.width}×${page.height} 본문 폭 ${page.textWidth} · 장 pp${map.chapter.pp}/cp${map.chapter.cp} · 절 pp${map.section.pp}/cp${map.section.cp} · ○ pp${map.bullet.pp}/cp${map.bullet.cp}(굵게 ${map.bullet.cpBold}) · - pp${map.sub.pp} · * pp${map.note.pp}/cp${map.note.cp} · ※ pp${map.tableNote.pp}/cp${map.tableNote.cp} · □ pp${map.subhead.pp}/cp${map.subhead.cp}`);
console.log(`  표 ${dataT.capText} — 머리 bf${map.table.head.bf}/cp${map.table.head.cp} · 몸 bf${bodyBf.join('·')} 글 cp${textCp} 숫자 pp${map.table.body.num.pp} · 그림 ${figT ? figT.capText : '없음'} · 상자 ${boxT ? '있음' : '없음'} · 표지 ${coverXml ? '제목 상자' : '없음'}`);
console.log(`  더한 서식: 글자 모양 ${cellSubCp}(표 안 작은 회색) · ${waitCp}(작성 예정 회색) · 테두리 ${waitBf}(회색 점선) · 문단 모양 ${chapterKeepPp}·${sectionKeepPp}·${subheadKeepPp}(제목 다음과 함께) · ${textLeftPp}·${bulletLeftPp}(표 글·• 줄 왼쪽 정렬)`);
