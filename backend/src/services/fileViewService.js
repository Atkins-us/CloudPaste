/**
 * 文件查看服务层
 * 负责文件分享查看、下载、预览相关的业务逻辑
 */

import { ensureRepositoryFactory } from "../utils/repositories.js";
import { authorizeShareAccess, shareAccessErrorResponse } from "./shareAccessTokenService.js";
import { getEffectiveMimeType, getContentTypeAndDisposition } from "../utils/fileUtils.js";
import { getFileBySlug, isFileAccessible } from "./fileService.js";
import { ObjectStore } from "../storage/object/ObjectStore.js";
import { StorageStreaming, STREAMING_CHANNELS } from "../storage/streaming/index.js";
import { StorageFactory } from "../storage/factory/StorageFactory.js";
import { FILE_TYPES, UserType } from "../constants/index.js";

/**
 * 文件查看服务类
 */
export class FileViewService {
  /**
   * 构造函数
   * @param {D1Database} db - 数据库实例
   * @param {string} encryptionSecret - 加密密钥
   */
  constructor(db, encryptionSecret, repositoryFactory = null) {
    this.db = db;
    this.encryptionSecret = encryptionSecret;
    this.repositoryFactory = ensureRepositoryFactory(db, repositoryFactory);
  }

  /**
   * 检查并删除过期文件
   * @param {Object} file - 文件对象
   */
  async checkAndDeleteExpiredFile(file) {
    try {
      console.log(`开始删除过期文件: ${file.id}`);

      // 通过 ObjectStore 按存储路径删除对象
      //
      // 1) “上传即分享”（share upload / storage-first）：file_path 通常为空，这类过期应删除真实存储对象
      // 2) “从文件系统创建分享”（fs -> share）：file_path 有值，表示引用的是网盘里的真实文件
      //    这种场景下“分享过期”只应该删除分享记录，不应该删除真实网盘文件。
      const shouldDeleteStorageObject = !file.file_path;

      if (shouldDeleteStorageObject && file.storage_path && file.storage_config_id && file.storage_type) {
        try {
          const objectStore = new ObjectStore(this.db, this.encryptionSecret, this.repositoryFactory);
          await objectStore.deleteByStoragePath(file.storage_config_id, file.storage_path, { db: this.db });
          console.log(`已从存储删除文件: ${file.storage_path}`);
        } catch (e) {
        console.warn("删除存储对象失败（已忽略以完成记录删除）:", e?.message || e);
        }
      }

      // 从数据库删除文件记录
      const fileRepository = this.repositoryFactory.getFileRepository();
      await fileRepository.deleteFile(file.id);

      console.log(`已从数据库删除文件记录: ${file.id}`);
    } catch (error) {
      console.error(`删除过期文件失败 (${file.id}):`, error);
      throw error;
    }
  }

