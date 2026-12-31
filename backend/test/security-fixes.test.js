/**
 * 后端安全修复单测：proxy/link 鉴权、CORS 白名单、本周统计周桶
 * 运行：cd backend && node --test test/security-fixes.test.js
 * 仅依赖纯逻辑模块，不需要安装 hono 等依赖。
 */
import test from "node:test";
import assert from "node:assert/strict";

import { classifyProxyLinkPrincipal } from "../src/security/proxyLinkGuard.js";
import {
  isAllowedCorsOrigin,
  buildCorsHeaders,
  parseExtraAllowedOrigins,
  corsMiddleware,
} from "../src/http/middlewares/cors.js";
import { getShanghaiWeek, bucketWeeklyCounts, fillWeeklyBuckets } from "../src/utils/weeklyTrends.js";

// ---------- 1. /api/proxy/link 鉴权 ----------

test("proxy/link: ADMIN 放行", () => {
  const v = classifyProxyLinkPrincipal({ type: "admin", isAdmin: true, isAuthenticated: true, id: "a1" });
  assert.deepEqual(v, { allowed: true, userType: "admin" });
});

test("proxy/link: API_KEY 放行（专用 Key 反代）", () => {
  const v = classifyProxyLinkPrincipal({ type: "apiKey", isAdmin: false, isAuthenticated: true, id: "k1" });
  assert.deepEqual(v, { allowed: true, userType: "apiKey" });
});

test("proxy/link: 匿名拒绝 401", () => {
  const v = classifyProxyLinkPrincipal({ type: "anonymous", isAdmin: false, isAuthenticated: false, id: null });
  assert.equal(v.allowed, false);
  assert.equal(v.status, 401);
  assert.equal(v.code, "UNAUTHORIZED");
});

test("proxy/link: 无 principal / 未认证的伪 admin/apiKey 拒绝", () => {
  for (const p of [null, undefined, {}, { type: "admin", isAdmin: true, isAuthenticated: false }, { type: "apiKey", isAuthenticated: false }]) {
    assert.equal(classifyProxyLinkPrincipal(p).allowed, false, JSON.stringify(p));
  }
});

// ---------- 2. CORS 白名单 ----------

test("CORS: 白名单前端域名放行并带 credentials", () => {
  for (const origin of ["https://cloudpaste.20252023.xyz", "https://cloudpaste-frontend-4ts.pages.dev"]) {
    assert.equal(isAllowedCorsOrigin(origin), true, origin);
    const h = buildCorsHeaders(origin, { preflight: true });
    assert.equal(h["Access-Control-Allow-Origin"], origin);
    assert.equal(h["Access-Control-Allow-Credentials"], "true");
    assert.match(h["Access-Control-Allow-Headers"], /Authorization/);
  }
});

test("CORS: 非白名单 Origin 不反射、不带 credentials", () => {
  for (const origin of ["https://evil.example.com", "https://cloudpaste.20252023.xyz.evil.com", "http://cloudpaste.20252023.xyz", "null"]) {
    assert.equal(isAllowedCorsOrigin(origin), false, origin);
    assert.deepEqual(buildCorsHeaders(origin, { preflight: true }), {});
  }
});

test("CORS: 无 Origin 不反射", () => {
  assert.equal(isAllowedCorsOrigin(null), false);
  assert.equal(isAllowedCorsOrigin(undefined), false);
  assert.deepEqual(buildCorsHeaders(null), {});
});

test("CORS: localhost 开发域名保留", () => {
  assert.equal(isAllowedCorsOrigin("http://localhost:5173"), true);
  assert.equal(isAllowedCorsOrigin("http://127.0.0.1:8787"), true);
  assert.equal(isAllowedCorsOrigin("http://localhost.evil.com"), false);
});

test("CORS: 环境变量追加 Origin 精确匹配", () => {
  const extra = parseExtraAllowedOrigins("https://a.example.com, https://b.example.com");
  assert.deepEqual(extra, ["https://a.example.com", "https://b.example.com"]);
  assert.equal(isAllowedCorsOrigin("https://a.example.com", extra), true);
  assert.equal(isAllowedCorsOrigin("https://c.example.com", extra), false);
});

