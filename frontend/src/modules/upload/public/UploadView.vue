<template>
  <div class="file-upload-container mx-auto px-3 sm:px-6 flex-1 flex flex-col pt-6 sm:pt-8 w-full max-w-full sm:max-w-6xl">
    <div class="header page-hero mb-4 border-b pb-2" :class="darkMode ? 'border-gray-700' : 'border-gray-200'">
      <h2 class="hero-title text-xl font-semibold">{{ t("file.uploadPageTitle") }}</h2>
    </div>

    <!-- 权限管理组件 -->
    <PermissionManager
      :dark-mode="darkMode"
      permission-type="file"
      :permission-required-text="$t('file.permissionRequired')"
      :login-auth-text="$t('file.loginOrAuth')"
      @permission-change="handlePermissionChange"
      @navigate-to-admin="navigateToAdmin"
    />

    <div class="main-content" v-if="hasPermission">
      <!-- 文件上传区域 -->
      <div class="card upload-card mb-6 p-4 sm:p-6">
        <UppyShareUploader
          :dark-mode="darkMode"
          :loading="loadingFiles || storageConfigsStore.isLoading"
          :is-admin="isAdmin"
          :storage-configs="storageConfigsStore.sortedConfigs"
          @upload-success="handleUploadSuccess"
          @upload-error="handleUploadError"
          @share-results="handleShareResults"
        />
      </div>

      <!-- 分享链接 -->
      <div v-if="shareResults.length" class="card share-card mb-6 p-4 sm:p-6">
        <div class="section-head flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-4">
          <h3 class="section-title text-lg font-medium" :class="darkMode ? 'text-gray-100' : 'text-gray-800'">{{ t("file.shareResultsTitle") }}</h3>
          <button
            type="button"
            class="clear-btn px-3 py-1.5 text-sm rounded-md border"
            :class="darkMode ? 'border-gray-600 text-gray-300 hover:bg-gray-700' : 'border-gray-300 text-gray-600 hover:bg-gray-100'"
            @click="clearShareResults"
          >
            {{ t("file.clearShareResults") }}
          </button>
        </div>

        <div :class="shareListContainerClass">
          <div
            v-for="item in shareResults"
            :key="item.id || item.slug || item.shareUrl"
            class="share-item rounded-md border px-3 py-2.5 flex flex-col gap-1.5"
            :class="darkMode ? 'border-gray-700 bg-gray-800/60' : 'border-gray-200 bg-white'"
          >
            <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <span class="share-name text-sm font-medium truncate" :class="darkMode ? 'text-gray-100' : 'text-gray-800'">{{ item.filename }}</span>
              <span v-if="item.storageLabel" class="storage-chip text-xs px-2 py-0.5 rounded-full" :class="darkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600'">
                {{ item.storageLabel }}
              </span>
            </div>

            <ShareLinkBox
              :dark-mode="darkMode"
              :label="t('file.sharePrimaryLinkLabel')"
              :share-link="item.shareUrl"
              :copy-tooltip="t('file.copyLink')"
              :copy-success-text="t('file.linkCopied')"
              :copy-failure-text="t('file.copyFailed')"
              :show-qr-button="true"
              :qr-tooltip="t('file.showQRCode')"
              :secondary-link="item.downloadUrl"
              :secondary-tooltip="t('file.copyDirectLink')"
              :secondary-success-text="t('file.directLinkCopied')"
              :secondary-failure-text="t('file.copyFailed')"
              :show-countdown="false"
              @show-qr-code="openShareQRCode"
              @status-message="handleShareBoxStatus"
            />
          </div>
        </div>
      </div>

      <!-- 最近上传记录 -->
      <div v-if="canLoadRecentFiles && (recentFiles.length > 0 || loadingFiles)" class="card recent-card p-4 sm:p-6">
        <div class="section-head flex justify-between items-center mb-4">
          <h3 class="section-title text-lg font-medium">{{ t("file.recentUploads") }}</h3>
          <span class="section-note text-sm" :class="darkMode ? 'text-gray-400' : 'text-gray-500'">{{ t("file.showingRecent") }}</span>
        </div>
        <FileList :dark-mode="darkMode" :files="recentFiles" :loading="loadingFiles" :user-type="isAdmin ? 'admin' : 'apikey'" @refresh="loadFiles" />
      </div>
    </div>

    <QRCodeModal :visible="showShareQrModal" :share-link="currentShareLink" @close="closeShareQRCode" @status-message="handleShareBoxStatus" />
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from "vue";
import { storeToRefs } from "pinia";
import UppyShareUploader from "@/modules/upload/public/components/UppyShareUploader.vue";
import FileList from "@/modules/upload/public/components/FileList.vue";
import PermissionManager from "@/components/common/PermissionManager.vue";
import ShareLinkBox from "@/components/common/ShareLinkBox.vue";
import QRCodeModal from "@/modules/paste/editor/components/QRCodeModal.vue";
import { useI18n } from "vue-i18n"; // 导入i18n
import { useAuthStore } from "@/stores/authStore.js";
import { useStorageConfigsStore } from "@/stores/storageConfigsStore.js";
import { useUploadService } from "@/modules/upload/services/uploadService.js";
import { useGlobalMessage } from "@/composables/core/useGlobalMessage.js";
import { useThemeMode } from "@/composables/core/useThemeMode.js";
import { createLogger } from "@/utils/logger.js";

