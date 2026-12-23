// gen-pages.mjs — projects.json → per-service 랜딩(/<slug>/index.html) + 허브 index.html + sitemap.xml
// 사용: node gen-pages.mjs           (생성만)
//       node gen-pages.mjs --ping    (생성 + IndexNow 제출)
// 정적 사이트(빌드 없음). 실행은 project-hub 루트에서.
// slug = slug-map.json(대표명) 우선, 없으면 live 서브도메인. 허브 UI = lib/hub.mjs.
//
// ⚠️ 생성 산출물(손으로 고치지 말 것 — 배포 때 이 스크립트가 덮어씀):
//   index.html, sitemap.xml, vercel.json, 그리고 각 /<slug>/index.html(내장 9종 제외).
//   커밋된 산출물이 projects.json/템플릿과 어긋나(stale) 있을 수 있으며,
//   배포 파이프라인(.github/workflows/deploy.yml + vercel.json buildCommand)이
//   매 배포마다 이 스크립트를 재실행해 최신·정합 상태로 만든다.
//   즉 "커밋된 HTML ≠ 프로덕션 HTML"일 수 있고, placeholder 잔재는 배포 시 제거된다.
//   내장 9종(salary/dsr/jeonse-loan/yangdo/refinance/age/dday/bmi/pyeong)만 손으로 관리하는 실앱이다.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, readdirSync } from "node:fs";
import { GOOGLE_SITE_VERIFICATION, NAVER_SITE_VERIFICATION, HUB_MODE } from "./site.config.mjs";
import { renderHub } from "./lib/hub.mjs";
import { iconFor } from "./lib/icons.mjs";