function fakeContext({ path = "/api/health", method = "GET", headers = {}, env = {} } = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    req: { path, method, header: (name) => lower[name.toLowerCase()] },
    env,
    res: { headers: new Headers() },
  };
}

test("CORS 中间件: 预检白名单返回 204 + ACAO，预检非白名单无 ACAO", async () => {
  const mw = corsMiddleware({ webdavBasePath: "/dav" });
  let nextCalled = false;
  const next = async () => { nextCalled = true; };

  const ok = await mw(fakeContext({
    method: "OPTIONS",
    headers: { Origin: "https://cloudpaste.20252023.xyz", "Access-Control-Request-Method": "POST" },
  }), next);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), "https://cloudpaste.20252023.xyz");
  assert.equal(ok.headers.get("Access-Control-Allow-Credentials"), "true");
  assert.equal(nextCalled, false);

  const bad = await mw(fakeContext({
    method: "OPTIONS",
    headers: { Origin: "https://evil.example.com", "Access-Control-Request-Method": "POST" },
  }), next);
  assert.equal(bad.status, 204);
  assert.equal(bad.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(bad.headers.get("Access-Control-Allow-Credentials"), null);
});

test("CORS 中间件: 实际请求仅白名单反射；WebDAV 路径跳过（保留其 * 头口径）", async () => {
  const mw = corsMiddleware({ webdavBasePath: "/dav" });

  const c1 = fakeContext({ headers: { Origin: "https://cloudpaste-frontend-4ts.pages.dev" } });
  await mw(c1, async () => {});
  assert.equal(c1.res.headers.get("Access-Control-Allow-Origin"), "https://cloudpaste-frontend-4ts.pages.dev");
  assert.equal(c1.res.headers.get("Access-Control-Allow-Credentials"), "true");

  const c2 = fakeContext({ headers: { Origin: "https://evil.example.com" } });
  await mw(c2, async () => {});
  assert.equal(c2.res.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(c2.res.headers.get("Access-Control-Allow-Credentials"), null);

  const c3 = fakeContext({ path: "/dav/file.txt", method: "PROPFIND", headers: { Origin: "https://evil.example.com" } });
  let davNext = false;
  await mw(c3, async () => { davNext = true; });
  assert.equal(davNext, true);
  assert.equal(c3.res.headers.get("Access-Control-Allow-Origin"), null); // 由 webdavHeaders 后续设置 *
});

// ---------- 4. 本周统计周桶 ----------

test("周桶: 周一 00:00 上海 = 周日 16:00 UTC（边界前一秒仍属上周）", () => {
  // 2026-12-27T15:59:59Z = 上海周日 23:59:59 → 本周为 12-21(周一) 至 12-27(周日)
  const before = getShanghaiWeek(new Date("2026-12-27T15:59:59.000Z"));
  assert.equal(before.startDate, "2026-12-21");
  assert.equal(before.endDate, "2026-12-27");

  // 2026-12-27T16:00:00Z = 上海周一 00:00 → 新一周 12-28 至 2027-01-03
  const at = getShanghaiWeek(new Date("2026-12-27T16:00:00.000Z"));
  assert.equal(at.startDate, "2026-12-28");
  assert.equal(at.endDate, "2027-01-03");
  assert.equal(at.startUtcISO, "2026-12-27T16:00:00.000Z");
  assert.equal(at.endUtcISO, "2027-01-03T16:00:00.000Z");
  assert.deepEqual(at.dates, [
    "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31",
    "2027-01-01", "2027-01-02", "2027-01-03",
  ]);
});

test("周桶: 上海周日中午仍属本周，周日 16:00 UTC 后进入下周", () => {
  const sunday = getShanghaiWeek(new Date("2027-01-03T04:00:00.000Z")); // 上海周日 12:00
  assert.equal(sunday.startDate, "2026-12-28");
  const next = getShanghaiWeek(new Date("2027-01-03T16:00:00.000Z")); // 上海下周一 00:00
  assert.equal(next.startDate, "2027-01-04");
});

test("周桶: 补齐 7 桶且顺序为周一至周日", () => {
  const week = getShanghaiWeek(new Date("2026-12-31T10:00:00.000Z")); // 上海周四 18:00
  const rows = [
    { date: "2026-12-28", count: 2 },
    { date: "2026-12-31", count: 3 },
    { date: "2026-12-20", count: 99 }, // 周外，忽略
  ];
  assert.deepEqual(bucketWeeklyCounts(rows, week.dates), [2, 0, 0, 3, 0, 0, 0]);
  assert.deepEqual(fillWeeklyBuckets(rows, week.dates)[6], { date: "2027-01-03", count: 0 });
});

test("周桶 SQL: date(created_at,'+8 hours') 分桶 + vfs 反连接防双计", async (t) => {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    t.skip("node:sqlite 不可用");
    return;
  }
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE pastes (id TEXT, created_at TEXT);
    CREATE TABLE files (id TEXT, storage_path TEXT, created_at TEXT);
    CREATE TABLE vfs_nodes (id TEXT, node_type TEXT, status TEXT, created_at TEXT);
  `);
  const ins = (sql, ...args) => db.prepare(sql).run(...args);
  // 周一 00:00 上海 = 2026-12-27T16:00Z，恰在边界 → 计入周一
  ins("INSERT INTO pastes VALUES ('p1','2026-12-27T16:00:00.000Z')");
  // 边界前 1 秒 → 上周日，不计入
  ins("INSERT INTO pastes VALUES ('p2','2026-12-27T15:59:59.000Z')");
  // CURRENT_TIMESTAMP 格式（UTC，空格分隔）上海周二
  ins("INSERT INTO pastes VALUES ('p3','2026-12-29 02:00:00')");
  // 存储配置上传到 Telegram：files 与 vfs_nodes 同一事件，只应计 1
  ins("INSERT INTO files VALUES ('f1','vfs:node1','2026-12-28T01:00:00.000Z')");
  ins("INSERT INTO vfs_nodes VALUES ('node1','file','active','2026-12-28T01:00:00.000Z')");
  // 挂载上传（只落 vfs_nodes）→ 计入
  ins("INSERT INTO vfs_nodes VALUES ('node2','file','active','2026-12-28T02:00:00.000Z')");
  // 目录节点与已删除节点不计
  ins("INSERT INTO vfs_nodes VALUES ('dir1','dir','active','2026-12-28T02:00:00.000Z')");
  ins("INSERT INTO vfs_nodes VALUES ('node3','file','deleted','2026-12-28T02:00:00.000Z')");

  const range = ["2026-12-28", "2027-01-03"];
  const pastes = db.prepare(
    `SELECT date(created_at, '+8 hours') AS date, COUNT(*) AS count FROM pastes
     WHERE date(created_at, '+8 hours') BETWEEN ? AND ?
     GROUP BY date(created_at, '+8 hours') ORDER BY date ASC`,
  ).all(...range);
  assert.deepEqual(pastes.map((r) => [r.date, r.count]), [["2026-12-28", 1], ["2026-12-29", 1]]);

  const files = db.prepare(
    `SELECT date(created_at, '+8 hours') AS date, COUNT(*) AS count FROM files
     WHERE date(created_at, '+8 hours') BETWEEN ? AND ?
     GROUP BY date(created_at, '+8 hours') ORDER BY date ASC`,
  ).all(...range);
  const vfs = db.prepare(
    `SELECT date(v.created_at, '+8 hours') AS date, COUNT(*) AS count FROM vfs_nodes v
     WHERE v.node_type = 'file' AND v.status = 'active'
       AND date(v.created_at, '+8 hours') BETWEEN ? AND ?
       AND NOT EXISTS (SELECT 1 FROM files f WHERE f.storage_path = 'vfs:' || v.id)
     GROUP BY date(v.created_at, '+8 hours') ORDER BY date ASC`,
  ).all(...range);
  // files 1（分享上传）+ vfs 1（挂载上传 node2；node1 被反连接排除）= 周一共 2
  assert.deepEqual(files.map((r) => [r.date, r.count]), [["2026-12-28", 1]]);
  assert.deepEqual(vfs.map((r) => [r.date, r.count]), [["2026-12-28", 1]]);
  db.close();
});
