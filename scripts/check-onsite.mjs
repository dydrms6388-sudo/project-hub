// check-onsite.mjs — 애드센스 "이 도메인 콘텐츠" 정책 회귀 검사.
// 사용: node gen-pages.mjs && node scripts/check-onsite.mjs   (실패 시 exit 1)
// 검사 항목
//  1) 광고 스크립트가 있는 페이지 중 외부 *.vercel.app 으로 내보내는 링크가 있는 페이지 = 0
//  2) data/offsite-policy.json 의 제외 대상(live·slug·폴더)이 허브·사이트맵·생성 페이지에 없음
//  3) 허브(index.html)의 내부 링크가 전부 이 저장소 안의 파일·rewrite·redirect 로 해결됨
//  4) vercel.json 이 올바른 JSON 이고 redirect 목적지가 존재함
//  5) sitemap.xml 의 URL 이 전부 존재하고 noindex 가 아님
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const fails = [];
const fail = (m) => fails.push(m);
const read = (f) => readFileSync(f, "utf8");
const POLICY = JSON.parse(read("data/offsite-policy.json"));
const SKIP_DIRS = new Set([".git", "node_modules", "illusion-lab", ".github", "backup", "auth-hub", "auth-billing"]);

// 서빙되는 html 전부 수집
const htmlFiles = [];
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || (dir === "." && SKIP_DIRS.has(e.name))) continue;
    const p = dir === "." ? e.name : join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".html")) htmlFiles.push(p);
  }
};
walk(".");

let vercel;
try { vercel = JSON.parse(read("vercel.json")); } catch (e) { fail(`vercel.json 파싱 실패: ${e.message}`); vercel = {}; }
const redirectSrc = new Map((vercel.redirects || []).map(r => [r.source.replace(/\/:path\*$/, ""), r.destination]));
const rewriteSrc = new Set((vercel.rewrites || []).map(r => r.source.replace(/\/:path\*$/, "")));

// 경로가 이 배포에서 해결되는지(파일 존재 / rewrite / redirect)
const resolves = (path) => {
  const clean = path.split(/[?#]/)[0];
  if (clean === "/" ) return existsSync("index.html");
  const noSlash = clean.replace(/\/$/, "");
  if (rewriteSrc.has(noSlash) || redirectSrc.has(noSlash)) return true;
  const rel = decodeURIComponent(noSlash.replace(/^\//, ""));
  if (existsSync(rel) && statSync(rel).isFile()) return true;
  if (existsSync(`${rel}/index.html`)) return true;
  if (existsSync(`${rel}.html`)) return true;
  return false;
};

// 1) 광고 + 외부 vercel.app 링크 동시 존재 금지
let adPages = 0;
for (const f of htmlFiles) {
  const h = read(f);
  const hasAds = /pagead2\.googlesyndication\.com|class="adsbygoogle"/.test(h);
  if (!hasAds) continue;
  adPages++;
  const ext = h.match(/href="https?:\/\/[a-z0-9-]+\.vercel\.app[^"]*"/i);
  if (ext) fail(`[1] 광고 스크립트 + 외부 링크: ${f} → ${ext[0]}`);
}

// 2) 제외 대상 잔재
const hub = read("index.html"), sitemap = read("sitemap.xml");
for (const e of POLICY.exclude || []) {
  for (const f of ["index.html", "sitemap.xml"]) if (read(f).includes(e.live)) fail(`[2] 제외 live 가 ${f} 에 남음: ${e.live}`);
}
for (const f of htmlFiles) {
  const h = read(f);
  if (!h.includes('class="cat-note"')) continue; // 생성 랜딩만
  for (const e of POLICY.exclude || []) if (h.includes(`href="${e.live.replace(/&/g, "&amp;")}"`)) fail(`[2] 제외 대상으로 가는 랜딩: ${f}`);
}
for (const r of POLICY.removedFolders || []) {
  if (existsSync(r.path)) fail(`[2] 삭제 대상 폴더가 남아 있음: ${r.path}/`);
  if (hub.includes(`href="/${r.path}/`) || sitemap.includes(`/${r.path}/`)) fail(`[2] 삭제 폴더가 허브/사이트맵에 링크됨: ${r.path}`);
}

// 3) 허브 내부 링크
const hubLinks = [...hub.matchAll(/href="(\/[^"]*)"/g)].map(m => m[1]).filter(h => !h.startsWith("//"));
const unresolved = [...new Set(hubLinks)].filter(h => !resolves(h));
for (const u of unresolved) fail(`[3] 허브 링크가 해결되지 않음: ${u}`);
const hubExternal = [...hub.matchAll(/href="(https?:\/\/[a-z0-9-]+\.vercel\.app[^"]*)"/gi)].map(m => m[1]);
for (const u of hubExternal) fail(`[3] 허브에 외부 vercel.app 링크: ${u}`);

// 4) redirect 목적지
for (const [src, dest] of redirectSrc) if (!resolves(dest)) fail(`[4] redirect 목적지 없음: ${src} → ${dest}`);

// 5) sitemap
const smUrls = [...sitemap.matchAll(/<loc>https:\/\/tomatoeggcat\.com([^<]*)<\/loc>/g)].map(m => m[1] || "/");
for (const u of smUrls) {
  if (!resolves(u)) { fail(`[5] sitemap URL 이 없음: ${u}`); continue; }
  const f = u === "/" ? "index.html" : u.endsWith(".html") ? u.slice(1) : `${u.replace(/^\/|\/$/g, "")}/index.html`;
  if (existsSync(f) && /<meta name="robots" content="noindex/i.test(read(f))) fail(`[5] sitemap 에 noindex 페이지: ${u}`);
}

const hubCards = (hub.match(/class="tool[ "]/g) || []).length;
console.log(`html ${htmlFiles.length} · 광고 스크립트 페이지 ${adPages} · 허브 링크 ${new Set(hubLinks).size} · 허브 카드 ${hubCards} · sitemap ${smUrls.length} · redirects ${redirectSrc.size}`);
if (fails.length) {
  console.error(`\n❌ 실패 ${fails.length}건`);
  for (const m of fails.slice(0, 60)) console.error("  " + m);
  process.exit(1);
}
console.log("✅ check-onsite 통과");
