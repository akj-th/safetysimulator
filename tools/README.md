# tools — 자료 만들기·점검 도구

원본(`data/raw/`, 커밋 안 됨)을 읽어 앱이 쓰는 가공 결과(`data/`·`assets/*.json`, 커밋 대상)를 만듭니다.
**결과 파일은 손으로 고치지 않습니다** — 원본이나 도구를 고치고 다시 돌립니다. 처음 한 번 `npm install`(proj4).
명령은 이 폴더에서 `npm run <이름>` 또는 `node <파일>`. 순서·언제 돌리는지는 [CLAUDE.md](../CLAUDE.md) 8절.

## 자료 만들기

| 파일 | npm | 무엇을 → 어디로 |
|---|---|---|
| `build-stats.mjs` | `build` | 119 출동 CSV → `data/incidents/`(50m 격자) · `data/stats/regions/`(조사지 내/전체 · 행정동별 통계). 끝에 `apply-focus-index` 를 부름 |
| `build-safety-index.mjs` | `focus` | 강원대 등급 엑셀(수정본) + AURI 5개년 표 → `data/stats/safety-index.json`(등급·가중치·중점분야·`tieBreak`) |
| `apply-focus-index.mjs` | `focus` | 중점분야(지수 기준 또는 `config/focus-override.json`)를 `data/stats/` 에 적용 |
| `build-dong-hea.mjs` | `dong-hea` | 출동 + 행정동 경계 + 인구 + TIF + 회귀분석 → `data/dong/`(동별 H·E·A). 지자체 하나만: `node build-dong-hea.mjs <지역>` |
| `build-region-bounds.mjs` | `region-bounds` | 행정동 경계(vuski) + 동별 HEA 의 시군구 코드 → `data/stats/region-bounds.json`(지자체 바깥 경계 — 지점이 어느 지자체인지 판정). dong-hea 뒤 |
| `build-field-survey.mjs` | — | 현장조사단 평가 → `data/stats/field-survey.json` (AURI 복합위험지구 동이 상위에 오게, 41곳 일치 확인) |
| `build-hotspots.mjs` | `hotspots` | 중점분야 커널밀도 TIF → `data/stats/hotspots.json`(거점 A~J). ⚠ 다시 뽑으면 글자가 바뀌어 DB 거점 보정을 정리해야 함 |
| `build-heatmap.mjs` | `heatmap` | 커널밀도 TIF → `data/heatmap/` PNG (`-- --focus` 면 중점분야만) |
| `classify-regions.mjs` | `classify` | 인구·면적 → `data/stats/region-types.json`(도심/도농복합/농촌 — 2차 기준 10/30, AI 대조 칸은 남김) |
| `classify-regions-ai.mjs` | — | 같은 지표로 AI 가 따로 분류 → region-types.json 의 `ai` 칸(유료 1회, `node --env-file=server/.env tools/classify-regions-ai.mjs`) |
| `build-palette.mjs` | `palette` | AURI 사업 팔레트 엑셀 10/06(바탕) + 9/02(10/06 에 없는 이름) → `assets/palette.json`(356종). 화면에서 10/21 표준이 기준으로 얹힘(510종) |
| `build-palette-std.mjs` | — | 표준 맞춤형 사업팔레트 docx 7개(10/21) → `assets/palette-std.json`(210종) |
| `build-physical.mjs` | `physical` | 강원대 물적환경 회귀분석 → `assets/physical.json`(7곳) |
| `hwpx-to-text.mjs` | — | AURI 사전분석 보고서 hwpx → `_text/<이름>.txt` |
| `build-auri-reports.mjs` | `auri-reports` | 보고서 글·표·그림 → `data/stats/auri-reports/<지역>.json` |
| `shrink-images.mjs` | — | 보고서 원본 그림(`output/auri-img-raw/`) → 1400px JPEG |
| `build-hwpx-templates.mjs` | — | 한글 내려받기 틀 → `data/hwpx/`(그림만 축소한 AURI 원본) |
| `build-result-hwpx-template.mjs` | — | AURI 결과보고서 예시안 hwpx(기본 정읍, `docs/02_수신자료/`) → `data/hwpx/result-template.hwpx`(**서식만** — 글·그림 지움, 22KB) + `result-template.json`(장·절·○·-·*·※·표 머리/몸 칸·그림·상자 서식 번호). 결과보고서 탭 "한글(hwpx)" 버튼(`assets/result-hwpx.js`)이 씀. 다른 예시안: `node build-result-hwpx-template.mjs 관악구` |
| `export-space-risk.mjs` | `space-risk-export` | 연계표(`assets/space-risk.json`) → 엑셀 1개 + CSV 2개(AURI 검토용) |
| `batch-generate.mjs` | `batch-generate` | 작업표 CSV → 켜 둔 로컬 서버로 개선 이미지 일괄 생성(`--go` 없으면 시험 실행) |
| `build-zone-stats.mjs` | `zones` | AURI 복합위험지구·세부 구역 SHP(`config/zones.json`) → `data/stats/zones/<지역>.json`(지구·구역별 119 특성 + 자살 사망, 주소·건물명 없음) + `output/zones/` 지번·반복 건물 목록(전달용). 11/24 AURI 최종 지구 41곳을 `district` 로 · 11/25 `pptZones`(PPT 도형 geojson)를 적은 곳은 구역(`zones`)·후보지(`candidates`)도. 시험: `node build-zone-stats.mjs <지역> --zones=<shp> [--district=<shp>] --out=<폴더>` |
| `build-safety-detail.mjs` | `safety-detail` | 지역안전지수 핵심지표 엑셀(11/18) + 119 통계 → `data/stats/safety-detail.json`(지표 배수 · 발생률 · 장소·60세 이상 평균 · 자살 사망지점 사망률 `suicideDeath`). 같은 자료 시트 자동 제외 · 생활안전 쏠린 곳은 평균에서 뺌 |
| `build-palette-220.mjs` | `palette-220` | 맞춤형 사업팔레트 PDF(11/18, 189쪽) → `assets/palette-220.json`(220종 · 카드 · 참고 단가) |
| `build-palette-v4.mjs` | `palette-v4` | 사업팔레트 v4 PDF(11/24, 325쪽) → `assets/palette-v4.json`(280개 단위사업 · 공간유형 · 설치 단가 · 여건별 총사업비 ①②③ · 유지관리비 · 부록 1 대조) |
| `build-ppt-zones.mjs` | `ppt-zones` | AURI 위치도 PPT 의 자유형 도형(사업구역 ①② · 후보지 ②③) → 그림 속 지구선·읍면동선에 SHP·행정동 경계를 겹쳐 좌표로 → `data/raw/사업구역_ppt/<지역>.geojson` + 확인 그림 `output/ppt-zones/`. 설정 `config/ppt-zones.json` |
| `build-council.mjs` | `council` | 이음 「2차 사전진단서(3.2 파트)」 zip(24곳 hwpx) → `data/stats/council/<지역>.json`(지역협의체 표 · 추가 요청 분야) |
| `build-tf51.mjs` | `tf51` | AURI 결과보고서 hwpx(`config/tf51.json`) 의 <표 5-1>(기존 안전관리계획·유관 사업) → `data/stats/tf51/<지역>.json` — 결과보고서 5.1 그대로 · 5.2 초안 입력 |

