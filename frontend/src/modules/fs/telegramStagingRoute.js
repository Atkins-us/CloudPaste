/**
 * Telegram 挂载上传自动走 R2 中转（本地补丁，勿删）
 * - /telegram-1 -> /r2/tg-staging-1/<子路径> -> tg-transfer Worker 搬回 /telegram-1
 * - /telegram-2 -> /r2/tg-staging/<子路径>   -> 搬回 /telegram-2
 * - /telegram-3 -> /r2/tg-staging-3/<子路径> -> 搬回 /telegram-3
 * 补丁文件: patches/telegram-staging.patch（同步上游冲突时自动重打）
 */
import { normalizeFsPath } from "@/utils/fsPathUtils.js";

const TELEGRAM_STAGING_ROUTES = {
  "/telegram-1": "tg-staging-1",
  "/telegram-2": "tg-staging",
  "/telegram-3": "tg-staging-3",
};

export function resolveTelegramStagingRoute(path) {
  const normalized = normalizeFsPath(path);
  const segments = normalized.split("/").filter(Boolean);
  const mountRoot = segments.length ? `/${segments[0]}` : null;
  const stagingDir = mountRoot ? TELEGRAM_STAGING_ROUTES[mountRoot] : null;
  if (!stagingDir) return { path: normalized, staging: false };
  const subPath = segments.slice(1).join("/");
  return { path: `/r2/${stagingDir}${subPath ? `/${subPath}` : ""}`, staging: true };
}