const { t } = useI18n(); // 初始化i18n
const log = createLogger("UploadView");
const { getRecentFiles } = useUploadService();
const { showSuccess, showError, showWarning } = useGlobalMessage();

// 使用认证Store
const authStore = useAuthStore();
const { isAdmin, hasFileSharePermission, hasFileManagePermission } = storeToRefs(authStore);

const { isDarkMode: darkMode } = useThemeMode();

// 数据状态
const storageConfigsStore = useStorageConfigsStore();
const files = ref([]);
const loadingFiles = ref(false);
const shareResults = ref([]);
const shareResultsCacheKey = (item) => item?.id || item?.slug || item?.shareUrl || `${item?.filename || ""}-${item?.shareUrl || ""}`;
const shareListContainerClass = computed(() => {
  const base = "space-y-3";
  if (shareResults.value.length > 3) {
    return `${base} share-results-scroll`;
  }
  return base;
});
const showShareQrModal = ref(false);
const currentShareLink = ref("");

// 从Store获取权限状态的计算属性（文件上传 = FILE_SHARE）
const hasPermission = computed(() => hasFileSharePermission.value);
const canLoadRecentFiles = computed(() => hasFileManagePermission.value);

// 计算最近3条记录
const recentFiles = computed(() => {
  return files.value.slice(0, 3);
});

// 导航到管理页面
const navigateToAdmin = () => {
  import("@/router").then(({ routerUtils }) => {
    routerUtils.navigateTo("admin");
  });
};

// 权限变化处理 - 当权限状态改变时执行相应的业务逻辑
const handlePermissionChange = async (hasPermissionValue) => {
  if (hasPermissionValue) {
    const tasks = [loadStorageConfigs({ force: true })];
    if (canLoadRecentFiles.value) {
      tasks.push(loadFiles());
    } else {
      files.value = [];
    }
    await Promise.all(tasks);
  } else {
    files.value = [];
    shareResults.value = [];
  }
};

// 加载存储配置（默认抓取前100个即可覆盖常见场景）
const loadStorageConfigs = async (options = {}) => {
  if (!hasPermission.value) return;

  try {
    if (options.force) {
      await storageConfigsStore.refreshConfigs();
    } else {
      await storageConfigsStore.loadConfigs();
    }
  } catch (error) {
    log.error("加载存储配置失败:", error);
  }
};

// 加载已上传文件列表
const loadFiles = async () => {
  if (!hasPermission.value || !canLoadRecentFiles.value) {
    files.value = [];
    return;
  }

  loadingFiles.value = true;
  try {
    const list = await getRecentFiles(5);
    files.value = list;
  } catch (error) {
    log.error("加载文件列表失败:", error);
    showError(`${t("file.messages.getFileDetailFailed")}: ${error.message || t("file.messages.unknownError")}`);
  } finally {
    loadingFiles.value = false;
  }
};

