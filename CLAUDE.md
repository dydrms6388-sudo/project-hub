# TomatoEggCat — repo guide for Claude Code

한국어 마이크로 도구 허브 (`tomatoeggcat.com`). **정적 사이트, 빌드 프레임워크 없음.**

## 아키텍처 (핵심)
- 순수 정적 HTML. Next.js/React/번들러 **없음**. Vercel에 루트를 그대로 서빙.
- `node gen-pages.mjs` 가 `projects.json` → 앱별 랜딩(`/<slug>/index.html`) + 허브
  `index.html` + `sitemap.xml` + `vercel.json` 을 **생성**한다. (배포마다 재실행)
- ⚠️ 생성 산출물은 **손으로 고치지 말 것** (배포 때 덮어씀): `index.html`,
  `sitemap.xml`, `vercel.json`, 그리고 대부분의 `/<slug>/index.html`.
- 예외 = **내장(builtin) 앱**: `gen-pages.mjs` 의 `BUILTINS` 배열에 등록된 slug 폴더는
  손으로 관리하는 "진짜 앱"이며 생성기가 덮어쓰지 않는다 (verification 메타만 주입).
  기존: salary, dsr, jeonse-loan, yangdo, refinance, age, dday, bmi, pyeong.

## 새 자립형(client-side) 앱을 추가하는 법
1. `/<slug>/index.html` 에 **단일 파일 완결형** 앱 작성 (백엔드/외부 API/키 금지).
2. `gen-pages.mjs` 의 `BUILTINS` 배열 + `BUILTIN_CATS` 에 등록 → 허브·사이트맵 반영,
   생성기의 orphan 정리에서 보호됨.
3. `node gen-pages.mjs` 실행해 경고 0 확인 (`광고 영역`/`REPLACE_` 잔재 금지).

## 콘텐츠/정책 규칙 (AdSense·품질)
- 광고: 결과 하단 1개만. 입력 화면 광고 금지. `광고 영역` 플레이스홀더 텍스트 금지
  (배포 가드가 grep 으로 잡아 경고). 실제 `adsbygoogle` 유닛(ca-pub-5567719201265106) 사용.
- 민감정보(실명/전화/주민번호/이메일) 수집 금지.
- AI/알고리즘 출력은 진단·의료·법률·금융 확정 표기 금지 → **"재미용" 고지 필수**.
- 타인 비하·외모평가형 결과 금지.
- 각 페이지 고유 title/description, 고유 본문(소개/사용법/FAQ), JSON-LD
  (SoftwareApplication + FAQPage + BreadcrumbList).

## VIRAL 앱 (바이럴 정적 앱) 공통 요건 — 신규 앱은 5요소 모두 구현
1. 결과는 **URL 상태**(`?r=<base64>`)로 인코딩 → 링크 = 결과 랜딩 (백엔드 없이
   `/r/{slug}` 대체). 로드 시 `?r=` 있으면 그 결과를 즉시 재현.
2. 공유 유입(`?r=` 존재) 시 첫 화면에 **"나도 해보기" CTA** 노출.
3. **결과 카드** = canvas 로 PNG 저장 가능 + 도메인 워터마크(`tomatoeggcat.com/<slug>`).
4. 공유: 링크 복사 / 커뮤니티 텍스트 블록 복사 / X / navigator.share.
5. **리믹스**: 이전 입력 프리필로 1클릭 재생성.

> 정적 스택 한계: 결과별 **동적 OG 이미지**(Satori/ImageResponse)는 서버가 없어 불가.
> 대체로 canvas 카드(사용자가 저장·업로드)를 제공한다. 정적 OG 는 앱 단위로만 존재.
> 서버·DB·유료 AI 키가 필요한 기능(daily 자동발행 cron, 서버 레이트리밋 등)은
> 이 스택에서 미구현 — 도입하려면 소유자 승인(과금) 필요.

## 애드센스 노출 정책 (onsite 모드, 2026-12)
- `site.config.mjs` 의 `HUB_MODE`(기본 `onsite`): 허브·사이트맵·광고 스크립트는 **이 도메인에서
  실제로 동작하는 도구만**(BUILTINS + APEX_SERVED + 자체 마이크로사이트). 외부 `*.vercel.app` 앱
  랜딩은 생성되지만 noindex + 광고 없음 + 허브 비노출. 되돌리기: `HUB_MODE=all`.
