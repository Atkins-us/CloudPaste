/**
 * 文件查看路由
 * 处理文件分享的查看、下载、预览功能
 *
 * 鉴权（短期签名令牌 access_token / 旧 ?password= 兼容）、过期与
 * 最大访问次数校验、访问计数、友好错误页统一在 FileViewService 内完成，
 * 路由层只负责区分预览/下载语义，避免两层重复校验口径不一致。
 */
import { Hono } from "hono";
import { getEncryptionSecret } from "../utils/environmentUtils.js";
import { handleFileDownload } from "../services/fileViewService.js";
import { useRepositories } from "../utils/repositories.js";

const app = new Hono();

async function handleShareDelivery(c, { forceDownload, forceProxy }) {
  const slug = c.req.param("slug");
  const db = c.env.DB;
  const encryptionSecret = getEncryptionSecret(c);
  const repositoryFactory = useRepositories(c);
  return handleFileDownload(slug, db, encryptionSecret, c.req.raw, forceDownload, repositoryFactory, {
    forceProxy: !!forceProxy,
  });
}

function isDownloadRequest(c) {
  const url = new URL(c.req.url);
  const down = url.searchParams.get("down");
  const legacyMode = url.searchParams.get("mode");
  return (
    (down && down !== "0" && down !== "false") ||
    legacyMode === "attachment" ||
    legacyMode === "download"
  );
}

// Share 本地代理入口 /api/s/:slug（等价 FS 的 /api/p）
// - 永远同源本地流式 200，不做直链/Worker 决策
// - down=true/1 表示下载语义，否则为预览语义
app.get("/api/s/:slug", async (c) => {
  return handleShareDelivery(c, { forceDownload: isDownloadRequest(c), forceProxy: true });
});

// Share 本地代理入口
// - 例如：/api/s/:slug/:filename
// - filename 仅用于展示/识别类型，不参与文件定位
app.get("/api/s/:slug/:filename", async (c) => {
  return handleShareDelivery(c, { forceDownload: isDownloadRequest(c), forceProxy: true });
});

// Share 文本/编码检测专用同源内容口（共用）
app.get("/api/share/content/:slug", async (c) => {
  return handleShareDelivery(c, { forceDownload: false, forceProxy: true });
});

// Share 文本/编码检测专用同源内容口
app.get("/api/share/content/:slug/:filename", async (c) => {
  return handleShareDelivery(c, { forceDownload: false, forceProxy: true });
});

export default app;
