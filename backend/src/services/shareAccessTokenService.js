/**
 * 分享直链短期签名令牌
 *
 * 背景：旧直链把分享明文密码拼在 URL 查询串里（?password=...），
 * URL 会进入浏览器历史、代理/服务端日志与 Referer，等于把密码长期暴露。
 *
 * 方案：
 * - 后端在“已授权”的响应里（分享页密码验证通过 / 管理员详情 / 上传回执）
 *   给同源直链附加 ?access_token=v1.<exp>.<sig>，前端只透传该 URL，不再拼密码。
 * - sig = base64url(HMAC-SHA256(ENCRYPTION_SECRET,
 *     "cloudpaste:share-access:v1:<kind>:<slug>:<exp>:<passwordHash>"))
 *   绑定资源 kind(file|paste)+slug+过期时间+当前密码哈希：
 *   改密码/清除密码后旧令牌自动失效；令牌不能跨资源、跨类型复用。
 * - 密钥复用现有服务端 ENCRYPTION_SECRET（与 ProxySignatureService 同源），
 *   靠消息域前缀做用途隔离，不新增/硬编码任何密钥。
 * - 旧链接兼容：?password= 仍可访问（已发出的旧直链不失效），
 *   但新生成的直链不再包含明文密码。
 */
import { verifyPassword } from "../utils/crypto.js";

export const SHARE_ACCESS_TOKEN_PARAM = "access_token";
export const SHARE_ACCESS_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 天

const TOKEN_VERSION = "v1";

function base64UrlEncodeBytes(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hmacSha256Base64Url(secret, message) {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return base64UrlEncodeBytes(new Uint8Array(signature));
}

function tokenMessage({ kind, slug, expiresAtSeconds, passwordHash }) {
  return `cloudpaste:share-access:${TOKEN_VERSION}:${kind}:${slug}:${expiresAtSeconds}:${passwordHash}`;
}

function timingSafeEqual(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i += 1) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * 签发令牌。无密码资源不需要令牌，返回 null。
 * @returns {Promise<{token:string, expiresAt:string, expiresInSeconds:number}|null>}
 */
export async function mintShareAccessToken({ kind, slug, passwordHash, encryptionSecret, ttlSeconds = SHARE_ACCESS_TOKEN_TTL_SECONDS }) {
  if (!kind || !slug || !passwordHash || !encryptionSecret) return null;
  const expiresAtSeconds = Math.floor(Date.now() / 1000) + Math.max(60, Number(ttlSeconds) || SHARE_ACCESS_TOKEN_TTL_SECONDS);
  const sig = await hmacSha256Base64Url(
    encryptionSecret,
    tokenMessage({ kind, slug, expiresAtSeconds, passwordHash }),
  );
  return {
    token: `${TOKEN_VERSION}.${expiresAtSeconds}.${sig}`,
    expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
    expiresInSeconds: expiresAtSeconds - Math.floor(Date.now() / 1000),
  };
}

/**
 * 校验令牌。
 * @returns {Promise<{valid:boolean, reason:"ok"|"expired"|"invalid"|"malformed", expiresAt:string|null}>}
 */
export async function verifyShareAccessToken(token, { kind, slug, passwordHash, encryptionSecret }) {
  if (!token || typeof token !== "string") return { valid: false, reason: "malformed", expiresAt: null };
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) {
    return { valid: false, reason: "malformed", expiresAt: null };
  }
  const expiresAtSeconds = Number(parts[1]);
  if (!Number.isFinite(expiresAtSeconds) || expiresAtSeconds <= 0 || !parts[2]) {
    return { valid: false, reason: "malformed", expiresAt: null };
  }
  const expiresAt = new Date(expiresAtSeconds * 1000).toISOString();
  if (!passwordHash || !encryptionSecret) return { valid: false, reason: "invalid", expiresAt };

  const expected = await hmacSha256Base64Url(
    encryptionSecret,
    tokenMessage({ kind, slug, expiresAtSeconds, passwordHash }),
  );
  if (!timingSafeEqual(parts[2], expected)) {
    return { valid: false, reason: "invalid", expiresAt };
  }
  if (Math.floor(Date.now() / 1000) > expiresAtSeconds) {
    return { valid: false, reason: "expired", expiresAt };
  }
  return { valid: true, reason: "ok", expiresAt };
}