- `data/offsite-policy.json`: 제외(exclude, live 주소 기준)·병합(merge → 301)·삭제 폴더·허브에 싣는
  자체 마이크로사이트 목록. 외부 앱을 다시 허브에 올리려면 apex 로 옮겨 `apex-served.json` 에 추가.
- 생성 후 `node scripts/check-onsite.mjs` 통과 필수(광고+외부링크 동시 존재 0, 제외 잔재 0 등).
- 외부 앱 서브도메인: `data/subdomain-map.json`(vercel.app 호스트 → 서브도메인, 생성기가 새 호스트만
  추가·한 번 정하면 고정)과 `data/subdomain-status.json`(워크플로 기록). `.github/workflows/subdomains.yml`
  이 매시간 40개씩 `<sub>.tomatoeggcat.com` 을 붙이고, 연결이 확인되면 vercel.app → 서브도메인 308 +
  랜딩 링크 교체 + 재배포. 전제: Cloudflare 와일드카드 CNAME `*` → `cname.vercel-dns.com`(DNS only).
  제외(exclude) 앱과 apex 서빙 앱은 서브도메인을 받지 않는다.

## 개발
- 로컬 확인: `node gen-pages.mjs` 후 정적 서버로 열기. 테스트 러너 없음.
- 검증 메타 코드는 `site.config.mjs` / env (`GOOGLE_SITE_VERIFICATION` 등)에서 주입.

## 서브프로젝트: `illusion-lab/` (별도 배포)
- 인터랙티브 착시 실험실. **Next.js 15 App Router + 정적 export** — 허브의
  gen-pages 파이프라인과 무관하며 별도 Vercel 프로젝트(root=`illusion-lab`)로 배포.
- `illusion-lab/data/illusions.json` 이 단일 소스. slug 추가 시 renderer
  (`src/lib/renderers/`), SVG 도형(`src/lib/figures.tsx`), 본문
  (`src/lib/content/`) 3종 등록 필요 — `node scripts/check-coverage.mjs` 로 검사.
- 빌드: `cd illusion-lab && npm install && npm run build` → `out/`.
- gen-pages.mjs 의 RESERVED 에 `illusion-lab` 등록됨(고아 정리 보호).

## 서브프로젝트: `sound-lab/` (별도 배포)
- 인터랙티브 소리 실험실. **Next.js 15 App Router + 정적 export** — illusion-lab 과
  같은 구조이며 별도 Vercel 프로젝트(root=`sound-lab`)로 배포.
- **도메인은 `NEXT_PUBLIC_SITE_URL` 환경변수로만 주입**한다. 하드코딩·폴백 금지이며
  값이 없으면 `src/lib/sounds.ts` 가 빌드를 실패시킨다. 빌드 시 반드시 지정:
  `NEXT_PUBLIC_SITE_URL=https://... npm run build`.
- `sound-lab/data/sounds.json` 이 단일 소스. slug 추가 시 빌더
  (`src/lib/audio/builders/<카테고리>.ts`), 본문+프리셋(`src/lib/content/`),
  상호 링크(`src/lib/sounds.ts` 의 `RELATED`) 3종 등록 필요.
- **음원 파일 금지** — 모든 소리는 Web Audio API 로 실시간 합성한다(저작권·용량).
  빌더는 반드시 `BuildCtx.out`(프리-리미터 버스)에만 연결하고, `destination` 에
  직접 연결하지 말 것. 마스터 리미터를 우회하면 청력 보호 요건이 깨진다.
- 자동 재생 금지(사용자 제스처 후 시작), 페이지 이탈 시 AudioContext 정리 필수.
- 검사 스크립트 (`cd sound-lab` 후):
  - `node scripts/check-coverage.mjs` — 빌더·본문·프리셋 정합, 프리셋 값의
    min/max·step 격자 일치 검사.
  - `node scripts/report.mjs` — 본문 분량(공백 제외 1,000자 이상), 도입문 중복,
    문장 유사도, 코드 중복률.
  - `node scripts/measure-levels.mjs` — **빌드 후** 실행. 헤드리스 Chromium 으로
    40개 항목을 슬라이더 양끝값까지 재생해 출력 피크를 실측한다. 오디오 계열
    코드를 고쳤으면 클리핑(>0.98) 0건을 반드시 재확인할 것.
- 빌드: `cd sound-lab && npm install && NEXT_PUBLIC_SITE_URL=<도메인> npm run build` → `out/`.
- gen-pages.mjs 의 RESERVED 에 `sound-lab` 등록됨(고아 정리 보호).
