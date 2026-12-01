/* ════════════════════════════════════════════════════════════════════
   결과보고서 탭 → 한글(hwpx) 내려받기 (2026-12-01, AURI 요청 — 연구진이 한글에서 이어서 고칠 수 있게)

   ★ 원리 — 화면(#docE)에 그려진 문서를 위에서부터 읽어, AURI 예시안(정읍)의 서식으로 한글 문서를 새로 짭니다.
     사전진단서 내려받기(assets/hwpx-export.js)는 AURI 원본 파일에 몇 자리만 끼워 넣지만, 결과보고서는 원본이 없어서
     예시안에서 떼어 낸 **서식 틀**(data/hwpx/result-template.hwpx)에 글·표·그림을 채웁니다.
     틀과 서식 번호표(result-template.json)는 tools/build-result-hwpx-template.mjs 가 만듭니다 — 번호를 여기 박지 않습니다.

     화면                        →  한글
     표지(section.cover)          →  AURI 표지(제목 상자 · 날짜) + 쪽 나눔, 표지는 쪽 번호 숨김
     장(section.chapter)          →  새 쪽에서 시작. h2 = 장 제목(요약은 가운데 표제), h3 "1.1" = 절 제목, h3 "1." = 장 제목 모양, 그 밖 h3 = □ 소제목 모양
     p.bullet / .rr-sub / .note-under  →  ○ 문단 / - 문단 / * 주석(표·그림 바로 아래면 작은 ※ 표 주석)
     span.tag "(목적)"            →  괄호 안만 굵게(AURI 표기)
     table.rr-t                   →  진짜 한글 표 — 머리 칸 남색 바탕·흰 글, 몸 칸 줄무늬, 병합(rowspan·colspan) 그대로, 표 제목은 표 위 캡션
                                     칸 너비 = 화면에 그려진 비율(안 보이면 style width % → 글 길이)
     figure img                   →  그림(1600px JPEG) + 위 캡션 — 지도를 아직 못 그렸으면 "[작성 예정]" 칸
     div.rr-wait                  →  회색 점선 칸 "[작성 예정] …" (연구진이 채울 자리)
     div.rr-box                   →  AURI 방법론 상자(점선·회색 바탕)
   줄 배치(linesegarray)는 넣지 않습니다 — 한글이 열 때 다시 계산합니다(사전진단서 내려받기에서 배운 것).
   글(XML)은 압축, 그림은 무압축 — zip 쓰기는 AuriHwpx.writeZip 을 그대로 씁니다.

     AuriResultHwpx.build(rootEl, templateBytes, map, { title }) → Promise<{ bytes, report }>
   ════════════════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';
  const td = new TextDecoder(), te = new TextEncoder();
  const PID = '2147483648';
  const IMG_MAX = 1600, JPEG_Q = 0.85;
  /* XML 에 넣을 수 없는 제어 문자는 뺍니다 (복사해 붙인 글에 섞여 들어오면 한글이 파일을 못 엽니다) */
  const BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
  const esc = (s) => String(s == null ? '' : s).replace(BAD, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const U = () => root.AuriHwpx.util;

  /* ── 화면에서 건너뛸 것 ─────────────────────────────────────────── */
  const SKIP_TAGS = /^(SCRIPT|STYLE|BUTTON|INPUT|TEXTAREA|SELECT|OPTION|TEMPLATE|NOSCRIPT|SVG|CANVAS|IFRAME|LINK|META)$/;
  function skipEl(el) {
    if (el.nodeType !== 1) return false;
    if (SKIP_TAGS.test(el.tagName) || el.hidden || el.classList.contains('screen-only')) return true;
    const cs = el.ownerDocument.defaultView.getComputedStyle(el);
    return !!cs && cs.display === 'none';
  }

  /* ── 글 조각 — 요소 안 글을 줄(<br>·블록 요소) 단위로, 조각마다 굵게(b)·작은 글(s)·꼬리표(tag) ── */
  function lines(el, base) {
    const out = [[]];
    const nl = () => { if (out[out.length - 1].length) out.push([]); };
    (function walk(node, st) {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { const t = n.nodeValue.replace(/\s+/g, ' '); if (t) out[out.length - 1].push({ t, b: st.b, s: st.s, tag: st.tag }); continue; }
        if (n.nodeType !== 1 || skipEl(n)) continue;
        const tag = n.tagName, c = n.classList;
        if (tag === 'BR') { out.push([]); continue; }
        if (tag === 'IMG') continue;
        const block = /^(DIV|P|LI|UL|OL|H[1-6]|TABLE|FIGURE|SECTION|FIGCAPTION)$/.test(tag);
        if (block) nl();
        walk(n, { b: st.b || tag === 'B' || tag === 'STRONG' || c.contains('tag'), s: st.s || c.contains('h-sub') || c.contains('rr-sub-l'), tag: st.tag || c.contains('tag') });
        if (block) nl();
      }
    })(el, base || { b: false, s: false, tag: false });
    return out.map(tidy).filter((l) => l.length);
  }
  function tidy(segs) {
    const m = [];
    for (const g of segs) { const l = m[m.length - 1]; if (l && l.b === g.b && l.s === g.s && l.tag === g.tag) l.t += g.t; else m.push(Object.assign({}, g)); }
    for (let i = 1; i < m.length; i++) if (/\s$/.test(m[i - 1].t) && /^\s/.test(m[i].t)) m[i].t = m[i].t.replace(/^\s+/, '');
    if (m.length) { m[0].t = m[0].t.replace(/^\s+/, ''); m[m.length - 1].t = m[m.length - 1].t.replace(/\s+$/, ''); }
    return m.filter((g) => g.t);
  }
  const plain = (L) => L.map((segs) => segs.map((g) => g.t).join('')).join(' ').replace(/\s+/g, ' ').trim();
  /** 캡션 글 — 본 글 + (작은 글은 괄호 안에) */
  function captionText(el) {
    if (!el) return '';
    const segs = lines(el).flat();
    const main = segs.filter((g) => !g.s).map((g) => g.t).join(' ').replace(/\s+/g, ' ').trim();
    const sub = segs.filter((g) => g.s).map((g) => g.t).join(' ').replace(/\s+/g, ' ').trim();
    return main + (sub ? ` (${sub})` : '');
  }

  /* ── 문단 ──────────────────────────────────────────────────────── */
  const run = (cp, t) => `<hp:run charPrIDRef="${cp}"><hp:t>${esc(t)}</hp:t></hp:run>`;
  const brRun = (cp) => `<hp:run charPrIDRef="${cp}"><hp:t><hp:lineBreak/></hp:t></hp:run>`;
  const pOpen = (st, pb) => `<hp:p id="${PID}" paraPrIDRef="${st.pp}" styleIDRef="${st.st || 0}" pageBreak="${pb ? 1 : 0}" columnBreak="0" merged="0">`;
  /** 조각 → 글 조각(run). 꼬리표 "(목적)" 은 괄호 안만 굵게 — AURI 예시안 표기 */
  function runsOf(segs, st) {
    return segs.map((g) => {
      if (g.cp) return run(g.cp, g.t);   // 범례 색 점처럼 글자 모양을 따로 정한 조각
      if (g.s) return run(st.cpSub || st.cp, g.t);
      if (g.b) {
        const m = g.tag && g.t.match(/^\((.+)\)$/);
        if (m) return run(st.cp, '(') + run(st.cpBold || st.cp, m[1]) + run(st.cp, ')');
        return run(st.cpBold || st.cp, g.t);
      }
      return run(st.cp, g.t);
    }).join('');
  }
  /** 문단 하나 — L(줄 목록)은 줄 바꿈(lineBreak)으로 잇습니다 */
  function para(st, L, o) {
    o = o || {};
    let body = (o.prefix || '') + (o.marker ? run(st.cp, o.marker) : '');
    (L || []).forEach((segs, i) => { if (i) body += brRun(st.cp); body += runsOf(segs, st); });
    if (!body) body = `<hp:run charPrIDRef="${st.cp}"/>`;
    return pOpen(st) + body + '</hp:p>';
  }
  const textLines = (t) => [[{ t: String(t), b: false, s: false }]];

  /* ── 표 ────────────────────────────────────────────────────────── */
  const POS = '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>';
  /* (12/01 바뀜: 자료 표는 tableXml 이 한 쪽 분량씩 잘라 글자처럼 취급(POS)으로 두고, 한 쪽보다 큰 조각만 아래 POS_FLOW) 자료 표는 "글자처럼 취급"을 끕니다 — 글자처럼 놓인 표는 쪽을 넘어 나뉘지 못해, 긴 표가 통째로 다음 쪽으로 밀리고 쪽 끝을 넘쳤습니다(관악 <표 5-1>, 12/01).
     AURI 예시안의 긴 표(<표 5-1> 등)와 같은 배치 — 문단 기준 위, 단 가운데 */
  const POS_FLOW = '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="CENTER" vertOffset="0" horzOffset="0"/>';
  const SUB = (va) => `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${va || 'CENTER'}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">`;
  const mg = (tag, m) => `<hp:${tag} left="${m.l}" right="${m.r}" top="${m.t}" bottom="${m.b}"/>`;
  function captionXml(M, text, W, st, side) {
    if (!text) return '';
    const c = M.caption;
    return `<hp:caption side="${side || c.side || 'TOP'}" fullSz="0" width="${c.width || 8504}" gap="${c.gap || 850}" lastWidth="${W}">${SUB('TOP')}${pOpen(st || c)}${run((st || c).cp, text)}</hp:p></hp:subList></hp:caption>`;
  }
  function tblOpen(ctx, o) {
    return `<hp:tbl id="${U().rid()}" zOrder="${ctx.z++}" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="${o.pageBreak || 'CELL'}" repeatHeader="${o.repeat ? 1 : 0}" rowCnt="${o.rows}" colCnt="${o.cols}" cellSpacing="0" borderFillIDRef="${o.bf}" noAdjust="0"><hp:sz width="${o.W}" widthRelTo="ABSOLUTE" height="${o.H}" heightRelTo="ABSOLUTE" protect="0"/>${o.flow ? POS_FLOW : POS}${mg('outMargin', o.out)}${o.caption || ''}${mg('inMargin', o.inm)}`;
  }
  const tc = (o) => `<hp:tc name="" header="${o.head ? 1 : 0}" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${o.bf}">${SUB(o.va)}${o.paras}</hp:subList><hp:cellAddr colAddr="${o.c}" rowAddr="${o.r}"/><hp:cellSpan colSpan="${o.cs}" rowSpan="${o.rs}"/><hp:cellSz width="${o.w}" height="${o.h}"/>${mg('cellMargin', o.m)}</hp:tc>`;
  const hostPara = (M, inner) => `${pOpen({ pp: M.table.host.pp, st: 0 })}<hp:run charPrIDRef="${M.table.host.cp}">${inner}<hp:t/></hp:run></hp:p>`;
  /** 표 폭 — 본문 폭에서 표 바깥 여백과 여유 2mm 를 뺌 */
  const tableW = (M) => M.page.textWidth - M.table.outMargin.l - M.table.outMargin.r - 200;

  /** 글 높이 어림(HWPUNIT) — 한글 글자는 1칸, 영문·숫자는 0.55칸. 한글이 열 때 다시 맞추지만 처음 모양이 크게 어긋나지 않게 */
  function textUnits(text) { let u = 0; for (const ch of String(text)) u += /[\u1100-\u11FF\u2460-\u24FF\u25A0-\u27BF\u3000-\u9FFF\uAC00-\uD7AF\uFF00-\uFFEF]/.test(ch) ? 1 : 0.55; return u; }
  function estLines(text, innerW, fontH) {
    const per = Math.max(4, innerW / (fontH * 0.85));
    return Math.max(1, Math.ceil(textUnits(text) / per));
  }

  /** <table> → 칸 격자 [{el, r, c, cs, rs, head}] (rowspan 으로 덮인 자리는 건너뜀, 빈자리는 빈 칸으로 채움) */
  function gridOf(tableEl) {
    const rows = [...tableEl.rows].filter((tr) => !skipEl(tr));
    const occ = [], cells = [];
    rows.forEach((tr, r) => {
      let c = 0;
      const head = tr.parentNode && tr.parentNode.tagName === 'THEAD';
      for (const cell of tr.cells) {
        if (skipEl(cell)) continue;
        while (occ[r] && occ[r][c]) c++;
        const cs = Math.max(1, cell.colSpan || 1), rs = Math.max(1, Math.min(cell.rowSpan || 1, rows.length - r));
        for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) { occ[r + i] = occ[r + i] || []; occ[r + i][c + j] = true; }
        cells.push({ el: cell, tr, r, c, cs, rs, head });
        c += cs;
      }
    });
    const colCnt = Math.max(1, ...occ.map((a) => (a ? a.length : 0)));
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < colCnt; c++) if (!(occ[r] && occ[r][c])) { cells.push({ el: null, tr: rows[r], r, c, cs: 1, rs: 1, head: !!(rows[r].parentNode && rows[r].parentNode.tagName === 'THEAD') }); }
    /* thead 가 없고 첫 줄이 모두 th 면 그 줄을 머리로 */
    if (!cells.some((g) => g.head) && rows[0] && [...rows[0].cells].every((x) => x.tagName === 'TH') && rows.length > 1) cells.forEach((g) => { if (g.r === 0) g.head = true; });
    return { rows, cells, colCnt };
  }
  /** 칸 너비 — 화면에 그려진 너비 비율(가장 정확) → 안 보이면 style width % → 나머지는 글 길이로 */
  function colWidths(g, W) {
    const n = g.colCnt, w = new Array(n).fill(0);
    let measured = true;
    for (let c = 0; c < n; c++) {
      const cell = g.cells.find((x) => x.c === c && x.cs === 1 && x.el);
      const px = cell ? cell.el.getBoundingClientRect().width : 0;
      if (px > 0) w[c] = px; else { measured = false; break; }
    }
    if (!measured) {
      const hint = new Array(n).fill(0), len = new Array(n).fill(0);
      for (const x of g.cells) if (x.el && x.cs === 1) {
        const m = (x.el.getAttribute('style') || '').match(/width:\s*([\d.]+)%/);
        if (m) hint[x.c] = Math.max(hint[x.c], +m[1]);
        len[x.c] = Math.max(len[x.c], Math.min(40, (x.el.textContent || '').trim().length));
      }
      const rest = Math.max(0, 100 - hint.reduce((a, b) => a + b, 0));
      const free = hint.map((h, c) => (h ? 0 : Math.max(4, len[c]))), fs = free.reduce((a, b) => a + b, 0) || 1;
      for (let c = 0; c < n; c++) w[c] = hint[c] || (rest > 0 ? rest * free[c] / fs : 100 / n);
    }
    /* 줄을 바꾸지 않는 칸(화면에서 nowrap — 줄 머리 th · 숫자 rr-n · style nowrap)은 한 줄에 들어갈 최소 폭을 보장합니다.
       한글 표 칸 여백(좌우 약 3.5mm)이 화면보다 넓어 "4,472.54" 가 "4,472. / 54" 로 갈라지던 것 (2026-12-01 확인) */
    const minW = new Array(n).fill(1500);
    for (const x of g.cells) {
      if (!x.el || x.cs !== 1 || x.head) continue;
      const nowrap = (x.el.tagName === 'TH' && !x.el.classList.contains('rr-wrap')) || x.el.classList.contains('rr-n') || /white-space:\s*nowrap/.test(x.el.getAttribute('style') || '');
      if (!nowrap) continue;
      const longest = Math.max(0, ...lines(x.el).map((segs) => textUnits(segs.map((q) => q.t).join(''))));
      minW[x.c] = Math.max(minW[x.c], Math.min(W * 0.3, Math.ceil(longest * 950) + 1200));
    }
    /* 최소 폭 합이 표 폭의 65% 를 넘으면 비율대로 줄임 — 줄 바꿈 되는 긴 글 칸(진단 결과 등)이 사라지지 않게 */
    const minSum = minW.reduce((a, b) => a + b, 0);
    if (minSum > W * 0.65) for (let c = 0; c < n; c++) minW[c] = minW[c] * W * 0.65 / minSum;
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    let out = w.map((x) => x / sum * W);
    for (let it = 0; it < 6; it++) {
      const deficit = out.reduce((s, x, c) => s + Math.max(0, minW[c] - x), 0);
      if (deficit <= 1) break;
      const flex = out.map((x, c) => Math.max(0, x - minW[c])), fsum = flex.reduce((a, b) => a + b, 0);
      if (fsum <= 0) break;
      const k = Math.min(1, deficit / fsum);
      out = out.map((x, c) => (x < minW[c] ? minW[c] : x - flex[c] * k));
    }
    const s2 = out.reduce((a, b) => a + b, 0);
    out = out.map((x) => Math.round(x / s2 * W));
    out[out.indexOf(Math.max(...out))] += W - out.reduce((a, b) => a + b, 0);
    return out;
  }
  function tableXml(ctx, tableEl) {
    const M = ctx.M, T = M.table, W = tableW(M);
    const g = gridOf(tableEl);
    if (!g.rows.length) return '';
    const cw = colWidths(g, W);
    const bodyRows = [...new Set(g.cells.filter((x) => !x.head).map((x) => x.r))].sort((a, b) => a - b);
    /* 칸 높이는 조금 낮게 어림합니다 — 한글은 글이 넘치면 행을 늘리지만, 높게 적은 행은 줄이지 않아 빈칸이 남습니다(12/01 시험) */
    const LINE = 1100;
    /* 칸마다 문단과 높이 */
    for (const x of g.cells) {
      x.w = cw.slice(x.c, x.c + x.cs).reduce((a, b) => a + b, 0);
      const isTh = x.el && x.el.tagName === 'TH';
      const trc = x.tr.classList;
      const focus = trc.contains('rr-focus') || (trc.contains('rr-weak') && x.el && x.el === x.tr.cells[x.tr.cells.length - 1]);
      let st, stBullet = null;
      if (x.head) st = { pp: T.head.pp, st: T.head.st, cp: T.head.cp, cpBold: T.head.cp, cpSub: T.head.cpSub };
      else if (isTh) st = { pp: T.body.rowHead.pp, st: T.body.rowHead.st, cp: T.body.cpBold, cpBold: T.body.cpBold, cpSub: T.body.cpSub };
      else if (x.el && x.el.classList.contains('rr-n')) st = { pp: T.body.num.pp, st: T.body.num.st, cp: focus ? T.body.cpBold : T.body.num.cp, cpBold: T.body.cpBold, cpSub: T.body.cpSub };
      else { const tx = T.body.textLeft || T.body.text; st = { pp: tx.pp, st: tx.st, cp: focus ? T.body.cpBold : tx.cp, cpBold: T.body.cpBold, cpSub: T.body.cpSub }; stBullet = Object.assign({}, st, { pp: T.body.bullet.pp, st: T.body.bullet.st }); }
      const L = x.el ? lines(x.el) : [];
      const m = x.head ? T.head.margin : T.body.margin;
      const inner = x.w - m.l - m.r;
      x.paras = L.length ? L.map((segs) => para(stBullet && /^•/.test(segs[0].t) ? stBullet : st, [segs])).join('') : para(st, []);
      x.need = m.t + m.b + Math.max(1, L.reduce((s, segs) => s + estLines(segs.map((q) => q.t).join(''), inner, 1000), 0)) * LINE;
      /* 쪽 나눔을 정할 때 쓰는 실제에 가까운 높이 — 표 글 10pt·줄 간격 130%(1,300) · 한글 글자 폭 약 920(장평 90%) · 10% 여유 (x.need 는 빈칸이 안 남게 일부러 낮게 둔 값) */
      x.real = Math.round((m.t + m.b + Math.max(1, L.reduce((s, segs) => s + Math.max(1, Math.ceil(textUnits(segs.map((q) => q.t).join('')) / Math.max(4, inner / 920))), 0)) * 1300) * 1.1);
      x.m = m;
      x.bf = x.head ? T.head.bf : T.body.bf[bodyRows.indexOf(x.r) % T.body.bf.length];
    }
    /* 행 높이 — 한 행짜리 칸의 최대, 여러 행 병합 칸이 모자라면 마지막 행에 더함 */
    const rh = g.rows.map((_, r) => Math.max(1400, ...g.cells.filter((x) => x.r === r && x.rs === 1).map((x) => x.need)));
    for (const x of g.cells.filter((y) => y.rs > 1)) { const have = rh.slice(x.r, x.r + x.rs).reduce((a, b) => a + b, 0); if (x.need > have) rh[x.r + x.rs - 1] += x.need - have; }
    const cap = tableEl.caption && !skipEl(tableEl.caption) ? captionText(tableEl.caption) : '';
    /* ── 쪽 나눔 (2026-12-01) ──
       한글에 표를 나누게 맡기면 ① 쪽 끝에 머리줄만 남거나(고흥 <표 2-1>·정읍 <표 5-2>) ② 칸 안 글이 잘려 다음 쪽에 한 줄 조각이 남았음(고흥 참고 1 <표 2>).
       → 표가 한 쪽에 들어가면 통째로, 길면 우리가 한 쪽 분량씩 잘라 조각마다 머리줄을 붙인 표 여러 개로 만듦(뒤 조각 캡션 "(계속)").
       조각은 모두 "글자처럼 취급 + 나누지 않음" — 들어갈 자리가 없으면 문단째 다음 쪽으로 가서 순서가 그대로임
       (떠 있는 표로 두면 표만 넘어가고 뒤 ※ 주석·□ 제목이 앞 쪽에 먼저 남았음, 정읍 붙임).
       높이 어림 = 행마다 큰 쪽: 실제에 가까운 글 높이(x.real — 줄 간격 130%·10% 여유) · 화면에 그려진 행 높이를 한글 표 폭에 맞춰 늘인 값 × 1.2.
       (rh 는 빈칸이 안 남게 일부러 낮게 둔 값이라 쪽 나눔에 쓰면 관악 <표 5-1> 이 쪽 밖으로 넘쳤음 — 12/01)
       자르는 자리는 병합 칸(rowspan — 분야 머리 칸 등)이 걸치지 않는 행 경계만 */
    const rect = tableEl.getBoundingClientRect();
    const scale = rect.width > 0 ? W / rect.width * 1.2 : 0;
    const rr = g.rows.map((_, r) => Math.max(1400, ...g.cells.filter((x) => x.r === r && x.rs === 1).map((x) => x.real)));
    for (const x of g.cells.filter((y) => y.rs > 1)) { const have = rr.slice(x.r, x.r + x.rs).reduce((a, b) => a + b, 0); if (x.real > have) rr[x.r + x.rs - 1] += x.real - have; }
    const rowH = g.rows.map((tr, r) => Math.max(rr[r], scale ? Math.round(tr.getBoundingClientRect().height * scale) : 0));
    const LIMIT = ctx.textH || 72850;
    const headRows = [...new Set(g.cells.filter((x) => x.head).map((x) => x.r))].sort((a, b) => a - b);
    const bRows = g.rows.map((_, r) => r).filter((r) => !headRows.includes(r));
    const sumH = (list) => list.reduce((a, r) => a + rowH[r], 0);
    const mk = (rowList, capText, big) => {
      const at = new Map(rowList.map((r, i) => [r, i]));
      let xml = '';
      rowList.forEach((r) => {
        xml += '<hp:tr>' + g.cells.filter((x) => x.r === r).sort((a, b) => a.c - b.c).map((x) => tc({ head: x.head, bf: x.bf, va: 'CENTER', paras: x.paras, c: x.c, r: at.get(x.r), cs: x.cs, rs: x.rs, w: x.w, h: rh.slice(x.r, x.r + x.rs).reduce((a, b) => a + b, 0), m: x.m })).join('') + '</hp:tr>';
      });
      return hostPara(M, tblOpen(ctx, { rows: rowList.length, cols: g.colCnt, bf: T.bf, W, H: rowList.reduce((a, r) => a + rh[r], 0), out: T.outMargin, inm: T.inMargin, repeat: headRows.length > 0, caption: captionXml(M, capText, W), flow: !!big, pageBreak: big ? 'CELL' : 'NONE' }) + xml + '</hp:tbl>');
    };
    ctx.report.tables++;
    if (sumH(g.rows.map((_, r) => r)) < LIMIT * 0.9) return mk(g.rows.map((_, r) => r), cap);
    /* 길이 표 — 병합 칸이 걸치지 않는 행에서만 끊어 묶음(group)을 만들고, 한 쪽(본문 높이 85%)에 들어가게 묶음을 채움 */
    const canStart = (r) => !g.cells.some((x) => x.r < r && x.r + x.rs > r);
    const groups = []; let cur = [];
    for (const r of bRows) { if (cur.length && canStart(r)) { groups.push(cur); cur = []; } cur.push(r); }
    if (cur.length) groups.push(cur);
    const headH = sumH(headRows), capH = cap ? 1800 : 0;
    const chunks = []; let ch = [], chH = headH + capH;
    for (const gr of groups) {
      const h = sumH(gr);
      if (ch.length && chH + h > LIMIT * 0.85) { chunks.push(ch); ch = []; chH = headH + capH; }
      ch = ch.concat(gr); chH += h;
    }
    if (ch.length) chunks.push(ch);
    ctx.report.tableSplit = (ctx.report.tableSplit || 0) + 1;
    /* 한 묶음이 한 쪽보다 큰 조각(행 하나가 아주 긴 관악 <표 5-1> 등)은 예전처럼 떠 있는 표 + 칸 단위 나눔 — 안 나누면 쪽 밖으로 넘침 */
    return chunks.map((c, i) => mk(headRows.concat(c), i === 0 ? cap : (cap ? cap + ' (계속)' : ''), headH + capH + sumH(c) > LIMIT * 0.95)).join('');
  }

  /* ── 칸 하나짜리 상자들 (작성 예정 · 방법론 상자) ──────────────── */
  function oneCell(ctx, o) {
    const M = ctx.M, W = tableW(M), m = o.margin;
    const H = m.t + m.b + Math.max(1, o.lineCount) * 1700;
    return hostPara(M, tblOpen(ctx, { rows: 1, cols: 1, bf: o.bf, W, H, out: M.table.outMargin, inm: o.inm || M.table.inMargin, caption: o.caption || '' })
      + `<hp:tr>${tc({ head: false, bf: o.cellBf, va: o.va || 'CENTER', paras: o.paras, c: 0, r: 0, cs: 1, rs: 1, w: W, h: H, m })}</hp:tr></hp:tbl>`);
  }
  function waitXml(ctx, text) {
    const M = ctx.M, st = { pp: M.table.body.text.pp, st: M.table.body.text.st, cp: M.wait.cp, cpBold: M.wait.cp, cpSub: M.wait.cp };
    ctx.report.waits++;
    return oneCell(ctx, { bf: M.table.bf, cellBf: M.wait.bf, margin: M.table.body.margin, lineCount: 1, paras: para(st, textLines('[작성 예정] ' + text)) });
  }
  function boxXml(ctx, el) {
    const M = ctx.M, B = M.box;
    if (!B) return [...el.querySelectorAll('p')].map((p) => para(M.body, lines(p))).join('');
    const capEl = el.querySelector('.rr-box-cap');
    const items = [...el.children].filter((c) => c !== capEl && !skipEl(c));
    const W = tableW(M);
    /* "① (사고 집중구역 파악) …" — 괄호 안 이름은 굵게 (AURI 상자 표기) */
    const paras = items.map((p) => {
      const t = plain(lines(p)); const m = t.match(/^([①-⑳]\s*)(\([^)]*\))(.*)$/);
      return m ? pOpen(B.item) + run(B.item.cp, m[1]) + run(B.item.cpBold || B.item.cp, m[2]) + run(B.item.cp, m[3]) + '</hp:p>' : para(B.item, textLines(t));
    }).join('');
    const lineCount = items.reduce((s, p) => s + estLines(p.textContent, W - 1500, 1100), 0);
    return oneCell(ctx, { bf: B.bf, cellBf: B.cellBf, margin: B.cellMargin, inm: B.inMargin, lineCount, paras, caption: capEl ? captionXml(M, plain(lines(capEl)), W, B.caption || M.caption) : '' });
  }

  /* ── 그림 ──────────────────────────────────────────────────────── */
  /** 그림 → JPEG(긴 변 1600px 이하). data: 주소·같은 사이트 그림만 (다른 사이트 그림은 캔버스가 막아 null) */
  async function toJpeg(src) {
    if (!src) return null;
    const im = new Image();
    await new Promise((res) => { im.onload = res; im.onerror = res; im.src = src; });
    if (!im.naturalWidth) return null;
    const k = Math.min(1, IMG_MAX / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h);
    const blob = await new Promise((res) => { try { cv.toBlob(res, 'image/jpeg', JPEG_Q); } catch (e) { res(null); } });
    return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), w, h } : null;
  }
  /** 그림 요소의 상태 — 다 그려졌으면 null, 아니면 이유 */
  function imgProblem(fig, img, ctx) {
    if (img && ctx.imgs.get(img)) return null;
    const wt = fig.querySelector('.wait');
    if (wt && /그리는 중/.test(wt.textContent)) return '지도를 그리는 중이었습니다 — 화면에 지도가 다 뜬 뒤 다시 내려받으면 실립니다';
    if (wt && wt.textContent.trim()) return wt.textContent.trim();
    return '그림을 넣지 못했습니다';
  }
  function picPara(ctx, im, caption, maxW) {
    const M = ctx.M, F = M.figure;
    const { W, H } = U().fitSize(maxW, im);
    return { xml: `${pOpen(F.pic)}<hp:run charPrIDRef="${F.pic.cp}">${U().sizePic(U().PIC_TPL, im.id, W, H, im, caption)}<hp:t/></hp:run></hp:p>`, H };
  }
  function figureXml(ctx, im, caption) {
    const M = ctx.M, F = M.figure, W = tableW(M), m = F.cellMargin;
    const p = picPara(ctx, im, caption, W - m.l - m.r);
    const H = p.H + m.t + m.b;
    ctx.report.figures++;
    return hostPara(M, tblOpen(ctx, { rows: 1, cols: 1, bf: F.bf, W, H, out: F.outMargin || M.table.outMargin, inm: F.inMargin, caption: captionXml(M, caption, W, F.caption, F.captionSide) })
      + `<hp:tr>${tc({ head: false, bf: F.cellBf, va: 'CENTER', paras: p.xml, c: 0, r: 0, cs: 1, rs: 1, w: W, h: H, m })}</hp:tr></hp:tbl>`);
  }
  function figure(ctx, fig) {
    const img = fig.querySelector('img');
    const caption = captionText(fig.querySelector('figcaption'));
    const why = imgProblem(fig, img, ctx);
    if (why) { ctx.report.missing.push(caption || '그림'); ctx.emit(waitXml(ctx, `${caption || '그림'} — ${why}`)); }
    else ctx.emit(figureXml(ctx, ctx.imgs.get(img), caption));
    ctx.last = 'figure';
    for (const c of fig.children) {
      if (skipEl(c)) continue;
      if (c.classList.contains('map-legend')) legend(ctx, c);
      else if (c.tagName === 'P') note(ctx, lines(c));
    }
  }
  /** 지도 여러 장 나란히(rr-map-grid) — 테두리 없는 한 줄 표, 칸마다 그림 + 아래 이름 */
  function gridXml(ctx, el) {
    const M = ctx.M, F = M.figure, W = tableW(M);
    const figs = [...el.querySelectorAll('figure')].filter((f) => !skipEl(f));
    if (!figs.length) return;
    const n = Math.min(figs.length, 2), cw = Math.floor(W / n), m = F.cellMargin;
    const rows = [];
    for (let i = 0; i < figs.length; i += n) rows.push(figs.slice(i, i + n));
    let H = 0;
    const rowsXml = rows.map((row, r) => {
      const cells = row.map((f) => {
        const img = f.querySelector('img'), cap = captionText(f.querySelector('figcaption'));
        const why = imgProblem(f, img, ctx);
        const capP = para(M.caption, textLines(cap));
        if (why) { ctx.report.missing.push(cap || '그림'); return { xml: para({ pp: F.pic.pp, st: F.pic.st, cp: M.wait.cp }, textLines('[작성 예정] ' + (cap || '그림') + ' — ' + why)) + capP, h: 4000 }; }
        ctx.report.figures++;
        const p = picPara(ctx, ctx.imgs.get(img), cap, cw - m.l - m.r);
        return { xml: p.xml + capP, h: p.H + 1800 };
      });
      while (cells.length < n) cells.push({ xml: para(F.pic, []), h: 1000 });
      const h = Math.max(...cells.map((c) => c.h)) + m.t + m.b; H += h;
      return '<hp:tr>' + cells.map((c, i) => tc({ head: false, bf: F.cellBf, va: 'CENTER', paras: c.xml, c: i, r, cs: 1, rs: 1, w: i === n - 1 ? W - cw * (n - 1) : cw, h, m })).join('') + '</hp:tr>';
    }).join('');
    ctx.emit(hostPara(M, tblOpen(ctx, { rows: rows.length, cols: n, bf: M.table.bf, W, H, out: M.table.outMargin, inm: F.inMargin }) + rowsXml + '</hp:tbl>'));
    ctx.last = 'figure';
  }
  /** 그림 범례 — 화면의 색 점(<i style="background:#…">)을 같은 색 글자 "●"(선 모양 범례는 "━")로.
      색마다 표 주석 글자 모양을 복제해 글자색만 바꾼 것을 하나씩 더함(ctx.colorCp — build 끝에 header.xml 에 넣음, 2026-12-01) */
  function legend(ctx, el) {
    const segs = [];
    for (const c of el.children) {
      const label = (c.textContent || '').trim(); if (!label) continue;
      const i = c.querySelector('i'), st = i ? (i.getAttribute('style') || '') : '';
      const col = (st.match(/background:\s*(#[0-9A-Fa-f]{6})/) || [])[1];
      if (segs.length) segs.push({ t: '    ', b: false, s: false });
      if (col && ctx.colorCp) segs.push({ t: /height:\s*3px/.test(st) ? '━ ' : '● ', b: false, s: false, cp: ctx.colorCp(col, ctx.M.tableNote.cp) });
      segs.push({ t: label, b: false, s: false });
    }
    if (segs.length) ctx.emit(para(ctx.M.tableNote, [segs]));
    else { const t = (el.textContent || '').trim(); if (t) ctx.emit(para(ctx.M.tableNote, textLines('범례: ' + t))); }
  }

  /* ── 문단 종류 ─────────────────────────────────────────────────── */
  function note(ctx, L) {
    if (!L.length) return;
    const M = ctx.M;
    /* 표·그림 바로 아래 주석은 작은 ※ 표 주석 모양, 그 밖은 본문 * 주석 모양(들여쓰기 앞붙이 포함) */
    if (ctx.last === 'table' || ctx.last === 'figure' || ctx.last === 'tnote') { ctx.emit(para(M.tableNote, L)); ctx.last = 'tnote'; }
    else { ctx.emit(para(M.note, L, { prefix: M.note.prefix })); ctx.last = 'para'; }
  }
  function paragraph(ctx, p) {
    const M = ctx.M, c = p.classList, L = lines(p);
    if (!L.length) return;
    if (c.contains('bullet')) {
      const sub = c.contains('rr-sub'), st = sub ? M.sub : M.bullet;
      const has = new RegExp('^\\s*' + (sub ? '-' : '○')).test(L[0][0].t);
      ctx.emit(para(st, L, { prefix: sub ? '' : (M.bullet.prefix || ''), marker: has ? '' : st.marker }));
      ctx.last = 'para';
    } else if (c.contains('note-under')) note(ctx, L);
    else if (c.contains('rr-fig-cap')) { ctx.emit(para(M.caption, L)); ctx.last = 'para'; }
    else { ctx.emit(para(M.body, L)); ctx.last = 'para'; }
  }
  function heading(ctx, el) {
    const M = ctx.M, L = lines(el), t = plain(L);
    if (!t) return;
    let st;
    if (el.tagName === 'H1') st = M.partTitle;
    else if (el.tagName === 'H2') st = /^요약/.test(t) ? M.partTitle : M.chapter;
    else st = /^\d+\.\d+/.test(t) ? M.section : /^\d+\.\s/.test(t) ? M.chapter : M.subhead;
    const L2 = st === M.subhead && !/^\s*□/.test(t) ? [[{ t: '□ ', b: false, s: false }].concat(L[0])].concat(L.slice(1)) : L;   // 예시안 "□ [구역 ❶ …]"
    ctx.emit(para({ pp: st.pp, st: st.st, cp: st.cp, cpBold: st.cp, cpSub: st.cpSuffix || st.cp }, L2));
    ctx.last = 'heading';
  }
  /** 표지 — AURI 제목 상자({{제목}} · {{지자체}})를 그대로 쓰고, 위아래에 연구용역 이름·날짜·기관 */
  function cover(ctx, sec) {
    const M = ctx.M, C = M.cover || {};
    const blank = C.blank || M.body;
    const q = (s) => sec.querySelector(s);
    const kicker = q('.kicker') ? plain(lines(q('.kicker'))) : '';
    const title = q('h1') ? plain(lines(q('h1'))) : '지역 안전진단 결과 보고서(안)';
    const region = q('.region') ? plain(lines(q('.region'))).replace(/^[—–\-\s]+|[—–\-\s]+$/g, '') : '';
    const meta = q('.meta') ? lines(q('.meta')).map((segs) => segs.map((g) => g.t).join('')) : [];
    const empty = (withHide) => `${pOpen(blank)}<hp:run charPrIDRef="${blank.cp}">${withHide && C.pageHiding ? C.pageHiding : ''}<hp:t/></hp:run></hp:p>`;
    ctx.emit(empty(true)); ctx.emit(empty()); ctx.emit(empty());
    if (kicker && C.kicker) ctx.emit(para(C.kicker, textLines(kicker)));
    if (ctx.coverTpl) ctx.emit(ctx.coverTpl.replace('{{제목}}', esc(title)).replace('{{지자체}}', esc(region ? `<${region}>` : '')));
    else { ctx.emit(para(M.partTitle, textLines(title))); if (region) ctx.emit(para(M.chapter, textLines(region))); }
    ctx.emit(empty()); ctx.emit(empty());
    meta.forEach((t, i) => ctx.emit(para(i === 0 && C.date ? C.date : (C.kicker || M.body), textLines(t))));
    ctx.afterCover = true;
    ctx.last = 'heading';
  }

  /* ── 위에서부터 걷기 ───────────────────────────────────────────── */
  const BLOCKY = 'p,div,table,figure,h1,h2,h3,h4,section,ul,ol';
  function walk(ctx, el) {
    for (const n of el.children) {
      if (skipEl(n)) continue;
      const tag = n.tagName, c = n.classList;
      if (tag === 'SECTION' && c.contains('cover')) { cover(ctx, n); continue; }
      if (tag === 'SECTION' && c.contains('chapter')) { if (ctx.out.length) ctx.pb = true; walk(ctx, n); continue; }
      if (/^H[1-4]$/.test(tag)) { heading(ctx, n); continue; }
      if (tag === 'P') { paragraph(ctx, n); continue; }
      if (tag === 'TABLE') { ctx.emit(tableXml(ctx, n)); ctx.last = 'table'; continue; }
      if (tag === 'FIGURE') { figure(ctx, n); continue; }
      if (tag === 'DIV') {
        if (c.contains('rr-wait')) { ctx.emit(waitXml(ctx, plain(lines(n)))); ctx.last = 'para'; continue; }
        if (c.contains('rr-box')) { ctx.emit(boxXml(ctx, n)); ctx.last = 'para'; continue; }
        if (c.contains('rr-map-grid')) { gridXml(ctx, n); continue; }
        if (c.contains('map-legend')) { legend(ctx, n); continue; }
        if (c.contains('ba-disclaimer')) { const L = lines(n); if (L.length && !/^[※*]/.test(L[0][0].t)) L[0].unshift({ t: '※ ', b: false, s: false }); note(ctx, L); continue; }
        if (c.contains('wait') || c.contains('rule')) continue;
      }
      if (n.querySelector(BLOCKY)) walk(ctx, n);
      else { const L = lines(n); if (L.length) { ctx.emit(para(ctx.M.body, L)); ctx.last = 'para'; } }
    }
  }

  /* ── 본체 ──────────────────────────────────────────────────────── */
  async function build(rootEl, templateBytes, map, opts) {
    opts = opts || {};
    const H = root.AuriHwpx;
    if (!H || !H.util) throw new Error('assets/hwpx-export.js 를 먼저 불러와야 합니다');
    const files = await H.readZip(templateBytes);
    const get = (n) => files.find((f) => f.name === n);
    const secF = get('Contents/section0.xml');
    if (!secF || !map || !map.table) throw new Error('결과보고서 한글 틀이 올바르지 않습니다');
    const sx = td.decode(secF.data);
    const head = sx.slice(0, sx.indexOf('>', sx.indexOf('<hs:sec')) + 1);
    const tps = U().topParas(sx);
    const first = U().stripLineseg(tps[0].xml);                       // 용지·여백(secPr) + 쪽 번호 — 문서 맨 앞에 한 번만
    const coverP = tps.find((p) => /<hp:container /.test(p.xml) && /\{\{제목\}\}/.test(p.xml));
    /* 본문 높이(HWPUNIT) = 용지 높이 − 위·아래 여백 − 머리말·꼬리말 — 표를 나눌지 정할 때 씀 */
    const pg = first.match(/<hp:pagePr [^>]*height="(\d+)"/), mgn = first.match(/<hp:margin [^>]*>/);
    const mv = (k) => { const m = mgn && mgn[0].match(new RegExp(k + '="(\\d+)"')); return m ? +m[1] : 0; };
    const textH = pg ? +pg[1] - mv('top') - mv('bottom') - mv('header') - mv('footer') : 72850;
    /* 범례 색 점 — 글자 모양을 색마다 복제(같은 색은 한 번만) */
    const hdrF = get('Contents/header.xml');
    let hx = hdrF ? td.decode(hdrF.data) : '';
    let nextCp = Math.max(0, ...[...hx.matchAll(/<hh:charPr id="(\d+)"/g)].map((m) => +m[1])) + 1;
    const colorMap = new Map(), addedCp = [];
    const colorCp = (hex, base) => {
      const key = hex.toUpperCase() + '|' + base;
      if (colorMap.has(key)) return colorMap.get(key);
      const m = hx.match(new RegExp('<hh:charPr id="' + base + '"[\\s\\S]*?</hh:charPr>'));
      if (!m) return base;
      const id = nextCp++;
      addedCp.push(m[0].replace(/^<hh:charPr id="\d+"/, '<hh:charPr id="' + id + '"').replace(/textColor="#[0-9A-Fa-f]{6}"/, 'textColor="' + hex.toUpperCase() + '"'));
      colorMap.set(key, id);
      return id;
    };

    /* ① 그림을 먼저 JPEG 로 (비동기) — 다 그려진 것만 */
    const imgs = new Map(); let k = 0;
    const imgEls = [...rootEl.querySelectorAll('figure img')].filter((im) => !im.hidden && (im.currentSrc || im.getAttribute('src')));
    for (const im of imgEls) {
      if (im.closest('[hidden],.screen-only')) continue;
      const j = await toJpeg(im.currentSrc || im.src);
      if (j) { j.id = 'rimg' + (++k); imgs.set(im, j); }
    }
    /* ② 화면을 위에서부터 */
    const ctx = { M: map, imgs, out: [], pb: false, afterCover: false, last: null, z: 0, textH, colorCp: hdrF ? colorCp : null, coverTpl: coverP ? U().stripLineseg(coverP.xml) : null,
      report: { tables: 0, figures: 0, waits: 0, missing: [] } };
    ctx.emit = (xml) => {
      if (!xml) return;
      if (ctx.pb) { xml = xml.replace(/^(<hp:p [^>]*?)pageBreak="0"/, '$1pageBreak="1"'); ctx.pb = false; }
      /* 표지 다음 첫 문단에서 쪽 번호를 1 로 다시 (AURI 예시안처럼 표지는 세지 않음) */
      if (ctx.afterCover) { xml = xml.replace(/<hp:run charPrIDRef="(\d+)">/, '<hp:run charPrIDRef="$1"><hp:ctrl><hp:newNum num="1" numType="PAGE"/></hp:ctrl>'); ctx.afterCover = false; }
      ctx.out.push(xml);
    };
    walk(ctx, rootEl);
    secF.data = te.encode(head + first + ctx.out.join('') + '</hs:sec>');
    if (addedCp.length) {
      hx = hx.replace('</hh:charProperties>', addedCp.join('') + '</hh:charProperties>').replace(/<hh:charProperties itemCnt="(\d+)"/, (m0, c) => '<hh:charProperties itemCnt="' + (+c + addedCp.length) + '"');
      hdrF.data = te.encode(hx);
    }

    /* ③ 그림 파일 · 목록 · 제목 · 미리보기 글 */
    const items = [];
    for (const j of imgs.values()) { files.push({ name: `BinData/${j.id}.jpg`, data: j.bytes }); items.push(`<opf:item id="${j.id}" href="BinData/${j.id}.jpg" media-type="image/jpeg" isEmbeded="1"/>`); }
    const hpf = get('Contents/content.hpf');
    hpf.data = te.encode(td.decode(hpf.data).replace('</opf:manifest>', items.join('') + '</opf:manifest>')
      .replace(/<opf:title>[\s\S]*?<\/opf:title>/, `<opf:title>${esc(opts.title || '지역 안전진단 결과 보고서(안)')}</opf:title>`));
    const prv = get('Preview/PrvText.txt');
    if (prv) prv.data = te.encode((rootEl.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 1000));
    return { bytes: await H.writeZip(files), report: ctx.report };
  }

  root.AuriResultHwpx = { build };
})(typeof window !== 'undefined' ? window : globalThis);
