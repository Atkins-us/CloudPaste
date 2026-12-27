import { ApiStatus } from "../../constants/index.js";
import { AppError } from "../../http/errors.js";
import { jsonOk } from "../../utils/common.js";
import { guardShareFile, getFileBySlug, getPublicFileInfo } from "../../services/fileService.js";
import { checkAndDeleteExpiredFile } from "../../services/fileViewService.js";
import { verifyPassword } from "../../utils/crypto.js";
import { useRepositories } from "../../utils/repositories.js";
import { getEncryptionSecret } from "../../utils/environmentUtils.js";
import { LinkService } from "../../storage/link/LinkService.js";

export const registerFilesPublicRoutes = (router) => {
  /**
   * 直链/url_proxy 模式的交付不经后端，无法在交付时计数；
   * 这类（无密码且无 max_views 的）分享在信息接口计一次，沿用旧统计口径。
   * 代理模式（含受限分享强制同源入口）不在此计数，预览/下载交付时各计一次，避免重复。
   */
  const countViewIfDirectLink = async (c, publicInfo) => {
    if (publicInfo?.linkType !== "direct" && publicInfo?.linkType !== "url_proxy") return publicInfo;
    try {
      const fileRepository = useRepositories(c).getFileRepository();
      await fileRepository.incrementViews(publicInfo.id);
      return { ...publicInfo, views: (Number(publicInfo.views) || 0) + 1 };
    } catch (e) {
      console.warn("直链分享访问计数失败（不影响本次访问）:", e?.message || e);
      return publicInfo;
    }
  };

  const getShareFileInfoHandler = async (c) => {
    const db = c.env.DB;
    const { slug } = c.req.param();
    const encryptionSecret = getEncryptionSecret(c);
    const requestUrl = new URL(c.req.url);

    const file = await getFileBySlug(db, slug);
    const requiresPassword = !!file.password;

    if (!requiresPassword) {
      // 信息接口默认不计数：访问次数在内容交付（预览/下载）时各计一次，
      // 避免打开分享页就消耗 max_views、且与预览/下载重复计数。
      // 例外：直链模式交付不经后端，由 countViewIfDirectLink 在此计一次。
      const { file: guardedFile, isExpired } = await guardShareFile(db, slug, encryptionSecret, { incrementViews: false });

      if (isExpired) {
        const repositoryFactory = useRepositories(c);
        await checkAndDeleteExpiredFile(db, guardedFile, encryptionSecret, repositoryFactory).catch(() => null);
        throw new AppError("这个分享已过期或已达到最大查看次数，链接已失效。如需继续访问，请联系分享者重新分享。", {
          status: ApiStatus.GONE,
          code: "SHARE_EXPIRED",
          expose: true,
        });
      }

      const repositoryFactory = useRepositories(c);
      const linkService = new LinkService(db, encryptionSecret, repositoryFactory);
      const link = await linkService.getShareExternalLink(guardedFile, null);
      const publicInfo = await getPublicFileInfo(db, guardedFile, requiresPassword, link, encryptionSecret, {
        baseOrigin: requestUrl.origin,
      });

      return jsonOk(c, await countViewIfDirectLink(c, publicInfo), "获取文件成功");
    }

    const repositoryFactory = useRepositories(c);
    const linkService = new LinkService(db, encryptionSecret, repositoryFactory);
    const link = await linkService.getShareExternalLink(file, null);
    const publicInfo = await getPublicFileInfo(db, file, true, link, encryptionSecret, {
      baseOrigin: requestUrl.origin,
    });
    return jsonOk(c, publicInfo, "获取文件成功");
  };

  const verifyShareFilePasswordHandler = async (c) => {
    const db = c.env.DB;
    const { slug } = c.req.param();
    const body = await c.req.json();
    const encryptionSecret = getEncryptionSecret(c);
    const requestUrl = new URL(c.req.url);

    if (!body.password) {
      throw new AppError("请输入分享密码后再验证。", {
        status: ApiStatus.BAD_REQUEST,
        code: "SHARE_PASSWORD_REQUIRED",
        expose: true,
      });
    }

    const file = await getFileBySlug(db, slug);
    if (!file.password) {
      const repositoryFactory = useRepositories(c);
      const linkService = new LinkService(db, encryptionSecret, repositoryFactory);
      const link = await linkService.getShareExternalLink(file, null);
      const publicInfo = await getPublicFileInfo(db, file, false, link, encryptionSecret, {
        baseOrigin: requestUrl.origin,
      });
      return jsonOk(c, await countViewIfDirectLink(c, publicInfo), "此文件不需要密码");
    }

    const passwordValid = await verifyPassword(body.password, file.password);
    if (!passwordValid) {
      throw new AppError("你输入的分享密码不正确，请核对后重试。", {
        status: ApiStatus.FORBIDDEN,
        code: "SHARE_PASSWORD_INCORRECT",
        expose: true,
      });
    }

    // 密码验证只校验不计数；计数在预览/下载交付时进行（各计一次）。
    // 返回的 previewUrl/downloadUrl 已带短期签名令牌，不再回传明文密码。
    const { file: guardedFile, isExpired } = await guardShareFile(db, slug, encryptionSecret, { incrementViews: false });

    if (isExpired) {
      const repositoryFactory = useRepositories(c);
      await checkAndDeleteExpiredFile(db, guardedFile, encryptionSecret, repositoryFactory).catch(() => null);
      throw new AppError("这个分享已过期或已达到最大查看次数，链接已失效。如需继续访问，请联系分享者重新分享。", {
        status: ApiStatus.GONE,
        code: "SHARE_EXPIRED",
        expose: true,
      });
    }

    const repositoryFactory = useRepositories(c);
    const linkService = new LinkService(db, encryptionSecret, repositoryFactory);
    const link = await linkService.getShareExternalLink(guardedFile, null);

    const publicInfo = await getPublicFileInfo(db, guardedFile, false, link, encryptionSecret, {
      baseOrigin: requestUrl.origin,
    });

    return jsonOk(c, await countViewIfDirectLink(c, publicInfo), "密码验证成功");
  };

  // Share 控制面（JSON）
  router.get("/api/share/get/:slug", getShareFileInfoHandler);

  // Share 密码验证
  router.post("/api/share/verify/:slug", verifyShareFilePasswordHandler);
};
