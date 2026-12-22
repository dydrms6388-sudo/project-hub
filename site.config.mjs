// 검색엔진 소유확인(verification) 코드 — 단일 주입 지점.
// 콘솔에서 받은 코드로 아래 값을 교체한 뒤 `node gen-pages.mjs` 재실행 → 전 페이지 <head>에 반영.
// (환경변수 GOOGLE_SITE_VERIFICATION / NAVER_SITE_VERIFICATION 로도 주입 가능)
export const GOOGLE_SITE_VERIFICATION = process.env.GOOGLE_SITE_VERIFICATION || "REPLACE_GOOGLE_CODE";
export const NAVER_SITE_VERIFICATION = process.env.NAVER_SITE_VERIFICATION || "REPLACE_NAVER_CODE";
export const SITE = "https://tomatoeggcat.com";
// 허브 노출 모드 — "onsite": 이 도메인에서 실제로 동작하는 도구만 허브·사이트맵·광고 대상.
//   외부(*.vercel.app) 앱 랜딩은 생성하되 noindex + 광고 스크립트 없음 + 허브/관련도구 비노출.
// "all": 예전처럼 전체 노출(되돌리기용). 환경변수 HUB_MODE 로도 지정 가능.
export const HUB_MODE = process.env.HUB_MODE || "onsite";
