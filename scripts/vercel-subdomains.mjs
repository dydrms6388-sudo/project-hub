// vercel-subdomains.mjs — 외부 앱(*.vercel.app)에 <sub>.tomatoeggcat.com 서브도메인을 붙이고,
// 연결이 확인되면 vercel.app 주소를 서브도메인으로 308 리다이렉트한다.
//
// 실행: GitHub Actions(.github/workflows/subdomains.yml)에서만. 로컬 실행 시에도 같은 env 필요.
//   VERCEL_TOKEN  (필수)  Vercel 토큰 — 저장소 Secrets 에서 주입, 로그에 출력하지 않음
//   VERCEL_ORG_ID (선택)  team_ 으로 시작하면 팀 범위(teamId)로 호출
//   BATCH         (선택)  이번 실행에서 처리할 호스트 수(기본 40) — Vercel 도메인 추가 레이트리밋 대비
//   DRY_RUN=1     (선택)  API 를 바꾸지 않고 계획만 출력
//
// 전제: Cloudflare DNS 에 와일드카드 CNAME  *  →  cname.vercel-dns.com  (프록시 꺼짐/DNS only)
//
// 입력: data/subdomain-map.json (gen-pages.mjs 가 관리: vercel.app 호스트 → 서브도메인 이름)
// 출력: data/subdomain-status.json (호스트별 state: active | pending | no_project | error)
//       → gen-pages.mjs 가 state=active 인 앱만 링크를 서브도메인으로 바꾼다.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const TOKEN = process.env.VERCEL_TOKEN;
if (!TOKEN) { console.error("VERCEL_TOKEN 이 없습니다."); process.exit(1); }
const ORG = process.env.VERCEL_ORG_ID || "";
const TEAM_Q = ORG.startsWith("team_") ? `teamId=${encodeURIComponent(ORG)}` : "";
const BATCH = Number(process.env.BATCH || 40);
const DRY = process.env.DRY_RUN === "1";
const SITE_HOST = "tomatoeggcat.com";
const MAP = JSON.parse(readFileSync("data/subdomain-map.json", "utf8"));
const STATUS_FILE = "data/subdomain-status.json";
const status = existsSync(STATUS_FILE) ? JSON.parse(readFileSync(STATUS_FILE, "utf8")) : {};
// apex rewrite 로 서빙되는 앱은 vercel.app 을 리다이렉트하면 프록시가 깨지므로 건드리지 않는다.
const APEX = new Set(existsSync("apex-served.json") ? JSON.parse(readFileSync("apex-served.json", "utf8")) : []);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function api(method, path, body) {
  const url = `https://api.vercel.com${path}${path.includes("?") ? "&" : "?"}${TEAM_Q}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const reset = Number(res.headers.get("x-ratelimit-reset") || 0) * 1000 - Date.now();
      const wait = Math.min(Math.max(reset, 5000), 60000);
      if (attempt === 2) return { status: 429, json: { error: { code: "rate_limited" } } };
      console.log(`  레이트리밋 — ${Math.round(wait / 1000)}초 대기`);
      await sleep(wait); continue;
    }
    let json = {}; try { json = await res.json(); } catch {}
    return { status: res.status, json };
  }
}

// 1) 전체 프로젝트 → 호스트 매핑 (프로젝트 이름.vercel.app + 프로덕션 alias)
async function loadProjects() {
  const byHost = new Map();
  let until = "";
  for (let page = 0; page < 50; page++) {
    const r = await api("GET", `/v9/projects?limit=100${until ? `&until=${until}` : ""}`);
    if (r.status !== 200) throw new Error(`프로젝트 목록 실패 HTTP ${r.status}: ${r.json?.error?.message || ""}`);
    for (const p of r.json.projects || []) {
      byHost.set(`${p.name}.vercel.app`.toLowerCase(), p);
      for (const a of p.targets?.production?.alias || []) byHost.set(String(a).toLowerCase(), p);
      for (const a of p.alias || []) if (a?.domain) byHost.set(String(a.domain).toLowerCase(), p);
    }
    until = r.json.pagination?.next;
    if (!until) break;
  }
  return byHost;
}

const now = () => new Date().toISOString();
async function main() {
  const byHost = await loadProjects();
  console.log(`Vercel 프로젝트 매핑: 호스트 ${byHost.size}개`);
  const todo = Object.entries(MAP).filter(([h]) => status[h]?.state !== "active" && !APEX.has(h.replace(/\.vercel\.app$/, "")));
  console.log(`대상 ${Object.keys(MAP).length} · 완료 ${Object.keys(MAP).length - todo.length} · 이번 실행 ${Math.min(BATCH, todo.length)}${DRY ? " (DRY RUN)" : ""}`);
  let changed = 0, rateLimited = false;
  for (const [host, sub] of todo.slice(0, BATCH)) {
    const domain = `${sub}.${SITE_HOST}`;
    const p = byHost.get(host);
    if (!p) { status[host] = { sub, state: "no_project", msg: "이 토큰 범위에서 프로젝트를 찾지 못함", at: now() }; changed++; console.log(`✗ ${host}: 프로젝트 없음`); continue; }
    console.log(`→ ${host} (${p.name}) ⇒ ${domain}`);
    if (DRY) continue;

    // 2) 서브도메인 추가 (이미 있으면 통과)
    let add = await api("POST", `/v10/projects/${p.id}/domains`, { name: domain });
    if (add.status === 429) { rateLimited = true; console.log("  레이트리밋 — 다음 실행에서 이어서 진행"); break; }
    const code = add.json?.error?.code || "";
    if (add.status >= 400 && !/already|exists/i.test(code)) {
      status[host] = { sub, project: p.name, state: "error", msg: `도메인 추가 실패: ${code || add.status}`, at: now() }; changed++; continue;
    }

    // 3) 검증·DNS 확인
    const info = await api("GET", `/v9/projects/${p.id}/domains/${domain}`);
    const cfg = await api("GET", `/v6/domains/${domain}/config`);
    const verified = info.json?.verified === true;
    const misconfigured = cfg.json?.misconfigured !== false;
    if (!verified || misconfigured) {
      status[host] = { sub, project: p.name, state: "pending", msg: !verified ? "도메인 소유 확인 대기" : "DNS 미설정(와일드카드 CNAME 확인)", at: now() }; changed++;
      console.log(`  대기: ${status[host].msg}`); continue;
    }

    // 4) vercel.app 주소 → 서브도메인 308 (연결 확인된 뒤에만)
    let redirect = "skip";
    const r = await api("PATCH", `/v9/projects/${p.id}/domains/${host}`, { redirect: domain, redirectStatusCode: 308 });
    redirect = r.status < 300 ? "ok" : `fail:${r.json?.error?.code || r.status}`;
    status[host] = { sub, project: p.name, state: "active", redirect, at: now() }; changed++;
    console.log(`  ✓ 연결됨 · vercel.app 리다이렉트 ${redirect}`);
    await sleep(1500);
  }
  const sorted = Object.fromEntries(Object.entries(status).sort(([a], [b]) => a.localeCompare(b)));
  if (!DRY) writeFileSync(STATUS_FILE, JSON.stringify(sorted, null, 2) + "\n");
  const counts = {}; for (const v of Object.values(sorted)) counts[v.state] = (counts[v.state] || 0) + 1;
  console.log(`\n상태: ${JSON.stringify(counts)} · 이번 변경 ${changed}${rateLimited ? " · 레이트리밋으로 중단" : ""}`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) writeFileSync(summary, `### 서브도메인 연결\n\n상태: \`${JSON.stringify(counts)}\` · 이번 변경 ${changed}${rateLimited ? " · 레이트리밋으로 중단(다음 실행에서 이어짐)" : ""}\n`, { flag: "a" });
}
main().catch(e => { console.error(e.message); process.exit(1); });