// 最近上传刷新：预签名模式下 Uppy 的 complete 可能先于后端 commit
// 建档完成触发，此时立刻拉列表会拿到旧数据且之后无人再刷新，
// 表现为「上传成功后最近上传不自动刷新」。除立即刷新外再延迟补刷两次，
// 并在分享结果（commit 完成信号）到达时也刷新。
let recentRefreshTimers = [];
const scheduleRecentRefresh = () => {
  if (!canLoadRecentFiles.value) return;
  loadFiles();
  recentRefreshTimers.forEach((timer) => clearTimeout(timer));
  recentRefreshTimers = [800, 2500].map((delay) =>
    setTimeout(() => {
      if (canLoadRecentFiles.value) loadFiles();
    }, delay),
  );
};

// 处理上传成功事件
const handleUploadSuccess = (fileData) => {
  scheduleRecentRefresh();

  // Share 上传页的“预签名秒传/去重”：部分文件可能会被标记为 skipUpload=true（对象已存在，跳过 PUT）
  const files = Array.isArray(fileData)
    ? fileData
    : Array.isArray(fileData?.uploadResults)
      ? fileData.uploadResults
      : [];

  const successCount = files.length;
  const skippedUploadCount = files.filter((item) => item?.meta?.skipUpload === true).length;

  // 文案：单文件/多文件分别用已有 key，跳过上传则追加提示
  let message = successCount > 1 ? t("file.multipleUploadsSuccessful", { count: successCount }) : t("file.uploadSuccessful");
  if (skippedUploadCount > 0) {
    message += `（${t("file.skippedExistingUploads", { count: skippedUploadCount })}）`;
  }

  showSuccess(message);
};

const handleShareResults = (results = []) => {
  if (!Array.isArray(results) || !results.length) return;
  const map = new Map();
  shareResults.value.forEach((item) => {
    const key = shareResultsCacheKey(item);
    if (key) {
      map.set(key, item);
    }
  });
  results.forEach((item) => {
    if (!item || !item.shareUrl) return;
    const key = shareResultsCacheKey(item);
    if (key) {
      map.set(key, item);
    }
  });
  shareResults.value = Array.from(map.values());
  // 分享结果意味着后端已建档，此时刷新最近上传一定能拿到新记录
  scheduleRecentRefresh();
};

const clearShareResults = () => {
  shareResults.value = [];
};

const openShareQRCode = (link) => {
  if (!link) return;
  currentShareLink.value = link;
  showShareQrModal.value = true;
};

const closeShareQRCode = () => {
  showShareQrModal.value = false;
  currentShareLink.value = "";
};

const handleShareBoxStatus = (payload) => {
  if (!payload || !payload.message) return;
  if (payload.type === "success") {
    showSuccess(payload.message);
  } else if (payload.type === "warning") {
    showWarning(payload.message);
  } else {
    showError(payload.message);
  }
};

// 处理上传错误事件
const handleUploadError = (error) => {
  if (
    error &&
    error.message &&
    (error.message.includes("存储空间不足") ||
      error.message.includes("insufficient storage") ||
      error.message.includes("容量") ||
      error.message.includes("storage limit"))
  ) {
    showWarning(error.message);
  } else {
    showError(error.message || t("file.messages.unknownError"));
  }
};

// 初始化与后续权限变化均通过 PermissionManager 的 permission-change 事件驱动
</script>

<style scoped>
/* 大改版 B · 上传页：大标题层级 + 上传区突出 + 卡片层级。
   脚本逐字未动，模板仅加语义 class；只引用 --cp-* token；
   统一缓动 cubic-bezier(.22,1,.36,1)；边界一律过渡色、无硬分割线。 */