/** 是否为同源分享交付路由（只有这类 URL 才附加 access_token，避免污染存储直链签名） */
export function isShareDeliveryUrl(url) {
  if (!url || typeof url !== "string") return false;
  return /\/api\/(?:s|share\/content|raw)\/[^/?#]+/.test(url);
}

/**
 * 给直链附加 access_token，并剥掉任何已存在的 password 参数（防明文残留）。
 * 非分享交付路由（如存储/CDN 直链）原样返回，避免破坏其自身签名。
 */
export function appendShareAccessToken(url, token) {
  if (!url || !token || !isShareDeliveryUrl(url)) return url || null;
  try {
    const isAbsolute = /^https?:\/\//i.test(url);
    const parsed = new URL(url, "http://cloudpaste.local");
    parsed.searchParams.delete("password");
    parsed.searchParams.set(SHARE_ACCESS_TOKEN_PARAM, token);
    return isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}${SHARE_ACCESS_TOKEN_PARAM}=${encodeURIComponent(token)}`;
  }
}

/**
 * 统一分享访问鉴权：access_token 优先，旧 ?password= 兼容兜底。
 * @returns {Promise<{ok:true, via:"none"|"token"|"password"}|{ok:false,status:number,code:string,title:string,message:string}>}
 */
export async function authorizeShareAccess({ kind, slug, passwordHash, encryptionSecret, request }) {
  if (!passwordHash) return { ok: true, via: "none" };

  const url = new URL(request.url);
  const token = url.searchParams.get(SHARE_ACCESS_TOKEN_PARAM);
  const passwordParam = url.searchParams.get("password");

  let tokenFailure = null;
  if (token) {
    const result = await verifyShareAccessToken(token, { kind, slug, passwordHash, encryptionSecret });
    if (result.valid) return { ok: true, via: "token" };
    tokenFailure = result.reason;
  }

  if (passwordParam) {
    const valid = await verifyPassword(passwordParam, passwordHash);
    if (valid) return { ok: true, via: "password" };
    return {
      ok: false,
      status: 403,
      code: "SHARE_PASSWORD_INCORRECT",
      title: "密码不正确",
      message: "你输入的分享密码不正确，请核对后重试，或前往分享页重新输入密码。",
    };
  }

  if (tokenFailure === "expired") {
    return {
      ok: false,
      status: 401,
      code: "SHARE_TOKEN_EXPIRED",
      title: "直链已过期",
      message: "这条直链的访问令牌已过期。请前往分享页输入密码，重新获取新的直链。",
    };
  }
  if (tokenFailure) {
    return {
      ok: false,
      status: 403,
      code: "SHARE_TOKEN_INVALID",
      title: "直链无效",
      message: "这条直链的访问令牌无效（可能已被篡改，或分享密码已变更）。请前往分享页输入密码重新获取。",
    };
  }
  return {
    ok: false,
    status: 401,
    code: "SHARE_PASSWORD_REQUIRED",
    title: "需要密码",
    message: "这个分享受密码保护。请前往分享页输入密码后再预览或下载。",
  };
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 友好错误响应：浏览器直达（Accept: text/html）给友好页面，
 * API/fetch 请求给结构化 JSON（与全局错误格式一致：success/code/message）。
 */
export function shareAccessErrorResponse(request, { status = 403, code = "SHARE_ACCESS_DENIED", title = "无法访问", message = "无法访问这个分享。", slug = null, kind = "file" } = {}) {
  const accept = request?.headers?.get?.("accept") || "";
  const wantsHtml = accept.includes("text/html");
  const sharePagePath = slug ? (kind === "paste" ? `/paste/${encodeURIComponent(slug)}` : `/file/${encodeURIComponent(slug)}`) : null;

  if (!wantsHtml) {
    return new Response(
      JSON.stringify({
        success: false,
        code,
        message,
        data: {
          requiresPassword: code === "SHARE_PASSWORD_REQUIRED" || code === "SHARE_PASSWORD_INCORRECT",
          tokenExpired: code === "SHARE_TOKEN_EXPIRED",
          sharePagePath,
        },
      }),
      { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } },
    );
  }

  const button = sharePagePath
    ? `<a class="btn" href="${escapeHtml(sharePagePath)}">前往分享页</a>`
    : "";
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · CloudPaste</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#e2e8f0;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;padding:24px;box-sizing:border-box}
  .card{max-width:420px;width:100%;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:32px 28px;text-align:center}
  h1{font-size:20px;margin:0 0 12px}
  p{font-size:14px;line-height:1.7;color:#94a3b8;margin:0 0 24px}
  .btn{display:inline-block;background:#6366f1;color:#fff;text-decoration:none;padding:10px 22px;border-radius:10px;font-size:14px}
  .code{margin-top:18px;font-size:12px;color:#475569}
</style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
    ${button}
    <div class="code">${escapeHtml(code)}</div>
  </div>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