## 점검

| 파일 | npm | 무엇 |
|---|---|---|
| `verify-stats.mjs` | `verify` | AURI·강원대 값 295건 대조 + ⑤ 파일 사이 일치(중점분야 · 현장평가 동 이름) + ⑥ 지점 → 지자체 판정(41곳 조사지·거점이 제 지자체로) |
| `verify-rules.mjs` | `verify-rules` | 체크리스트 ↔ 연결표 ↔ 팔레트(병합 443종) ↔ 현장 확인 범주 ↔ 공간유형 연계표 |
| `compare-kangwon.mjs` | `compare-kangwon` | 강원대 연령·성별 산출값 ↔ 우리 계산 |
| `compare-kangwon-type.mjs` | `compare-kangwon-type` | 강원대 A_type 분류 ↔ 0904 사고유형 표 (시트 정렬 오류 자동 점검) |

## 공용 (`lib/`)

| 파일 | 무엇 |
|---|---|
| `incidents.mjs` | 119 CSV 열기 — 파일 이름 · 화재 결합 · A_type · 반복 임계값 한 곳 |
| `regions.mjs` | 지자체 매칭표(119 · 조사지 SHP · 강원대 엑셀) + **원본 바로잡은 곳**(되돌리지 말 것) |
| `hjd.mjs` | 행정동 경계(vuski geojson) 묶음·시군구 고르기·좌표 → 동 |
| `suicide-deaths.mjs` | 자살 사망지점(’22~’24, AURI 11/23) 읽기 · 연도·장소 집계 · 같은 건물 반복(개소 수만 — 건물명은 output/ 전달용에만) |
| `csv.mjs` · `xlsx.mjs` · `xlsx-write.mjs` · `shapefile.mjs` · `geotiff.mjs` · `png.mjs`(쓰기 + 읽기 `decodePng`) · `hwpx.mjs` · `zonal.mjs` | 파일 읽기·쓰기(라이브러리 없이) · TIF → 동 평균 |

## 종합도 (`overview-map/`) — 자세히 [notes/09_종합도-히트맵.md](../notes/09_종합도-히트맵.md)

`pptx-extract.mjs <PPT 푼 폴더> <최종 PNG>`(도형 → PNG px) → `compose/` → `register.mjs --write`(정합, 2026-12-04 부터) → `reframe.mjs --write`(지도 창) → `regions/<지역>.json`(사업지·글·정합값) → `build-overview-map.mjs`(SVG) → `export-jpg.mjs`(웹 JPG) · `svg-to-overlay.mjs`(웹 오버레이).
pptx 판: `pptx-extract.mjs` → `run-pptx-region.mjs` → `refit-norot.mjs` → **`check-pois.mjs --write`(필수)** → `reframe.mjs`.
그 밖: `v3.mjs`(담당자 수정본 규칙) · `risk.mjs`(히트맵·대상지·거점) · `fit-*.mjs`(옛 정합) · `extract-final.mjs` · `compose/`(9개 지자체 설정 조립) · 아이콘 2종.

## 설정 · 옛 도구

- `config/focus-override.json` — 지자체별 중점분야 직접 지정(개수 제한 없음). AURI 중점관리분야 최종본이 오면 표 1-3 그대로(지자체 한 줄에 `필수·A·B·C`, `source` 에 출처). 적히지 않은 지자체는 지역안전지수 기준(자살 + 하위 2) — **지금은 비어 있음**(10/28 송부본은 수정 예정이라 뺌, 목록은 `git show 11f3c82:tools/config/focus-override.json`). 고친 뒤 `npm run focus-all` → `npm run heatmap -- --focus` → `npm run verify`.
- `legacy/` — 쓰지 않는 옛 도구. `convert-gis.js`(옛 SHP 변환기 — 지금 `data/incidents/` 를 덮어쓰므로 `--force` 없이는 안 돎) · `kakao-capture-test.html`(카카오 로드뷰 캡처 불가 확인용) · `ui.css`(그 페이지의 옛 디자인).
