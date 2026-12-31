/**
 * CORS 白名单中间件（纯逻辑 + Hono 适配，无框架依赖，便于单测）
 *
 * 策略：
 * - 仅反射白名单 Origin，并仅对白名单 Origin 带 credentials。
 * - 无 Origin（非浏览器客户端/同源服务端调用）或不在白名单：
 *   不反射、不带 credentials；请求本身照常处理（CORS 不是鉴权，
 *   浏览器会自行拦截跨域读取），预检则返回无 ACAO 的 204。
 * - WebDAV 路径（/dav）与根路径 OPTIONS 不走本中间件：
 *   WebDAV 客户端多为非浏览器 Basic 认证，由 webdavHeaders
 *   统一给出 Access-Control-Allow-Origin: *（无 credentials），
 *   与既有 WebDAVConfig 口径一致，不在此收紧以免破坏客户端。
 * - 可通过环境变量 CORS_ALLOWED_ORIGINS（逗号分隔的完整 Origin）
 *   追加合法前端域名，默认不配置即只有内置白名单。
 */

export const CORS_ALLOWED_ORIGINS = [
  "https://cloudpaste.20252023.xyz",
  "https://cloudpaste-frontend-4ts.pages.dev",
];

// 本地开发：前端 dev server / wrangler dev 常用 localhost 任意端口
const LOCALHOST_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

export const CORS_ALLOW_HEADERS = [
  "Content-Type",
  "Authorization",
  "Range",
  "X-API-KEY",
  "X-FS-Path-Token",
  "X-FS-Path-Tokens",
  "X-Custom-Auth-Key",
  "X-CloudPaste-Skip-Upload",
  "Depth",
  "Destination",
  "Overwrite",
  "If-Match",
  "If-None-Match",
  "If-Modified-Since",
  "If-Unmodified-Since",
  "Lock-Token",
  "Content-Range",
  "Content-Length",
  "X-Requested-With",
  // FS / Share 流式上传自定义头
  "X-FS-Filename",
  "X-FS-Options",
  "X-Share-Filename",
  "X-Share-Options",
];

export const CORS_ALLOW_METHODS = [
  "GET",
  "POST",
  "PUT",
  "DELETE",
  "OPTIONS",
  "PROPFIND",
  "PROPPATCH",
  "MKCOL",
  "COPY",
  "MOVE",
  "LOCK",
  "UNLOCK",
  "HEAD",
];

export const CORS_EXPOSE_HEADERS = [
  "ETag",
  "Content-Length",
  "Content-Disposition",
  "Content-Range",
  "Accept-Ranges",
  "X-Request-Id",
];

/**
 * 解析环境变量追加的 Origin 列表（完整 Origin，精确匹配）。
 * @param {string|string[]|undefined|null} raw
 * @returns {string[]}
 */
export function parseExtraAllowedOrigins(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(",");
  return list.map((s) => String(s).trim()).filter(Boolean);
}

/**
 * 判断 Origin 是否在白名单。
 * @param {string|null|undefined} origin 请求 Origin 头
 * @param {string[]} [extraAllowedOrigins] 环境变量追加列表
 * @returns {boolean}
 */
export function isAllowedCorsOrigin(origin, extraAllowedOrigins = []) {
  if (!origin || typeof origin !== "string") return false;
  if (CORS_ALLOWED_ORIGINS.includes(origin)) return true;
  if (extraAllowedOrigins.includes(origin)) return true;
  return LOCALHOST_ORIGIN_RE.test(origin);
}

/**
 * 计算应写入响应的 CORS 头（不含 Vary，调用方另行合并）。
 * 不允许/无 Origin 时返回空对象：不反射、不带 credentials。
 * @param {string|null|undefined} origin
 * @param {{extraAllowedOrigins?: string[], preflight?: boolean}} [options]
 * @returns {Record<string,string>}
 */
export function buildCorsHeaders(origin, { extraAllowedOrigins = [], preflight = false } = {}) {
  if (!isAllowedCorsOrigin(origin, extraAllowedOrigins)) return {};
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Expose-Headers": CORS_EXPOSE_HEADERS.join(", "),
  };
  if (preflight) {
    headers["Access-Control-Allow-Methods"] = CORS_ALLOW_METHODS.join(", ");
    headers["Access-Control-Allow-Headers"] = CORS_ALLOW_HEADERS.join(", ");
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

/**
 * Hono 中间件工厂。
 * @param {{webdavBasePath?: string}} [options]
 */
export function corsMiddleware({ webdavBasePath = "/dav" } = {}) {
  return async (c, next) => {
    const path = c.req.path;
    const isWebDAVPath = path === webdavBasePath || path.startsWith(webdavBasePath + "/");
    const isRootPath = path === "/";

    // WebDAV（含 OPTIONS 能力发现）与根路径 OPTIONS：交给 WebDAV 头逻辑
    if (isWebDAVPath || (c.req.method === "OPTIONS" && isRootPath)) {
      await next();
      return;
    }

    const origin = c.req.header("Origin") || null;
    const extraAllowedOrigins = parseExtraAllowedOrigins(c.env?.CORS_ALLOWED_ORIGINS);
    const isPreflight =
      c.req.method === "OPTIONS" && Boolean(c.req.header("Access-Control-Request-Method"));

    if (isPreflight) {
      const headers = buildCorsHeaders(origin, { extraAllowedOrigins, preflight: true });
      headers["Vary"] = "Origin, Access-Control-Request-Headers, Access-Control-Request-Method";
      return new Response(null, { status: 204, headers });
    }

    await next();

    const headers = buildCorsHeaders(origin, { extraAllowedOrigins });
    const responseHeaders = c.res.headers;
    for (const [key, value] of Object.entries(headers)) {
      responseHeaders.set(key, value);
    }
    if (origin) {
      const vary = responseHeaders.get("Vary");
      if (!vary) {
        responseHeaders.set("Vary", "Origin");
      } else if (!/(^|,)\s*Origin\s*(,|$)/i.test(vary)) {
        responseHeaders.set("Vary", `${vary}, Origin`);
      }
    }
  };
}