const SITE = "https://tomatoeggcat.com";
const ADSENSE = "ca-pub-5567719201265106";
// 콘텐츠 최종 점검 시점(E-E-A-T 신호). 배포 시각(new Date)을 쓰면 매 빌드마다
// dateModified가 흔들려 신뢰도 신호가 오히려 약해지므로 편집 검토 기준월을 고정한다.
// 개별 문서에서 landing-content.json 의 "reviewed"(YYYY-MM)로 덮어쓸 수 있다.
const REVIEW_DATE = "2026-07";
const REVIEW_LABEL = (ym) => { const [y, m] = String(ym).split("-"); return `${y}년 ${Number(m)}월`; };
const PUBLISHER = { "@type": "Organization", name: "TomatoEggCat", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/og/logo.png` } };
// OG 이미지 경로 결정: 해당 slug 전용 카드가 있으면 사용, 없으면 기본 카드.
const ogImageFor = (slug) => existsSync(`og/${slug}.png`) ? `${SITE}/og/${slug}.png` : `${SITE}/og/default.png`;
// 내장(정적) 9개 도구의 공식 참고 출처(E-E-A-T). 모두 실도달 검증된 공공기관 도메인.
const BUILTIN_SOURCES = {
  salary: [{ label: "국세청", url: "https://www.nts.go.kr" }, { label: "국민연금공단", url: "https://www.nps.or.kr" }, { label: "국민건강보험공단", url: "https://www.nhis.or.kr" }],
  dsr: [{ label: "금융위원회", url: "https://www.fsc.go.kr" }, { label: "전국은행연합회", url: "https://www.kfb.or.kr" }],
  "jeonse-loan": [{ label: "주택도시기금", url: "https://nhuf.molit.go.kr" }],
  yangdo: [{ label: "국세청", url: "https://www.nts.go.kr" }, { label: "국가법령정보센터", url: "https://www.law.go.kr" }],
  refinance: [{ label: "금융감독원", url: "https://www.fss.or.kr" }, { label: "금융위원회", url: "https://www.fsc.go.kr" }],
  age: [{ label: "법제처(만 나이 통일)", url: "https://www.moleg.go.kr" }],
  dday: [],
  bmi: [{ label: "대한비만학회", url: "https://general.kosso.or.kr" }, { label: "WHO", url: "https://www.who.int" }],
  pyeong: [{ label: "국가법령정보센터(법정계량단위)", url: "https://www.law.go.kr" }],
};
// 소유확인 메타는 "실제 코드가 설정된 경우에만" 방출한다.
// 미설정 상태의 REPLACE_* 플레이스홀더를 프로덕션에 그대로 싣지 않기 위함
// (가짜 코드는 Search Console 검증을 조용히 실패시키고 페이지에 무의미한 메타만 남긴다).
// 값은 신뢰 소스(소유자 env)이나 방어적으로 영숫자/_/-만 허용해 속성 탈출·주입을 차단한다.
const realVerify = (v) => !!v && !/^REPLACE_/.test(v) && /^[A-Za-z0-9_-]+$/.test(v);
const VERIFY_META = [
  realVerify(GOOGLE_SITE_VERIFICATION) ? `<meta name="google-site-verification" content="${GOOGLE_SITE_VERIFICATION}" />` : "",
  realVerify(NAVER_SITE_VERIFICATION) ? `<meta name="naver-site-verification" content="${NAVER_SITE_VERIFICATION}" />` : "",
].filter(Boolean).join("\n  ");
const SLUG_MAP = JSON.parse(readFileSync("slug-map.json", "utf8"));

// ── 노출 정책(data/offsite-policy.json): 제외·병합·자체 마이크로사이트 ──
// ONSITE=true 면 "이 도메인에서 실제로 동작하는 도구"만 허브·사이트맵·광고 대상으로 삼는다.
const POLICY = existsSync("data/offsite-policy.json") ? JSON.parse(readFileSync("data/offsite-policy.json", "utf8")) : {};
const ONSITE = HUB_MODE !== "all";
const EXCLUDE_LIVE = new Map((POLICY.exclude || []).map(e => [e.live, e.reason]));
const MERGE_LIVE = new Map((POLICY.merge || []).map(e => [e.live, e]));
const MICROSITES = (POLICY.onsiteMicrosites || []).filter(m => existsSync(`${m.slug}/index.html`));
// 생성기가 만든 랜딩의 표식(본문 cat-note). 손수 관리 페이지에는 없다 → 안전한 고아 판정 기준.
const GEN_MARK = 'class="cat-note"';
const stripAds = (h) => h
  .replace(/\s*<meta name="google-adsense-account"[^>]*>/gi, "")
  .replace(/\s*<script[^>]*pagead2\.googlesyndication\.com[^>]*><\/script>/gi, "")
  .replace(/\s*<ins class="adsbygoogle"[\s\S]*?<\/ins>/gi, "")
  .replace(/\s*<script>\s*\(adsbygoogle[\s\S]*?<\/script>/gi, "");

// ── 내장 도구 9개(현 index.html과 동일) ──
const BUILTINS = [
  { slug: "salary", emoji: "💵", name: "연봉 실수령액 계산기", desc: "4대보험·세금 떼고 실제 월급·연봉 실수령", k: "연봉 실수령액 급여 세후 월급", prio: "0.9" },
  { slug: "dsr", emoji: "📊", name: "DSR 계산기", desc: "총부채원리금상환비율·대출 가능 한도 판정", k: "dsr 대출 한도 총부채", prio: "0.9" },
  { slug: "jeonse-loan", emoji: "🏠", name: "전세대출 한도 계산기", desc: "버팀목·청년·신생아·시중은행 한도 비교", k: "전세 대출 한도 자금 버팀목", prio: "0.9" },
  { slug: "yangdo", emoji: "🧾", name: "양도소득세 계산기", desc: "보유기간·장특공 반영 양도세 추정", k: "양도세 양도소득세 부동산 세금", prio: "0.9" },
  { slug: "refinance", emoji: "🔁", name: "대출 갈아타기 계산기", desc: "대환 시 월 상환액·총이자 절감액 계산", k: "대출 갈아타기 대환 금리 이자", prio: "0.9" },
  { slug: "age", emoji: "🎂", name: "만나이 계산기", desc: "만 나이·연 나이·띠·다음 생일 D-day", k: "만나이 나이 계산 띠 생일", prio: "0.8" },
  { slug: "dday", emoji: "📅", name: "D-day 계산기", desc: "남은 날·지난 날·날짜 사이 일수", k: "디데이 dday 날짜 계산", prio: "0.8" },
  { slug: "bmi", emoji: "⚖️", name: "BMI 계산기", desc: "체질량지수·비만도·표준체중", k: "bmi 비만도 체질량 표준체중", prio: "0.8" },
  { slug: "pyeong", emoji: "📐", name: "평수 변환기", desc: "평 ↔ ㎡ 실시간 변환", k: "평수 평 제곱미터 면적 변환", prio: "0.8" },
  // ── VIRAL 자립형 앱(정적·클라이언트) — 손수 관리. 상세는 CLAUDE.md/STATUS.md ──
  { slug: "taste-dna", emoji: "🧬", name: "취향DNA", desc: "좋아하는 것 5개로 알아보는 128종 취향 유형", k: "취향 성향 테스트 유형 취향분석 mbti", prio: "0.7" },
  { slug: "future-letter", emoji: "✉️", name: "미래편지", desc: "1년 뒤 내가 오늘의 나에게 보내는 편지", k: "미래편지 목표 다짐 편지 자기계발", prio: "0.7" },
  { slug: "first-impress", emoji: "🪞", name: "첫인상 프로파일러", desc: "자기소개 3줄로 보는 내 첫인상 리포트", k: "첫인상 프로필 소개팅 바이오 심리", prio: "0.7" },
  { slug: "tone-lab", emoji: "🎭", name: "말투연구소", desc: "아무 문장이나 부장님·사극·MZ·츤데레 말투로 변환", k: "말투 변환 부장님 사극 MZ 츤데레", prio: "0.7" },
  { slug: "roast-edit", emoji: "🌶️", name: "사이다첨삭", desc: "내 문장을 독설로, 그리고 칭찬으로 평가서 발급", k: "독설 첨삭 평가 문장 리뷰 사이다", prio: "0.7" },
  { slug: "dark-history", emoji: "📼", name: "흑역사 판독기", desc: "옛날에 쓴 글의 시대·감성·오글 지수 판독", k: "흑역사 싸이월드 감성 오글 판독", prio: "0.7" },
  { slug: "excuse-factory", emoji: "🙈", name: "핑계공장", desc: "상황만 고르면 신뢰도별 핑계 3종 즉시 제조", k: "핑계 약속 취소 지각 회식 거절", prio: "0.7" },
  { slug: "apology-maker", emoji: "📄", name: "공식사과문 생성기", desc: "사소한 잘못도 연예인급 공식 사과문으로", k: "사과문 공식입장 패러디 밈", prio: "0.7" },
  { slug: "nag-menu", emoji: "🍱", name: "잔소리 메뉴판", desc: "명절·모임 잔소리에 가격표를 붙이는 밈 카드", k: "잔소리 명절 메뉴판 가격표 밈", prio: "0.7" },
  { slug: "fight-judge", emoji: "⚖️", name: "잘잘못 판독기", desc: "말다툼 대화 넣으면 과실 비율 판정서 발급", k: "잘잘못 과실 판정 말다툼 카톡", prio: "0.7" },
  { slug: "meme-exam", emoji: "📝", name: "밈력고사", desc: "대한민국 밈 수능 20문항, 나의 밈력 등급", k: "밈 신조어 유행어 테스트 등급", prio: "0.7" },
  { slug: "year-book", emoji: "📖", name: "추억연감", desc: "그 해의 유행어·노래·화제작 회고 카드", k: "추억 년도 유행어 히트곡 회고", prio: "0.7" },
  { slug: "pay-timer", emoji: "⏱️", name: "월급 초시계", desc: "초당 수입 실시간 카운터·회의 비용 계산", k: "월급 초당 수입 회의 비용 타이머", prio: "0.7" },
  { slug: "office-translate", emoji: "🏢", name: "직장인 번역기", desc: "회사어 ↔ 진심 양방향 통역 + 빡침 게이지", k: "직장인 번역 회사어 속마음 넵", prio: "0.7" },
  { slug: "haengsi", emoji: "✍️", name: "N행시 자판기", desc: "이름·단어 넣으면 테마별 N행시가 툭", k: "n행시 이행시 삼행시 이름 자판기", prio: "0.7" },
  { slug: "quit-letter", emoji: "📨", name: "밈 사직서 생성기", desc: "마음속 사직서를 기안문 카드로, 결재는 반려", k: "사직서 퇴사 밈 직장인 기안문", prio: "0.7" },
  { slug: "news-cards", emoji: "🗞️", name: "오늘의 카드뉴스", desc: "매일 아침 자동 갱신되는 헤드라인 브리핑·카드 저장", k: "뉴스 카드뉴스 헤드라인 브리핑 오늘", prio: "0.8" },
];
const BUILTIN_CATS = [
  { title: "💰 필수 금융", tag: "실생활 필수", slugs: ["salary", "dsr", "jeonse-loan", "yangdo", "refinance"] },
  { title: "🔢 기본 계산기", tag: "", slugs: ["age", "dday", "bmi", "pyeong"] },
  { title: "🎭 취향 · 바이럴", tag: "재미", slugs: ["taste-dna", "future-letter", "first-impress", "tone-lab", "roast-edit", "dark-history"] },
  { title: "😂 밈 · 직장인 놀이터", tag: "재미", slugs: ["excuse-factory", "apology-maker", "nag-menu", "fight-judge", "meme-exam", "year-book", "pay-timer", "office-translate", "haengsi", "quit-letter"] },
  { title: "🗞️ 데일리 뉴스", tag: "매일 자동", slugs: ["news-cards"] },
];
const RESERVED = new Set([...BUILTINS.map(b => b.slug), "privacy", "terms", "contact", "sitemap", "robots", "coupang", "ads", "templates", "index", "api", "lib", "auth-billing", "_next", "404", "og", "site.config", "prism", "illusion-lab", "pattern-lab", "physics-lab",
  // 팩2 자립형 마이크로사이트 (각자 별도 Vercel 프로젝트 root 예정, 손으로 관리)
  "datelab-kr", "genlab-kr", "studyroom-kr", "typingkr", "lottolab-kr",
  "typelab-kr", "talkstat", "writelab-kr", "imagelab-kr", "thumbmaker-kr",
  // 팩3 생애단계 버티컬 허브 — 별도 Vercel 프로젝트(root=폴더)로 배포하는 자립형 정적 미니사이트. 손수 관리, 생성기 무관.
  "familyday-kr", "babycalc-kr", "petcalc-kr", "billcalc-kr", "carcalc-kr",
  "cookcalc-kr", "homecalc-kr", "fitcalc-kr", "tripcalc-kr", "housecalc-kr"]);

// ── 애드센스 집중 전략: 실질 콘텐츠를 갖춘 핵심 도구만 검색 색인 ──
// 여기 없는 도구는 <meta robots noindex,follow> + sitemap 제외(기능은 그대로 동작).
// 얇은 도구에 콘텐츠를 채우면 이 목록에 slug를 추가해 하나씩 색인 해제(=색인 허용)한다.
// 내장 9개(salary/dsr/jeonse-loan/yangdo/refinance/age/dday/bmi/pyeong)는 자체 리치 페이지라 전부 포함.
const CORE_SLUGS = new Set([
  // 내장(builtin) — 이미 리치 페이지
  "salary", "dsr", "jeonse-loan", "yangdo", "refinance", "age", "dday", "bmi", "pyeong",
  // 금융·부동산
  "cheongyak-score-calc",
  // 생활·계산기
  "moving-cost-calc", "gift-money",
  // 건강·운동
  "manbo-steps", "weight-roadmap", "body-fat-check",
  // 교육·학습
  "suneung-gradecut", "toeic-planner", "hanja-grade-master",
  // 취업·생산성
  "jasoseo-doctor", "shift-work-calendar",
  // 반려·식물
  "pet-age-calc", "plant-watering",
  // 연애·관계
  "mbti-match",
  // 운세·심리
  "today-fortune",
  // 뷰티·패션
  "personal-color-test",
  // ── 2차 색인 확대(batch3): 5-에이전트 재작성 루프로 86~89점 달성한 비생물학 도구 ──
  "salary-rank",            // 금융·부동산
  "dydrms-sizefit",         // 생활·계산기
  "travel-budget", "china-travel", // 여행·문화
  "dydrms-giftpick", "dydrms-seonmulgak", "love-story-board", // 연애·관계
  "ttingun", "dydrms-haemong",      // 운세·심리
  "dydrms-dasibom", "dydrms-pokecard", // 엔터·바이럴
  "dydrms-engnote", "chipnote", "dydrms-hagwon", // 교육·학습
]);

const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// 본문에 포함된 마크다운 표(| a | b | 또는 헤더 없는 공백|공백 형태)를 HTML <table>로 변환.
// 파이프가 없으면 기존 esc()와 동일하게 동작 → 표 없는 페이지엔 영향 없음.
// 반환: { html, hasTable }. 비표 텍스트는 빈 줄 기준으로 <p>로 감싼다.
const renderRich = (raw) => {
  const src = String(raw ?? "");
  if (!src.includes("|")) return { html: esc(src), hasTable: false };
  const lines = src.split("\n");
  const looksRow = l => l.includes("|") && /\S/.test(l);
  const isSep = l => /^[\s|:\-]+$/.test(l) && l.includes("-"); // | --- | --- | 구분선
  const out = []; let buf = []; let hasTable = false;
  const flush = () => { if (buf.length) { out.push(`<p>${buf.map(esc).join(" ")}</p>`); buf = []; } };
  let i = 0;
  while (i < lines.length) {
    if (looksRow(lines[i]) && i + 1 < lines.length && looksRow(lines[i + 1])) {
      flush(); hasTable = true;
      const block = [];
      while (i < lines.length && looksRow(lines[i])) { block.push(lines[i]); i++; }
      const rows = block.filter(l => !isSep(l))
        .map(l => l.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(c => c.trim()));
      if (rows.length) {
        const head = rows[0], body = rows.slice(1);
        out.push(`<table class="rt"><thead><tr>${head.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      }
    } else {
      if (!lines[i].trim()) flush(); else buf.push(lines[i].trim());
      i++;
    }
  }
  flush();
  return { html: out.join("\n    "), hasTable };
};
// 리스트 항목/문단 내 표 대응: 표 있으면 표 HTML, 없으면 esc.
const richInline = (x) => { const r = renderRich(x); return r.hasTable ? r.html : esc(x); };
// JSON-LD 등 순수 텍스트용: 마크다운 표 구분선 제거 + 파이프를 읽기 쉬운 구분자로.
const plainText = (raw) => String(raw ?? "")
  .split("\n")
  .filter(l => !(/^[\s|:\-]+$/.test(l) && l.includes("-"))) // | --- | 구분선 제거
  .map(l => l.includes("|") ? l.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(c => c.trim()).filter(Boolean).join(" · ") : l)
  .join(" ").replace(/\s{2,}/g, " ").trim();
