import * as fileService from "./fileService.js";

function normalizeListResponse(response, limit, offset) {
  const payload = response?.data ?? response?.files ?? response;
  const files = Array.isArray(payload?.files) ? payload.files : Array.isArray(payload) ? payload : [];
  const rawPagination = payload?.pagination;
  const pagination = rawPagination
    ? {
        total: rawPagination.total ?? files.length,
        limit: rawPagination.limit ?? limit,
        offset: rawPagination.offset ?? offset,
        hasMore: rawPagination.hasMore ?? rawPagination.has_more ?? false,
      }
    : { total: files.length, limit, offset, hasMore: false };
  return { files, pagination };
}

/**
 * 检查URL是否为文件分享代理URL
 * @param {string} url - 要检查的URL
 * @returns {{ isFileShare: boolean, type?: "preview"|"download", slug?: string, password?: string|null, accessToken?: string|null, mode?: "inline"|"attachment" }}
 */
function parseFileShareUrl(url) {
  if (!url) return { isFileShare: false };

  // Share 文本内容口：/api/share/content/:slug
  // 兼容：/api/share/content/:slug 以及 /api/share/content/:slug/:filename
  const contentMatch = url.match(/\/api\/share\/content\/([^/?#]+)(?:\/[^?]*)?/);
  if (contentMatch) {
    const slug = contentMatch[1];
    const urlObj = new URL(url, window.location.origin);
    const password = urlObj.searchParams.get("password");
    const accessToken = urlObj.searchParams.get("access_token");
    return {
      isFileShare: true,
      type: "preview",
      slug,
      password,
      accessToken,
      mode: "inline",
    };
  }

  // Share 本地代理入口：/api/s/:slug
  // 兼容：/api/s/:slug 以及 /api/s/:slug/:filename
  const legacyMatch = url.match(/\/api\/s\/([^/?#]+)(?:\/[^?]*)?/);
  if (legacyMatch) {
    const slug = legacyMatch[1];
    const urlObj = new URL(url, window.location.origin);
    const password = urlObj.searchParams.get("password");
    const accessToken = urlObj.searchParams.get("access_token");
    const down = urlObj.searchParams.get("down");
    const mode = urlObj.searchParams.get("mode") || "inline";
    const isDownload =
      (down && down !== "0" && down !== "false") ||
      mode === "attachment" ||
      mode === "download";

    return {
      isFileShare: true,
      type: isDownload ? "download" : "preview",
      slug,
      password,
      accessToken,
      mode: isDownload ? "attachment" : "inline",
    };
  }

  return { isFileShare: false };
}

const SHARE_ACCESS_TOKEN_RE = /^v1\.\d+\.[A-Za-z0-9_-]+$/;

export function isShareAccessToken(value) {
  return typeof value === "string" && SHARE_ACCESS_TOKEN_RE.test(value);
}

/**
 * 给同源分享直链附加后端签发的短期令牌（access_token），并剥掉任何 password 参数。
 * 明文分享密码永不进入 URL：新直链只带令牌，旧 ?password= 链接由后端兼容。
 */
function ensureAccessTokenInUrl(url, accessToken, file) {
  if (!url) return url || "";

  // 仅对 share 同源路由（/api/share/content/:slug 或 /api/s/:slug）处理，
  // 以及标记为 use_proxy 的文件，避免污染直链/CDN URL
  const shareInfo = parseFileShareUrl(url);
  const isProxy = shareInfo.isFileShare || file?.use_proxy;
  if (!isProxy) return url;

  try {
    const isAbsolute = /^https?:\/\//i.test(url);
    const parsed = new URL(url, window.location.origin);
    parsed.searchParams.delete("password");
    if (isShareAccessToken(accessToken) && !parsed.searchParams.get("access_token")) {
      parsed.searchParams.set("access_token", accessToken);
    }
    return isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url;
  }
}

function resolveAccessToken(file, options = {}) {
  const candidate =
    options.accessToken || options.token || file?.accessToken || file?.access_token || null;
  return isShareAccessToken(candidate) ? candidate : null;
}

export async function listSharedFiles(limit = 50, offset = 0, options = {}) {
  const response = await fileService.getFiles(limit, offset, options);
  if (!response?.success) {
    throw new Error(response?.message || "加载文件列表失败");
  }
  return normalizeListResponse(response, limit, offset);
}

export async function getSharedFileById(id, options = {}) {
  const response = await fileService.getFile(id, options);
  if (!response?.success) {
    throw new Error(response?.message || "获取文件详情失败");
  }
  return response.data;
}

export async function getSharedFileBySlug(slug) {
  const response = await fileService.getPublicFile(slug);
  if (!response?.success) {
    throw new Error(response?.message || "获取文件详情失败");
  }
  return response.data;
}

export function buildPreviewUrl(file, options = {}) {
  if (!file) return "";

  // 预览统一基于 Link JSON 的 previewUrl（已由后端决策为 inline 语义入口，
  // 受密码保护时后端已附加 access_token；这里只透传/补齐令牌，不拼明文密码）
  const url = file.previewUrl || "";
  if (!url) return "";

  return ensureAccessTokenInUrl(url, resolveAccessToken(file, options), file);
}

/**
 * 构建“内容访问” URL（用于文本类预览 / 编码检测）
 * - 语义：始终通过 share 内容路由 /api/share/content/:slug 访问（同源），避免直链 CORS
 * - 与 buildPreviewUrl 的区别：buildPreviewUrl 更偏向“外部预览入口”（新窗口/嵌入），这里专注于同源内容访问
 * @param {FileshareItem} file
 * @param {{ accessToken?: string }} [options] 后端签发的短期令牌（或放在 file.accessToken 上）
 * @returns {string}
 */
export function buildContentUrl(file, options = {}) {
  if (!file || !file.slug) return "";

  // 文本/编码检测专用同源内容口；带后端令牌，不带明文密码
  const url = `/api/share/content/${file.slug}`;
  return ensureAccessTokenInUrl(url, resolveAccessToken(file, options), file);
}

export function buildDownloadUrl(file, options = {}) {
  if (!file) return "";

  // 下载统一基于 Link JSON 的 downloadUrl（后端已附加 access_token 时直接透传）
  const url = file.downloadUrl || "";
  if (!url) return "";

  return ensureAccessTokenInUrl(url, resolveAccessToken(file, options), file);
}

export async function getOfficePreviewUrl(file, options = {}) {
  const preview = file?.previewSelection;

  // 未提供 previewSelection 或不支持预览时直接返回 null
  const providers = preview?.providers || {};
  if (!preview || !Object.keys(providers).length) {
    return null;
  }

  const returnAll = options.returnAll || false;

  if (!returnAll) {
    // 默认使用 providers 中的 microsoft 作为推荐入口
    return providers.microsoft || null;
  }

  // 返回所有可用的预览 URL（如果服务端提供了 providers）
  return {
    directUrl: buildPreviewUrl(file, options) || null,
    microsoft: providers.microsoft || "",
    google: providers.google || "",
  };
}

export function parseShareUrl(url) {
  return parseFileShareUrl(url);
}

export function addAccessTokenToUrl(url, accessToken) {
  if (!url) return url;
  return ensureAccessTokenInUrl(url, isShareAccessToken(accessToken) ? accessToken : null, { use_proxy: 1 });
}

/**
 * @deprecated 明文密码不再进入 URL。若传入的是后端令牌则按 access_token 附加；
 * 若传入明文密码则忽略（只剥掉 URL 中已有的 password 参数），避免密码进历史/日志。
 */
export function addPasswordToUrl(url, passwordOrToken) {
  if (!url) return url;
  return ensureAccessTokenInUrl(
    url,
    isShareAccessToken(passwordOrToken) ? passwordOrToken : null,
    { use_proxy: 1 },
  );
}

export function getFileErrorKey(statusCode) {
  switch (statusCode) {
    case 401:
      return "fileView.errors.unauthorized";
    case 403:
      return "fileView.errors.forbidden";
    case 404:
      return "fileView.errors.notFound";
    case 410:
      return "fileView.errors.forbidden";
    default:
      return "fileView.errors.serverError";
  }
}