.file-upload-container{
  --b-ease:cubic-bezier(.22,1,.36,1);
  color:var(--cp-text);
  max-width:76rem;
  padding-top:clamp(1.75rem,5vw,3.5rem) !important;
  padding-bottom:clamp(2.5rem,6vw,4.5rem);
  animation:b-page-in .6s var(--b-ease) both;
}
@keyframes b-page-in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
/* 页头：去掉硬 border-b，改渐变光晕 + 渐变下划线淡出 */
.page-hero{position:relative;border-bottom:0 !important;padding-bottom:clamp(1.1rem,3vw,1.9rem) !important;margin-bottom:clamp(1.25rem,3.4vw,2.25rem) !important}
.page-hero::before{
  content:"";position:absolute;inset:-3.5rem -4rem auto;height:11rem;pointer-events:none;
  background:radial-gradient(34rem 10rem at 18% 30%,var(--cp-glow-a),transparent 65%),radial-gradient(26rem 9rem at 82% 10%,var(--cp-glow-b),transparent 65%);
  -webkit-mask-image:linear-gradient(180deg,#000,transparent);mask-image:linear-gradient(180deg,#000,transparent);
}
.page-hero::after{
  content:"";position:absolute;left:0;right:0;bottom:0;height:1px;pointer-events:none;
  background:linear-gradient(90deg,color-mix(in srgb,var(--cp-glow-b) 75%,transparent),color-mix(in srgb,var(--cp-border) 80%,transparent) 38%,transparent 92%);
}
.hero-title{
  position:relative;margin:0;
  font-size:clamp(2rem,5.2vw,3.1rem) !important;line-height:1.08;font-weight:800 !important;letter-spacing:-.035em;
  background:linear-gradient(92deg,var(--cp-text) 30%,color-mix(in srgb,var(--cp-text) 55%,var(--cp-glow-b)));
  -webkit-background-clip:text;background-clip:text;color:transparent;
}
.main-content{display:flex;flex-direction:column;gap:clamp(1.1rem,3vw,1.75rem)}
/* 通用卡：玻璃 + 渐变描边 + 大圆角 */
.card{
  position:relative;margin-bottom:0 !important;
  padding:clamp(1.15rem,3.4vw,2.1rem) !important;
  border:1px solid transparent;border-radius:var(--cp-radius-xl,30px);
  background:
    linear-gradient(168deg,color-mix(in srgb,var(--cp-surface) 94%,transparent),color-mix(in srgb,var(--cp-surface) 80%,transparent)) padding-box,
    linear-gradient(155deg,color-mix(in srgb,var(--cp-border) 92%,transparent),color-mix(in srgb,var(--cp-glow-b) 50%,transparent) 45%,color-mix(in srgb,var(--cp-border) 32%,transparent)) border-box;
  -webkit-backdrop-filter:blur(22px) saturate(1.55);backdrop-filter:blur(22px) saturate(1.55);
  box-shadow:var(--cp-elev-1),inset 0 1px 0 color-mix(in srgb,#fff 20%,transparent);
  transition:transform .5s var(--b-ease),box-shadow .5s var(--b-ease);
}
/* 上传区：全页视觉重心——更强描边、光晕、内边距 */
.upload-card{
  padding:clamp(1.35rem,4vw,2.6rem) !important;
  background:
    linear-gradient(168deg,color-mix(in srgb,var(--cp-surface) 96%,transparent),color-mix(in srgb,var(--cp-glow-a) 26%,var(--cp-surface))) padding-box,
    linear-gradient(140deg,color-mix(in srgb,var(--cp-glow-b) 85%,transparent),color-mix(in srgb,var(--cp-border) 85%,transparent) 42%,color-mix(in srgb,var(--cp-glow-c) 70%,transparent)) border-box;
  box-shadow:var(--cp-elev-2),0 24px 64px -28px color-mix(in srgb,var(--cp-glow-b) 65%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 24%,transparent);
}
.upload-card::before{
  content:"";position:absolute;inset:0 0 auto;height:130px;border-radius:inherit;pointer-events:none;
  background:linear-gradient(180deg,color-mix(in srgb,var(--cp-glow-a) 48%,transparent),transparent);
  -webkit-mask-image:linear-gradient(180deg,#000,transparent);mask-image:linear-gradient(180deg,#000,transparent);
}
.share-card,.recent-card{animation:b-card-in .55s var(--b-ease) both}
@keyframes b-card-in{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
.section-head{margin-bottom:1.15rem !important;gap:.75rem}
.section-title{
  margin:0;font-size:clamp(1.15rem,2.6vw,1.45rem) !important;font-weight:750 !important;letter-spacing:-.02em;color:var(--cp-text) !important;
  display:flex;align-items:center;gap:.65rem;
}
.section-title::before{content:"";width:4px;height:1.05em;border-radius:99px;background:var(--cp-brand-grad);flex:none}
.section-note{color:var(--cp-text-2) !important;font-size:.85rem}
.clear-btn{
  border:1px solid color-mix(in srgb,var(--cp-border) 85%,transparent) !important;border-radius:999px !important;
  padding:.5rem 1.05rem !important;background:var(--cp-glass,var(--cp-surface));color:var(--cp-text-2) !important;font-weight:600;
  cursor:pointer;transition:color .3s var(--b-ease),background-color .3s var(--b-ease),transform .3s var(--b-ease),border-color .3s var(--b-ease);
}
.clear-btn:hover{color:var(--cp-text) !important;background:color-mix(in srgb,var(--cp-glow-a) 38%,transparent);transform:translateY(-1px)}
.clear-btn:active{transform:scale(.97)}
/* 分享条目：内嵌玻璃行，hover 浮起 */
.share-item{
  padding:1rem 1.1rem !important;gap:.65rem !important;
  border:1px solid color-mix(in srgb,var(--cp-border) 78%,transparent) !important;
  border-radius:var(--cp-radius-lg,20px) !important;
  background:linear-gradient(165deg,color-mix(in srgb,var(--cp-glass,var(--cp-surface)) 88%,transparent),color-mix(in srgb,var(--cp-surface) 70%,transparent)) !important;
  box-shadow:inset 0 1px 0 color-mix(in srgb,#fff 16%,transparent);
  transition:transform .4s var(--b-ease),box-shadow .4s var(--b-ease),border-color .4s var(--b-ease);
}
.share-item:hover{transform:translateY(-2px);box-shadow:var(--cp-elev-1);border-color:color-mix(in srgb,var(--cp-glow-b) 55%,transparent) !important}
.share-name{font-size:.95rem !important;font-weight:650 !important;color:var(--cp-text) !important;min-width:0}
.storage-chip{
  flex:none;padding:.28rem .7rem !important;border-radius:999px !important;
  background:color-mix(in srgb,var(--cp-glow-a) 45%,transparent) !important;color:var(--cp-text-2) !important;
  border:1px solid color-mix(in srgb,var(--cp-border) 65%,transparent);font-weight:600;letter-spacing:.01em;
}
.share-results-scroll{max-height:26rem;overflow-y:auto;padding-right:.35rem;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--cp-text-2) 32%,transparent) transparent}
.share-results-scroll::-webkit-scrollbar{width:7px}
.share-results-scroll::-webkit-scrollbar-thumb{border-radius:99px;background:color-mix(in srgb,var(--cp-text-2) 28%,transparent)}
.share-results-scroll::-webkit-scrollbar-track{background:transparent}
/* 旧工具类兜底映射（条件类仍在模板中） */
.bg-white{background:var(--cp-surface)}
.bg-gray-700{background:var(--cp-track)}
.bg-gray-100{background:var(--cp-track)}
.border-gray-200,.border-gray-300,.border-gray-600,.border-gray-700{border-color:color-mix(in srgb,var(--cp-border) 80%,transparent)}
.text-gray-800,.text-gray-100{color:var(--cp-text)}
.text-gray-400,.text-gray-500{color:var(--cp-text-2)}
.rounded-md{border-radius:var(--cp-radius-lg,20px)}
.hover\:bg-gray-100:hover,.hover\:bg-gray-700:hover{background:color-mix(in srgb,var(--cp-glow-a) 38%,transparent)}
@media(max-width:640px){
  .file-upload-container{padding-top:1.4rem !important;padding-left:.65rem;padding-right:.65rem}
  .card{border-radius:var(--cp-radius-lg,24px)}
  .share-results-scroll{max-height:none;overflow-y:visible;padding-right:0}
  .section-head{align-items:flex-start}
}
@media(prefers-reduced-motion:reduce){
  .file-upload-container,.share-card,.recent-card{animation:none}
  .card,.share-item,.clear-btn{transition:none}
}
</style>