const slugify = live => { try { return new URL(live).host.replace(/\.vercel\.app$/, "").replace(/[^a-z0-9-]/gi, "-").toLowerCase(); } catch { return null; } };

// Phase 2: apex에서 앱이 직접 서빙되는 slug → 정적 랜딩 생성 스킵(vercel.json rewrite가 처리). sitemap엔 동일 apex URL 유지.
// 목록은 apex-served.json(데이터)에서 읽음 — 롤아웃이 이 파일에 통과 slug를 누적.
const APEX_SERVED = new Set(existsSync("apex-served.json") ? JSON.parse(readFileSync("apex-served.json", "utf8")) : ["dalian-weekend"]);

// domain(118종 세분) → 상위 카테고리 ~12개
const CATEGORY_RULES = [
  ["건강·운동", /건강|운동|다이어트|피트니스|수면|러닝|습관|영양|임신|육아|웰니스|마음챙김|femcare|bmr|bmi|만성/i],
  ["교육·학습", /교육|입시|자격증|어학|어휘|영어|한국사|타자|맞춤법|과학|개발자|퀴즈|학습|두뇌/i],
  ["금융·부동산", /금융|부동산|대출|세금|보험|청약|전세|급여|dsr|연봉|노동|프리랜서/i],
  ["취업·생산성", /취업|자소서|자기소개서|직장|근무|생산성|미팅|업무|\bai\b/i],
  ["운세·심리", /운세|타로|심리|성격|사주|관상|점\b/i],
  ["연애·관계", /연애|썸|커플|관계|결혼|웨딩|데이팅|궁합/i],
  ["엔터·바이럴", /엔터|바이럴|팬덤|k-?pop|커뮤니티|게임|파티|월드컵|투표|밸런스|추천/i],
  ["반려·식물", /반려|펫|식물|동물|강아지|고양이/i],
  ["여행·문화", /여행|중국|다롄|관광/i],
  ["뷰티·패션", /뷰티|퍼스널컬러|피부|컬러|패션/i],
  ["투자·크립토", /투자|크립토|코인|주식/i],
];
const getCategory = d => { for (const [c, re] of CATEGORY_RULES) if (re.test(d || "")) return c; return "생활 도구"; };