  /**
   * 处理文件下载请求
   * @param {string} slug - 文件slug
   * @param {Request} request - 原始请求
   * @param {boolean} forceDownload - 是否强制下载
   * @returns {Promise<Response>} 响应对象
   */
  async handleFileDownload(slug, request, forceDownload = false, options = {}) {
    try {
      // 查询文件详情
      let file;
      try {
        file = await getFileBySlug(this.db, slug, this.encryptionSecret);
      } catch (e) {
        if (e?.status === 404) {
          return shareAccessErrorResponse(request, {
            status: 404,
            code: "SHARE_NOT_FOUND",
            title: "文件不存在",
            message: "这个分享不存在或已被删除，请确认链接是否完整。",
            slug,
            kind: "file",
          });
        }
        throw e;
      }

      // 密码保护：短期签名令牌（access_token）优先，旧 ?password= 链接兼容
      const auth = await authorizeShareAccess({
        kind: "file",
        slug,
        passwordHash: file.password,
        encryptionSecret: this.encryptionSecret,
        request,
      });
      if (!auth.ok) {
        return shareAccessErrorResponse(request, { ...auth, slug, kind: "file" });
      }

      // 检查文件是否可访问（过期时间 / 最大访问次数）
      const accessCheck = await isFileAccessible(this.db, file, this.encryptionSecret);
      if (!accessCheck.accessible) {
        if (accessCheck.reason === "expired") {
          // 已达上限/已过期：清理分享记录后给友好提示
          await this.checkAndDeleteExpiredFile(file).catch((e) =>
            console.warn("清理过期分享失败（将继续返回过期提示）:", e?.message || e),
          );
          const reachedMaxViews =
            file.max_views !== null && file.max_views > 0 && file.views >= file.max_views;
          return shareAccessErrorResponse(request, {
            status: 410,
            code: "SHARE_EXPIRED",
            title: reachedMaxViews ? "已达到最大查看次数" : "文件已过期",
            message: reachedMaxViews
              ? "这个分享已达到最大查看次数，链接已失效。如需继续访问，请联系分享者重新分享。"
              : "这个分享已过期，链接已失效。如需继续访问，请联系分享者重新分享。",
            slug,
            kind: "file",
          });
        }
        return shareAccessErrorResponse(request, {
          status: 403,
          code: "SHARE_NOT_ACCESSIBLE",
          title: "文件不可访问",
          message: "这个分享当前不可访问，请稍后再试或联系分享者。",
          slug,
          kind: "file",
        });
      }

      // 检查文件存储信息
      if (!file.storage_config_id || !file.storage_path || !file.storage_type) {
        return shareAccessErrorResponse(request, {
          status: 404,
          code: "SHARE_STORAGE_INCOMPLETE",
          title: "文件不可用",
          message: "这个分享的文件数据不完整，暂时无法预览或下载，请联系分享者。",
          slug,
          kind: "file",
        });
      }

      const fileRecord = file;
      const useProxyFlag = fileRecord.use_proxy ?? 0;
      const forceProxy = options && options.forceProxy === true;

      // 文本类预览优先走本地代理，以避免直链 CORS 与内容类型差异
      const isInline = !forceDownload;
      const isTextLike =
        fileRecord.type === FILE_TYPES.TEXT ||
        (fileRecord.mimetype && fileRecord.mimetype.startsWith("text/"));

      // 抽取本地代理下载逻辑，便于在直链失败时复用
      // 使用 StorageStreaming 层统一处理
      const proxyDownload = async () => {
        const parseOwnerFromCreatedBy = (createdBy) => {
          const raw = typeof createdBy === "string" ? createdBy.trim() : "";
          if (!raw || raw === "anonymous") return null;
          if (raw.startsWith("apikey:")) {
            const id = raw.slice("apikey:".length).trim();
            if (!id) return null;
            return { ownerType: UserType.API_KEY, ownerId: id };
          }
          // 默认视为 admin 创建的分享
          return { ownerType: UserType.ADMIN, ownerId: raw };
        };

        const owner = parseOwnerFromCreatedBy(fileRecord.created_by);

        // 处理 Range 请求
        const rangeHeader = request.headers.get("Range");
        if (rangeHeader) {
          console.log(`分享下载 - 代理 Range 请求: ${rangeHeader}`);
        }

        // 使用 StorageStreaming 层统一处理内容访问
        const streaming = new StorageStreaming({
          mountManager: null, // 存储路径模式不需要 mountManager
          storageFactory: StorageFactory,
          encryptionSecret: this.encryptionSecret,
        });

        const response = await streaming.createResponse({
          path: fileRecord.storage_path,
          channel: STREAMING_CHANNELS.SHARE,
          storageConfigId: fileRecord.storage_config_id,
          rangeHeader,
          request,
          db: this.db,
          repositoryFactory: this.repositoryFactory,
          ...(owner ? owner : null),
        });

        // 基于文件记录重新计算 Content-Type / Content-Disposition，保持分享层一致性
        const { contentType: finalContentType, contentDisposition } = getContentTypeAndDisposition(
          fileRecord.filename,
          fileRecord.mimetype,
          { forceDownload }
        );

        // 更新响应头
        response.headers.set("Content-Type", finalContentType);
        response.headers.set("Content-Disposition", contentDisposition);

        // 设置CORS头部
        response.headers.set("Access-Control-Allow-Origin", "*");
        response.headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        response.headers.set("Access-Control-Allow-Headers", "Range, Content-Type");
        response.headers.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");

        return response;
      };

      let response;
      if (forceProxy || (isInline && isTextLike) || useProxyFlag === 1) {
        // forceProxy：share 的 /api/s 与 /api/share/content 永远同源代理
        // 文本类 inline 预览 / use_proxy=1：同样走本地代理
        response = await proxyDownload();
      } else {
        // use_proxy != 1 时，优先尝试直链：S3 custom_host 优先，其次驱动 DirectLink 能力（例如预签名 URL）
        let directUrl = null;
        try {
          const objectStore = new ObjectStore(this.db, this.encryptionSecret, this.repositoryFactory);
          const links = await objectStore.generateLinksByStoragePath(fileRecord.storage_config_id, fileRecord.storage_path, {
            forceDownload,
          });
          directUrl = links?.download?.url || links?.preview?.url || null;
        } catch (e) {
          console.error("生成存储直链失败:", e);
        }

        if (directUrl) {
          const redirectHeaders = new Headers();
          redirectHeaders.set("Location", directUrl);
          response = new Response(null, { status: 302, headers: redirectHeaders });
        } else {
          // 直链不可用时回退为本地代理访问，避免 501，保证“反代访问”场景下始终可用
          response = await proxyDownload();
        }
      }

      // 访问计数：预览与下载各计一次（内容交付成功才计）。
      // - 分享页信息/密码验证接口不再计数，避免“打开分享页+预览+下载”一次访问计 3 次；
      // - Range 续传（start>0 或后缀范围）与 HEAD 不重复计数，视频分段拉取只计首段；
      // - 计数后 views 恰好达到 max_views 时本次仍正常交付，下一次访问才拦截并清理。
      const rangeHeader = request.headers.get("Range") || "";
      const rangeMatch = /^bytes=(\d*)-/.exec(rangeHeader.trim());
      const isRangeContinuation = !!rangeMatch && rangeMatch[1] !== "0";
      const countable =
        request.method !== "HEAD" && !isRangeContinuation && response.status >= 200 && response.status < 400;
      if (countable) {
        try {
          const fileRepository = this.repositoryFactory.getFileRepository();
          await fileRepository.incrementViews(fileRecord.id);
        } catch (e) {
          console.warn("文件访问计数失败（不影响本次交付）:", e?.message || e);
        }
      }

      return response;
    } catch (error) {
      console.error("代理文件下载出错:", error);
      return shareAccessErrorResponse(request, {
        status: 500,
        code: "SHARE_DELIVERY_FAILED",
        title: "获取文件失败",
        message: "服务器处理这个分享时出错，请稍后再试。",
        slug,
        kind: "file",
      });
    }
  }
}

// 导出便捷函数供路由使用
export async function handleFileDownload(
  slug,
  db,
  encryptionSecret,
  request,
  forceDownload = false,
  repositoryFactory = null,
  options = {},
) {
  const service = new FileViewService(db, encryptionSecret, repositoryFactory);
  return service.handleFileDownload(slug, request, forceDownload, options);
}

export async function checkAndDeleteExpiredFile(db, file, encryptionSecret, repositoryFactory = null) {
  const service = new FileViewService(db, encryptionSecret, repositoryFactory);
  return await service.checkAndDeleteExpiredFile(file);
}