// ── 데이터 ──
const raw = JSON.parse(readFileSync("projects.json", "utf8"));
const projects = raw.projects || raw;
const tpl = readFileSync("templates/service.html", "utf8");

// per-service 고유 콘텐츠(사용자용): data/landing-content.json = { slug: {intro, steps[], tips[], faq[{q,a}], note} }
const CONTENT = existsSync("data/landing-content.json")
  ? JSON.parse(readFileSync("data/landing-content.json", "utf8")) : {};

// projects.json의 desc는 내부 마케팅/SEO 메모 → 사용자 노출 전 은어 문장 제거(폴백용).
const JARGON = /수익화|애드센스|adsense|ca-pub|쿠팡\s*제휴|제휴\s*링크|\bSEO\b|\bOG\b|JSON-?LD|sitemap|robots|ads\.txt|정조준|파운더|무API|격리스키마|Neon|three-fiber|framer-motion|confetti|Web Audio|9:16|바이럴|키워드/i;
const sanitize = (s) => {
  const parts = String(s ?? "").split(/(?<=[.。!?])\s+/).map(x => x.trim()).filter(Boolean);
  const kept = parts.filter(p => !JARGON.test(p));
  let out = (kept.length ? kept : parts).join(" ")
    .replace(/\([^)]*(ca-pub|adsense|pub-)[^)]*\)/gi, "")
    .replace(/\s{2,}/g, " ").trim();
  return out || String(s ?? "");
};
// 금융·세금·건강·법률·투자류 면책 자동 부여(콘텐츠에 note 없을 때 폴백)
const NEEDS_NOTE = /금융|부동산|대출|세금|보험|청약|전세|급여|연봉|투자|주식|코인|건강|운동|다이어트|의료|임신|영양|혈압|혈당|약|법률/;
const disclaimerFor = (cat, domain, name) =>
  NEEDS_NOTE.test(`${cat} ${domain} ${name}`)
    ? "본 결과는 일반적인 참고용 추정이며, 의료·법률·세무·금융 등 전문가의 진단이나 상담을 대체하지 않습니다."
    : "";

const daily = [];
const seen = new Set(), seenOld = new Set();
const pathSeg = live => { try { const seg = new URL(live).pathname.split("/").filter(Boolean).pop(); return seg ? seg.replace(/[^a-z0-9-]/gi, "-").toLowerCase() : ""; } catch { return ""; } };
const slugRedirects = []; // { from, to } — vercel.json redirects(301)
const excludedLog = [], mergedLog = [];
for (const p of projects) {
  if (!p.live || !/^https?:\/\//.test(p.live)) continue;
  // slug 우선순위: projects.json 의 slug > slug-map > live 호스트 추론
  const base = p.slug || SLUG_MAP[p.live] || slugify(p.live);
  if (!base) continue;
  let s = RESERVED.has(base) ? base + "-app" : base;
  // 예전 방식("-x" 덧붙이기) slug — 바뀐 주소를 301로 잇기 위해 계산만 한다.
  let old = s; while (seenOld.has(old)) old = old + "-x"; seenOld.add(old);
  // 같은 앱의 하위 경로끼리 충돌하면 "-x" 대신 경로 이름을 붙인다(예: dydrms-goyo-water).
  if (seen.has(s)) { const seg = pathSeg(p.live); if (seg && !seen.has(`${s}-${seg}`)) s = `${s}-${seg}`; }
  while (seen.has(s)) s = s + "-x";
  seen.add(s);
  if (EXCLUDE_LIVE.has(p.live)) { excludedLog.push({ slug: s, name: p.name, reason: EXCLUDE_LIVE.get(p.live) }); continue; }
  if (MERGE_LIVE.has(p.live)) {
    const m = MERGE_LIVE.get(p.live);
    for (const from of new Set([s, old])) slugRedirects.push({ from, to: m.to });
    mergedLog.push({ slug: s, name: p.name, to: m.to });
    continue;
  }
  if (old !== s) slugRedirects.push({ from: old, to: `/${s}/` });
  daily.push({ name: p.name, emoji: p.emoji || "🔧", desc: p.desc || p.name, domain: p.domain || "", live: p.live, slug: s, cat: getCategory(p.domain) });
}
// 예전 "-x" 주소가 새 slug 와 겹치면(그 주소에 지금 다른 도구가 있으면) 리다이렉트하지 않는다.
for (const r of POLICY.extraRedirects || []) slugRedirects.push({ from: r.from, to: r.to });
const liveSlugs = new Set(daily.map(d => d.slug));
for (let i = slugRedirects.length - 1; i >= 0; i--) if (liveSlugs.has(slugRedirects[i].from)) slugRedirects.splice(i, 1);
// 외부 앱 판정: apex 로 이 도메인에서 서빙되지 않으면 외부.
const isOffsite = d => !APEX_SERVED.has(d.slug);

// ── 서브도메인: 외부 *.vercel.app 앱을 <sub>.tomatoeggcat.com 으로 노출 ──
// data/subdomain-map.json  : vercel.app 호스트 → 서브도메인 이름(한 번 정하면 고정). 생성기가 새 호스트만 추가.
// data/subdomain-status.json : scripts/vercel-subdomains.mjs(워크플로)가 기록. state=active 인 것만 링크를 바꾼다.
// 제외(exclude) 앱은 서브도메인을 받지 않는다(같은 사이트로 취급돼 정책 위험이 그대로 넘어오므로).
const SUB_MAP_FILE = "data/subdomain-map.json", SUB_STATUS_FILE = "data/subdomain-status.json";
const SUB_RESERVED = new Set(["www", "api", "mail", "app", "admin", "cdn", "static", "blog", "m", "ftp", "smtp", "ns1", "ns2", "status"]);
const subMap = existsSync(SUB_MAP_FILE) ? JSON.parse(readFileSync(SUB_MAP_FILE, "utf8")) : {};
const subStatus = existsSync(SUB_STATUS_FILE) ? JSON.parse(readFileSync(SUB_STATUS_FILE, "utf8")) : {};
const hostOf = u => { try { return new URL(u).host.toLowerCase(); } catch { return ""; } };
{
  const used = new Set(Object.values(subMap));
  for (const d of daily) {
    const h = hostOf(d.live);
    if (!isOffsite(d) || !h.endsWith(".vercel.app") || subMap[h]) continue;
    let sub = h.replace(/\.vercel\.app$/, "").replace(/^dydrms-/, "").replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "").replace(/-(zero|one|two|three|four|five|six|seven|eight|nine|ten|alpha|beta|gamma|delta|iota|kappa|omega|sigma|theta|zeta|psi|phi|chi|nu|xi|rho|tau|eta|mu|pi)$/, "").slice(0, 50) || "app";
    if (SUB_RESERVED.has(sub)) sub = sub + "-app";
    let n = sub, i = 2; while (used.has(n)) n = `${sub}-${i++}`;
    subMap[h] = n; used.add(n);
  }
  const sorted = Object.fromEntries(Object.entries(subMap).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(SUB_MAP_FILE, JSON.stringify(sorted, null, 2) + "\n");
}
const SITE_HOST = "tomatoeggcat.com";
// 사용자에게 보이는 앱 주소: 서브도메인이 연결(active)됐으면 그 주소, 아니면 원래 주소.
const publicUrl = (live) => {
  const h = hostOf(live), sub = subMap[h];
  if (!sub || subStatus[h]?.state !== "active") return live;
  const u = new URL(live); u.host = `${sub}.${SITE_HOST}`; u.protocol = "https:";
  return u.toString().replace(/\/$/, live.endsWith("/") ? "/" : "");
};

// ── per-service 랜딩 생성 ──
let landingCount = 0;
for (const d of daily) {
  if (APEX_SERVED.has(d.slug)) { if (existsSync(`${d.slug}/index.html`)) rmSync(d.slug, { recursive: true, force: true }); continue; }
  let related;
  if (ONSITE) {
    // onsite: 외부 앱 랜딩끼리 서로 잇지 않고, 이 도메인에서 동작하는 내장 도구로만 연결한다.
    const pool = BUILTINS.filter(b => CORE_SLUGS.has(b.slug));
    const off = [...d.slug].reduce((a, ch) => a + ch.charCodeAt(0), 0) % pool.length;
    related = [...pool.slice(off), ...pool.slice(0, off)].slice(0, 6).map(b => ({ slug: b.slug, name: b.name, cat: "기본" }));
  } else {
    related = daily.filter(x => x.cat === d.cat && x.slug !== d.slug).slice(0, 6);
    if (related.length < 4) related = related.concat(daily.filter(x => x.slug !== d.slug && !related.includes(x)).slice(0, 6 - related.length));
  }
  const relHtml = related.map(r => `<a class="rel" href="/${r.slug}/"><span class="rel-ic" aria-hidden="true">${iconFor(r.cat)}</span> ${esc(r.name)}</a>`).join("\n      ");

  // ── 사용자용 콘텐츠 조립(고유 콘텐츠 우선, 없으면 정제된 폴백) ──
  const c = CONTENT[d.slug] || {};
  const cleanDesc = sanitize(d.desc);
  const intro = (c.intro && c.intro.trim()) ? c.intro.trim() : cleanDesc;
  // 히어로 lead는 소개 문단과 중복되지 않도록 첫 문장(길면 절단)만 사용
  const firstSentence = (intro.split(/(?<=[.。!?])\s+/)[0] || intro).trim();
  const lead = firstSentence.length > 120 ? firstSentence.slice(0, 118).replace(/\s+\S*$/, "") + "…" : firstSentence;
  const metaDesc = (intro.replace(/\s+/g, " ").slice(0, 155)).trim();

  const background = (c.background && c.background.trim()) ? c.background.trim() : "";
  const scenarios = Array.isArray(c.scenarios) ? c.scenarios.filter(Boolean) : [];
  const cautions = Array.isArray(c.cautions) ? c.cautions.filter(Boolean) : [];
  const steps = Array.isArray(c.steps) && c.steps.length ? c.steps
    : ["아래 ‘바로 실행하기’를 눌러 도구를 엽니다.", "안내에 따라 값을 입력하거나 항목을 선택합니다.", "결과를 확인하고 필요하면 저장·공유합니다."];
  const tips = Array.isArray(c.tips) ? c.tips.filter(Boolean) : [];
  const faq = Array.isArray(c.faq) ? c.faq.filter(f => f && f.q && f.a) : [];
  const note = (c.note && c.note.trim()) ? c.note.trim() : disclaimerFor(d.cat, d.domain, d.name);
  // CTA 문구: landing-content.json 의 cta 가 있으면 사용, 없으면 기본값(도구형 랜딩 호환)
  const ctaText = (c.cta && c.cta.trim()) ? c.cta.trim() : "바로 실행하기 →";

  const secUl = (title, items) => items.length
    ? `<h2>${title}</h2>\n    <ul>\n        ${items.map(x => `<li>${richInline(x)}</li>`).join("\n        ")}\n    </ul>` : "";
  const bgHtml = background
    ? `<h2>알아두면 좋은 배경지식</h2>\n    ${background.split(/\n\n+/).map(p => p.trim()).filter(Boolean).map(p => p.includes("|") ? renderRich(p).html : `<p>${esc(p)}</p>`).join("\n    ")}` : "";
  const stepsHtml = `<h2>이렇게 사용하세요</h2>\n    <ol>\n        ${steps.map(s => `<li>${richInline(s)}</li>`).join("\n        ")}\n    </ol>`;
  const scenHtml = secUl("이럴 때 유용해요", scenarios);
  const tipsHtml = secUl("활용 팁", tips);
  const cautHtml = cautions.length
    ? `<h2>주의사항</h2>\n    <ul class="cautions">\n        ${cautions.map(x => `<li>${richInline(x)}</li>`).join("\n        ")}\n    </ul>` : "";
  const faqHtml = faq.length
    ? `<h2>자주 묻는 질문</h2>\n    ${faq.map(f => {
        const a = String(f.a).includes("|") ? renderRich(f.a) : null;
        const aHtml = a && a.hasTable ? `<div class="a">${a.html}</div>` : `<p class="a">${esc(f.a)}</p>`;
        return `<div class="qa"><p class="q">Q. ${esc(f.q)}</p>${aHtml}</div>`;
      }).join("\n    ")}`
    : "";
  const noteHtml = note ? `<p class="disclaimer">${esc(note)}</p>` : "";

  // E-E-A-T: 작성·검토 주체 + 최종 점검 시점 + (있으면) 공식 출처. 신뢰도(특히 YMYL) 신호.
  const reviewed = (c.reviewed && /^\d{4}-\d{2}$/.test(c.reviewed)) ? c.reviewed : REVIEW_DATE;
  const dateModified = `${reviewed}-01`;
  const sources = Array.isArray(c.sources) ? c.sources.filter(s => s && s.label && /^https?:\/\//.test(s.url || "")) : [];
  const srcHtml = sources.length
    ? `<p class="ed-src">참고 자료: ${sources.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener nofollow">${esc(s.label)}</a>`).join(" · ")}</p>`
    : "";
  const edHtml = `<div class="edbox">
      <p class="ed-by">✍️ 작성·검토: <strong>TomatoEggCat 편집팀</strong> · 콘텐츠 최종 점검 ${REVIEW_LABEL(reviewed)}</p>
      ${srcHtml}
    </div>`;

  const body = `<h2>${esc(d.name)} 소개</h2>
    <p>${esc(intro)}</p>
    ${bgHtml}
    ${stepsHtml}
    ${scenHtml}
    ${tipsHtml}
    ${cautHtml}
    ${faqHtml}
    ${noteHtml}
    ${edHtml}
    <p class="cat-note">카테고리: ${esc(d.cat)} · 회원가입·설치 없이 브라우저에서 바로 실행 · 완전 무료 · 한국어 지원</p>`;

  // JSON-LD: 본문 타입에 따라 Article(콘텐츠 글·가이드) 또는 SoftwareApplication(도구) + FAQPage(있을 때) + BreadcrumbList
  // landing-content.json 에 "type": "article" 을 주면 Article 스키마로(offers/price 노출 회피), 기본은 도구용 그대로.
  const isArticle = c.type === "article";
  const graph = [isArticle ? {
    "@type": "Article",
    headline: d.name,
    description: metaDesc,
    mainEntityOfPage: { "@type": "WebPage", "@id": `${SITE}/${d.slug}/` },
    datePublished: c.datePublished || dateModified,
    dateModified,
    author: PUBLISHER,
    publisher: PUBLISHER,
  } : {
    "@type": "SoftwareApplication",
    name: d.name, description: metaDesc, applicationCategory: "WebApplication",
    operatingSystem: "Web", offers: { "@type": "Offer", price: "0", priceCurrency: "KRW" },
    url: `${SITE}/${d.slug}/`,
    datePublished: c.datePublished || dateModified,
    dateModified,
    author: PUBLISHER,
    publisher: PUBLISHER,
  }];
  if (faq.length) graph.push({
    "@type": "FAQPage",
    mainEntity: faq.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: plainText(f.a) } })),
  });
  graph.push({
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "홈", item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name: d.cat, item: `${SITE}/` },
      { "@type": "ListItem", position: 3, name: d.name, item: `${SITE}/${d.slug}/` },
    ],
  });
  const jsonld = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");

  // 핵심 도구만 색인 허용, 나머지는 noindex(링크는 계속 크롤 → follow)
  // onsite 모드: 외부 앱으로 내보내는 랜딩은 CORE 여도 색인하지 않는다(apex 전환 후 다시 색인).
  const robotsMeta = CORE_SLUGS.has(d.slug) && !(ONSITE && isOffsite(d))
    ? `<meta name="robots" content="index,follow,max-image-preview:large" />`
    : `<meta name="robots" content="noindex,follow" />`;

  const title = `${d.name} — ${d.cat} 무료 도구 | TomatoEggCat`;
  const html = tpl
    .replaceAll("%%TITLE%%", esc(title))
    .replaceAll("%%DESC_ATTR%%", esc(metaDesc))
    .replaceAll("%%DESC%%", esc(lead))
    .replaceAll("%%SLUG%%", d.slug)
    .replaceAll("%%NAME%%", esc(d.name))
    .replaceAll("%%EMOJI%%", d.emoji)
    .replaceAll("%%HEROICON%%", iconFor(d.cat))
    .replaceAll("%%LIVE%%", esc(publicUrl(d.live)))
    .replaceAll("%%CTA%%", esc(ctaText))
    .replaceAll("%%CATEGORY%%", esc(d.cat))
    .replaceAll("%%JSONLD%%", jsonld)
    .replaceAll("%%BODY%%", body)
    .replaceAll("%%RELATED%%", relHtml)
    .replaceAll("%%VERIFY%%", VERIFY_META)
    .replaceAll("%%ROBOTS%%", robotsMeta)
    .replaceAll("%%OGIMG%%", ogImageFor(d.slug));

  mkdirSync(d.slug, { recursive: true });
  // onsite: 외부 도메인으로 내보내는 랜딩에는 애드센스 스크립트를 싣지 않는다.
  writeFileSync(`${d.slug}/index.html`, ONSITE && isOffsite(d) ? stripAds(html) : html);
  landingCount++;
}

// ── 옛 slug 디렉터리 정리(대표명화로 바뀐 것 제거, 중복콘텐츠 방지) ──
const validSlugs = new Set([...daily.map(d => d.slug), ...BUILTINS.map(b => b.slug)]);
let removed = 0;
for (const p of projects) {
  if (!p.live) continue;
  const old = slugify(p.live);
  if (old && !validSlugs.has(old) && !RESERVED.has(old) && existsSync(`${old}/index.html`)) {
    rmSync(old, { recursive: true, force: true });
    removed++;
  }
}
// 생성기 표식(GEN_MARK)이 있는데 이번 생성 대상이 아닌 폴더 = 제외·병합·이름 변경으로 남은 옛 랜딩 → 삭제.
// (손수 관리 폴더에는 표식이 없으므로 건드리지 않는다)
for (const entry of readdirSync(".", { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
  const n = entry.name, f = `${n}/index.html`;
  if (validSlugs.has(n) || RESERVED.has(n) || APEX_SERVED.has(n) || !existsSync(f)) continue;
  if (readFileSync(f, "utf8").includes(GEN_MARK) && readdirSync(n).length === 1) {
    rmSync(n, { recursive: true, force: true });
    removed++;
  }
}

// ── 허브 index.html (lib/hub.mjs) ──
const builtinCats = BUILTIN_CATS.map(c => ({
  title: c.title, tag: c.tag,
  items: c.slugs.map(s => BUILTINS.find(b => b.slug === s)).filter(Boolean)
    .map(b => ({ slug: b.slug, emoji: b.emoji, name: b.name, desc: b.desc, k: b.k })),
}));
if (MICROSITES.length) builtinCats.push({
  title: "🧰 도구 모음", tag: "여러 도구를 한곳에",
  items: MICROSITES.map(m => ({ slug: m.slug, emoji: m.emoji, name: m.name, desc: m.desc, k: m.k })),
});
// onsite: 허브에는 이 도메인에서 동작하는 도구만(외부 앱은 apex 로 옮겨진 것만).
const hubDaily = ONSITE ? daily.filter(d => !isOffsite(d)) : daily;
const byCat = {};
for (const d of hubDaily) (byCat[d.cat] = byCat[d.cat] || []).push(d);
const dailyByCat = Object.entries(byCat).sort((a, b) => b[1].length - a[1].length)
  .map(([cat, items]) => ({ cat, items: items.map(d => {
    const intro = CONTENT[d.slug] && CONTENT[d.slug].intro ? CONTENT[d.slug].intro : sanitize(d.desc);
    return { slug: d.slug, emoji: d.emoji, name: d.name, desc: String(intro).replace(/\s+/g, " ").slice(0, 70), domain: d.domain };
  }) }));
const total = BUILTINS.length + hubDaily.length + MICROSITES.length;
const indexHtml = renderHub({ site: SITE, adsense: ADSENSE, verifyMeta: VERIFY_META, total, builtinCats, dailyByCat, coreSlugs: [...CORE_SLUGS] });
writeFileSync("index.html", indexHtml);

// ── sitemap.xml ──
// 애드센스 집중 전략: 핵심 도구(CORE_SLUGS)만 sitemap에 포함. noindex 도구는 제외.
const urls = [];
urls.push(`  <url><loc>${SITE}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`);
for (const b of BUILTINS) if (CORE_SLUGS.has(b.slug)) urls.push(`  <url><loc>${SITE}/${b.slug}/</loc><changefreq>monthly</changefreq><priority>${b.prio}</priority></url>`);
for (const d of daily) if (CORE_SLUGS.has(d.slug) && !(ONSITE && isOffsite(d))) urls.push(`  <url><loc>${SITE}/${d.slug}/</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>`);
for (const m of MICROSITES) urls.push(`  <url><loc>${SITE}/${m.slug}/</loc><changefreq>monthly</changefreq><priority>0.6</priority></url>`);
for (const p of ["about.html", "privacy.html", "terms.html", "contact.html"]) urls.push(`  <url><loc>${SITE}/${p}</loc><priority>0.3</priority></url>`);
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
writeFileSync("sitemap.xml", sitemap);

// ── Phase2: apex 서빙 앱 rewrite(vercel.json 자동생성) — APEX_SERVED에 slug만 추가하면 됨 ──
const rewrites = [], headers = [];
for (const d of daily.filter(d => APEX_SERVED.has(d.slug))) {
  const base = d.live.replace(/\/$/, "");
  rewrites.push({ source: `/${d.slug}`, destination: `${base}/${d.slug}` });
  rewrites.push({ source: `/${d.slug}/:path*`, destination: `${base}/${d.slug}/:path*` });
  // canonical→apex (프록시 응답에 Link 헤더 — 앱 코드 무수정으로 vercel.app를 apex에 통합)
  headers.push({ source: `/${d.slug}`, headers: [{ key: "Link", value: `<${SITE}/${d.slug}/>; rel="canonical"` }] });
}
// buildCommand: Vercel의 네이티브 Git 연동 배포도 매번 이 스크립트를 돌려 산출물을 재생성하게 한다
// (GH Action 경로가 아니라 네이티브 경로로 배포돼도 stale/placeholder가 나가지 않도록). outputDirectory=루트.
// 병합(동일 기능 → 내장/자체 도구)·slug 변경(-x → 경로 이름)은 301로 잇는다.
const redirects = [];
for (const r of slugRedirects) {
  redirects.push({ source: `/${r.from}`, destination: r.to, permanent: true });
  redirects.push({ source: `/${r.from}/:path*`, destination: r.to, permanent: true });
}
// 빌드 입력(내부 메모가 담긴 원본 데이터·템플릿)은 공개 서빙하지 않는다 → 홈으로 돌림.
for (const p of ["/projects.json", "/slug-map.json", "/data/offsite-policy.json", "/templates/:path*"]) redirects.push({ source: p, destination: "/", permanent: false });
writeFileSync("vercel.json", JSON.stringify({ buildCommand: "node gen-pages.mjs", outputDirectory: ".", redirects, rewrites, headers }, null, 2) + "\n");

// ── 내장 9개 정적 페이지에 verification 메타 주입(멱등) ──
// 기존 google/naver 소유확인 메타는 항상 걷어낸 뒤(플레이스홀더 잔재 제거),
// 실제 코드가 있을 때만(VERIFY_META 비어있지 않을 때) 다시 주입한다.
const STALE_VERIFY = /\s*<meta name="(?:google|naver)-site-verification"[^>]*>/g;
let patched = 0;
for (const b of BUILTINS) {
  const f = `${b.slug}/index.html`;
  if (!existsSync(f)) continue;
  let h = readFileSync(f, "utf8");
  const before = h;

  // robots(멱등): 집중 색인 전략을 내장에도 적용. CORE만 색인, 나머지(master 신규 앱 포함)는 noindex.
  h = h.replace(/\s*<meta name="robots"[^>]*>/gi, "");
  const bRobots = CORE_SLUGS.has(b.slug)
    ? `<meta name="robots" content="index,follow,max-image-preview:large" />`
    : `<meta name="robots" content="noindex,follow" />`;
  if (/<meta name="viewport"[^>]*>/i.test(h)) h = h.replace(/(<meta name="viewport"[^>]*>)/i, `$1\n${bRobots}`);
  else h = h.replace(/<\/title>/i, `</title>\n${bRobots}`);

  // 테마 대응(멱등): 내가 CSS 변수로 테마화한 색인 대상(CORE) 내장에만 적용.
  // 단색 theme-color를 라이트/다크 쌍으로 정규화 + 홈 저장 테마 읽기(무쓰기) 동기화 스크립트.
  // master가 추가한 비색인 앱은 고유 디자인을 그대로 두기 위해 건드리지 않는다.
  h = h.replace(/\s*<!--theme-sync-->[\s\S]*?<!--\/theme-sync-->/i, "");
  if (CORE_SLUGS.has(b.slug)) {
    h = h.replace(/\s*<meta name="theme-color"[^>]*>/gi, "");
    const themeBlock = `<meta name="theme-color" content="#0a0a0a" media="(prefers-color-scheme: dark)" />
<meta name="theme-color" content="#f7f8fa" media="(prefers-color-scheme: light)" />
<!--theme-sync--><script>try{var t=localStorage.getItem('tec-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t);}catch(e){}</script><!--/theme-sync-->`;
    if (/<meta name="viewport"[^>]*>/i.test(h)) h = h.replace(/(<meta name="viewport"[^>]*>)/i, `$1\n${themeBlock}`);
    else h = h.replace(/<\/title>/i, `</title>\n${themeBlock}`);
  }

  h = h.replace(STALE_VERIFY, "");
  if (VERIFY_META) {
    if (h.includes('name="theme-color"')) {
      h = h.replace(/(<meta name="theme-color"[^>]*>)/, `$1\n${VERIFY_META}`);
    } else {
      h = h.replace(/<\/title>/, `</title>\n${VERIFY_META}`);
    }
  }

  // ── E-E-A-T/OG 주입(멱등): 기존 주입 블록은 항상 제거(정리), 추가는 색인 대상(CORE)에만 ──
  // master가 추가한 비색인 바이럴/뉴스 앱(고유 디자인·OG 보유)에는 편집·출처·OG를 덧대지 않는다.
  const dm = `${REVIEW_DATE}-01`;
  h = h.replace(/\s*<div class="eeat"[\s\S]*?<\/div>\s*(?=<footer)/i, "\n");
  h = h.replace(/\s*<!--og-eeat-->[\s\S]*?<!--\/og-eeat-->/i, "");
  h = h.replace(/\s*<script type="application\/ld\+json" data-eeat="1">[\s\S]*?<\/script>/i, "");

  if (CORE_SLUGS.has(b.slug)) {
    // 1) 편집·검토 + 공식 출처 가시 블록
    const bsrc = (BUILTIN_SOURCES[b.slug] || []).filter(s => s && s.label && /^https?:\/\//.test(s.url || ""));
    const bsrcHtml = bsrc.length
      ? `<p style="margin:7px 0 0;color:var(--x8b8f98,#8b8f98);font-size:12.5px;line-height:1.7">참고 자료: ${bsrc.map(s => `<a href="${s.url}" target="_blank" rel="noopener nofollow" style="color:var(--x7aa2ff,#7aa2ff);text-decoration:none">${esc(s.label)}</a>`).join(" · ")}</p>`
      : "";
    const eeat = `<div class="eeat" style="margin:22px 0 0;padding:13px 15px;background:var(--x101512,#101512);border:1px solid var(--x1e2a24,#1e2a24);border-radius:11px">
  <p style="margin:0;color:var(--xaeb6bf,#aeb6bf);font-size:13px">✍️ 작성·검토: <strong style="color:var(--xd6dbe2,#d6dbe2)">TomatoEggCat 편집팀</strong> · 콘텐츠 최종 점검 ${REVIEW_LABEL(REVIEW_DATE)} · 2026년 고시 요율·법령 기준</p>
  ${bsrcHtml}
</div>\n`;
    if (/<footer/i.test(h)) h = h.replace(/(?=<footer)/i, eeat);

    // 1.5) OG/Twitter 카드
    const ogImg = ogImageFor(b.slug);
    const ogBlock = `<!--og-eeat-->
<meta property="og:type" content="website" />
<meta property="og:site_name" content="TomatoEggCat" />
<meta property="og:title" content="${esc(b.name)} | TomatoEggCat" />
<meta property="og:description" content="${esc(b.desc)}" />
<meta property="og:url" content="${SITE}/${b.slug}/" />
<meta property="og:image" content="${ogImg}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(b.name)} | TomatoEggCat" />
<meta name="twitter:description" content="${esc(b.desc)}" />
<meta name="twitter:image" content="${ogImg}" />
<!--/og-eeat-->`;
    h = h.replace(/<\/head>/i, `${ogBlock}\n</head>`);

    // 2) JSON-LD(SoftwareApplication + publisher/dateModified)
    const appCat = ["salary", "dsr", "jeonse-loan", "yangdo", "refinance"].includes(b.slug) ? "FinanceApplication"
      : b.slug === "bmi" ? "HealthApplication" : "UtilitiesApplication";
    const ld = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: b.name, description: b.desc, applicationCategory: appCat,
      operatingSystem: "Web", offers: { "@type": "Offer", price: "0", priceCurrency: "KRW" },
      url: `${SITE}/${b.slug}/`, inLanguage: "ko-KR",
      datePublished: dm, dateModified: dm, author: PUBLISHER, publisher: PUBLISHER,
    }).replace(/</g, "\\u003c");
    h = h.replace(/<\/head>/i, `<script type="application/ld+json" data-eeat="1">${ld}</script>\n</head>`);
  }

  if (h !== before) { writeFileSync(f, h); patched++; }
}

// ── 고아/스테일 페이지 정리: 재생성 대상이 아닌 디렉터리(예: 옛 슬러그 orphan)에
//    남아 있는 placeholder(REPLACE_) 소유확인 메타를 전 슬러그 디렉터리에서 제거한다.
//    실제 코드가 든 메타(content!=REPLACE_)는 건드리지 않으므로 재생성된 페이지엔 무영향. ──
const PLACEHOLDER_VERIFY = /\s*<meta name="(?:google|naver)-site-verification" content="REPLACE_[^"]*"[^>]*>/g;
let swept = 0;
for (const entry of readdirSync(".", { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const f = `${entry.name}/index.html`;
  if (!existsSync(f)) continue;
  const h = readFileSync(f, "utf8");
  const cleaned = h.replace(PLACEHOLDER_VERIFY, "");
  if (cleaned !== h) { writeFileSync(f, cleaned); swept++; }
}

// ── 회귀 가드(경고성·비차단): 재생성/스윕 후에도 placeholder 잔재가 남았는지 전 페이지 스캔.
//    새 손수 페이지가 '광고 영역'을 넣거나 스윕이 놓친 케이스를 배포 로그에서 바로 드러낸다. ──
const JUNK = /REPLACE_(?:GOOGLE|NAVER)_CODE|광고 영역/;
let junkPages = 0;
const scanJunk = (f) => { if (existsSync(f) && JUNK.test(readFileSync(f, "utf8"))) { junkPages++; if (junkPages <= 8) console.warn(`  ⚠️ placeholder 잔재: ${f}`); } };
for (const entry of readdirSync(".", { withFileTypes: true })) { if (entry.isDirectory()) scanJunk(`${entry.name}/index.html`); }
scanJunk("index.html");
if (junkPages) console.warn(`⚠️ 경고: placeholder(REPLACE_/광고 영역) 잔재 ${junkPages}개 페이지 — 배포 전 확인 필요.`);

console.log(`placeholder-verify metas swept (all dirs): ${swept}`);
console.log(`landing pages: ${landingCount}`);
console.log(`removed stale slug dirs: ${removed}`);
console.log(`builtin pages patched(verify): ${patched}`);
console.log(`hub tools: ${total} (builtin ${BUILTINS.length} + daily ${hubDaily.length} + microsites ${MICROSITES.length}) [mode=${ONSITE ? "onsite" : "all"}, offsite landings ${daily.length - hubDaily.length}]`);
console.log(`excluded: ${excludedLog.length} · merged(301): ${mergedLog.length} · slug redirects(301): ${slugRedirects.length}`);
console.log(`sitemap urls: ${urls.length}`);
console.log(`skipped (no live): ${projects.length - daily.length}`);

// ── IndexNow 제출(--ping) ──
if (process.argv.includes("--ping")) {
  try {
    const key = readFileSync(".indexnow_key", "utf8").trim();
    const urlList = [`${SITE}/`, ...BUILTINS.map(b => `${SITE}/${b.slug}/`), ...hubDaily.map(d => `${SITE}/${d.slug}/`), ...MICROSITES.map(m => `${SITE}/${m.slug}/`)];
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ host: "tomatoeggcat.com", key, keyLocation: `${SITE}/${key}.txt`, urlList }),
    });
    console.log(`IndexNow: HTTP ${res.status} (${urlList.length} urls)`);
  } catch (e) { console.log("IndexNow ping failed:", e.message); }
}
