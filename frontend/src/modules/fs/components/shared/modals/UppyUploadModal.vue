<template>
  <div v-if="isOpen" class="cp-upload-overlay fixed inset-0 z-[160] overflow-auto flex items-end sm:items-center justify-center p-0 sm:p-4">
    <div
      class="cp-upload-panel relative w-full max-w-full sm:max-w-3xl lg:max-w-5xl h-auto max-h-[92dvh] sm:max-h-[88vh] flex flex-col"
    >
      <!-- 弹窗标题栏 -->
      <div class="p-4 flex justify-between items-center border-b" :class="darkMode ? 'border-gray-700' : 'border-gray-200'">
        <h3 class="text-lg font-semibold" :class="darkMode ? 'text-gray-100' : 'text-gray-900'">{{ t("mount.uppy.title") }}</h3>
        <button
          @click="closeModal"
          class="p-1 rounded-full transition-colors"
          :class="darkMode ? 'hover:bg-gray-700 text-gray-400 hover:text-gray-200' : 'hover:bg-gray-200 text-gray-500 hover:text-gray-700'"
        >
          <IconClose size="lg" aria-hidden="true" />
        </button>
      </div>

      <!-- 弹窗内容区 -->
      <div class="flex-1 p-4 overflow-y-auto">
        <!-- 上传模式选择 -->
        <UploadModeSelector
          v-model="uploadMethod"
          :modes="uploadModes"
          :title="t('mount.uppy.uploadMethod')"
          :dark-mode="darkMode"
          :disabled="isUploading"
        />

        <!-- 高级功能 -->
        <AdvancedPluginsPanel
          :plugins="mediaPlugins"
          :enabled-count="enabledPluginsCount"
          :title="t('mount.uppy.advancedFeatures')"
          :enabled-count-template="t('mount.uppy.enabledCount', { count: '{count}' })"
          :dark-mode="darkMode"
          @toggle-plugin="togglePlugin"
        />

        <!-- Uppy Dashboard 容器 -->
        <UppyDashboardContainer
          ref="uppyContainerRef"
          container-id="uppy-dashboard"
          :dark-mode="darkMode"
          :show-paste-hint="true"
          :paste-hint-prefix="t('mount.uppy.pasteSupport')"
          :paste-key="t('mount.uppy.pasteKey')"
          :paste-hint-suffix="t('mount.uppy.pasteHint')"
        />

        <!-- Drive 大文件 R2 分段中转进度 -->
        <div
          v-if="driveRelay"
          class="mt-3 rounded-md border p-3 text-sm"
          :class="darkMode ? 'border-gray-700 text-gray-200' : 'border-gray-200 text-gray-700'"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-medium break-all">{{ driveRelay.name }}</span>
            <span>{{ driveRelayPhaseText }}</span>
          </div>
          <div class="mt-2 h-2 rounded-full overflow-hidden" :class="darkMode ? 'bg-gray-700' : 'bg-gray-200'">
            <div class="h-full bg-blue-600 transition-all" :style="{ width: driveRelayPercent + '%' }"></div>
          </div>
          <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span>
              段 {{ Math.min(driveRelay.seg || 0, driveRelay.segCount || 0) }}/{{ driveRelay.segCount || "-" }}
              · 已搬运 {{ driveRelay.consumedSegs || 0 }} 段
              · {{ formatMB(driveRelay.offset) }} / {{ formatMB(driveRelay.size) }}
              <template v-if="driveRelay.phase === 'uploading'">· 本段 {{ driveRelay.segPercent || 0 }}%</template>
            </span>
            <button
              v-if="driveRelay.error && !isUploading"
              @click="retryDriveRelay"
              class="px-3 py-1 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            >
              重试中转
            </button>
          </div>
          <p v-if="driveRelay.error" class="mt-2 text-red-500 break-all">{{ driveRelay.error }}</p>
        </div>
        <p v-if="errorMessage" class="mt-3 text-sm text-red-500 break-all">{{ errorMessage }}</p>
      </div>

      <!-- 底部操作栏 -->
      <div class="p-4 border-t" :class="darkMode ? 'border-gray-700 bg-gray-800/50' : 'border-gray-200 bg-gray-50/50'">
        <div class="flex justify-between items-center">
          <div class="flex items-center space-x-4">
            <div class="flex items-center space-x-2">
              <IconFolder size="sm" :class="darkMode ? 'text-gray-400' : 'text-gray-500'" aria-hidden="true" />
              <span class="text-sm" :class="darkMode ? 'text-gray-400' : 'text-gray-500'"> {{ t("mount.uppy.targetPath") }} {{ currentPath }} </span>
            </div>
          </div>

          <div class="flex items-center space-x-2">
            <!-- 开始上传按钮 -->
            <button
              v-if="canStartUpload"
              @click="startUpload"
              :disabled="isUploading"
              class="px-4 py-2 text-sm font-medium rounded-md transition-colors flex items-center space-x-2 disabled:opacity-50"
              :class="darkMode ? 'bg-blue-600 hover:bg-blue-700 text-white' : 'bg-blue-600 hover:bg-blue-700 text-white'"
            >
              <IconRefresh v-if="isUploading" size="sm" class="animate-spin" aria-hidden="true" />
              <IconUpload v-else size="sm" aria-hidden="true" />
              <span>{{ isUploading ? t("mount.uppy.uploading") : t("mount.uppy.startUpload") }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 多个上传选择对话框 -->
    <Teleport to="body">
      <SelectUploadDialog
        v-if="showSelectUploadDialog"
        :is-open="showSelectUploadDialog"
        :file="selectUploadData.file"
        :uploads="selectUploadData.uploads"
        :show-match-score="selectUploadData.showMatchScore"
        :dark-mode="darkMode"
        @select="handleUploadSelect"
        @cancel="handleUploadSelectCancel"
        @close="showSelectUploadDialog = false"
      />
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import { IconClose, IconFolder, IconRefresh, IconUpload } from "@/components/icons";
import { createLogger } from "@/utils/logger.js";

import Dashboard from "@uppy/dashboard";

// 导入Uppy样式
import "@uppy/core/dist/style.min.css";
import "@uppy/dashboard/dist/style.min.css";
import "@uppy/webcam/dist/style.min.css";
import "@uppy/screen-capture/dist/style.min.css";
import "@uppy/audio/dist/style.min.css";
import "@uppy/image-editor/dist/style.min.css";
import "@uppy/url/dist/style.min.css";

// 导入共享CSS
import "@/styles/uppy-dashboard.css";

// 导入共享Composables
import { useUppyCore, useUppyEvents, useUppyPaste, useUppyBackendProgress } from "@/composables/uppy";

// 导入共享UI组件
import UploadModeSelector from "@/components/uppy/UploadModeSelector.vue";
import AdvancedPluginsPanel from "@/components/uppy/AdvancedPluginsPanel.vue";
import UppyDashboardContainer from "@/components/uppy/UppyDashboardContainer.vue";
import ServerResumePlugin from "@/modules/storage-core/uppy/plugins/ServerResumePlugin.js";
import Sha256PreprocessPlugin from "@/modules/storage-core/uppy/plugins/Sha256PreprocessPlugin.js";
import { api } from "@/api";
import { getUploadProgress } from "@/api/services/systemService.js";
import { useStorageConfigsStore } from "@/stores/storageConfigsStore.js";
import { STORAGE_STRATEGIES } from "@/modules/storage-core/drivers/types.js";
import { resolveDriverByConfigId } from "@/modules/storage-core/drivers/registry.js";
import { useShareUploadController } from "@/modules/upload";
import { normalizeFsPath } from "@/utils/fsPathUtils.js";
import { resolveTelegramStagingRoute } from "@/modules/fs/telegramStagingRoute.js";
import {
  DRIVE_RELAY_THRESHOLD_BYTES,
  isDriveMountPath,
  parseDriveTarget,
  getDriveRelayKey,
  runDriveRelayUpload,
} from "@/modules/fs/driveStagingUpload.js";

// 导入插件管理器
import { createUppyPluginManager } from "@/modules/storage-core/uppy/UppyPluginManager.js";

// 导入 URL 上传服务
import { validateUrlInfo, fetchUrlContent } from "@/api/services/urlUploadService.js";

// 导入对话框组件
import SelectUploadDialog from "@/components/common/dialogs/SelectUploadDialog.vue";

// 组件属性
const props = defineProps({
  isOpen: { type: Boolean, default: false },
  darkMode: { type: Boolean, default: false },
  currentPath: { type: String, required: true },
  isAdmin: { type: Boolean, default: false },
});

// 事件
const emit = defineEmits(["close", "upload-success", "upload-error"]);

// 国际化
const { locale, t } = useI18n();
const log = createLogger("UppyUploadModal");

// 使用Composables
const { uppyInstance, initializeUppy, destroyUppy } = useUppyCore();
const { fileCount } = useUppyEvents({
  uppy: uppyInstance,
  onFileAdded: (file) => {
    ensureUploadIdForFile(file);
    errorMessage.value = "";
  },
  onFileRemoved: (file) => {
  },
  onError: (error) => {
    // 捕获Uppy系统错误，统一展示到错误区域
    const message = error?.message || t("file.messages.uploadFailed");
    errorMessage.value = message;
  },
});

useUppyPaste({
  uppy: uppyInstance,
  enabled: computed(() => props.isOpen),
  onPaste: (file) => {
  },
});

// 响应式数据
const uppyContainerRef = ref(null);
const uploadMethod = ref("presigned");
const canUsePresigned = ref(true);
const canUseMultipart = ref(true);
const canUseStream = ref(true);
const canUseForm = ref(true);
const currentDriverType = ref(null);
const errorMessage = ref("");
const isUploading = ref(false);
// Drive 大文件 R2 分段中转状态（进度面板 + 失败重试）
const driveRelay = ref(null);
let driveRelayTask = null;
let driveRelaySignal = null;
let driveSegmentSession = null;
const formatMB = (bytes) => `${((Number(bytes) || 0) / 1024 / 1024).toFixed(1)} MB`;
const driveRelayPercent = computed(() => {
  const r = driveRelay.value;
  if (!r || !r.size) return 0;
  if (r.phase === "done") return 100;
  return Math.min(99, Math.floor(((r.offset || 0) / r.size) * 100));
});
const driveRelayPhaseText = computed(() => {
  const phase = driveRelay.value?.phase;
  return (
    {
      init: "正在创建中转任务…",
      uploading: "正在上传分段到 R2…",
      uploaded: "分段已上传，后台搬运中…",
      waiting: "等待后台搬运追上…",
      finalizing: "分段已传完，后台搬运收尾中…",
      done: "中转完成，已存入 Drive",
      error: "中转失败",
    }[phase] || ""
  );
});
const mediaPlugins = ref([]);

// 多个上传选择对话框状态
const showSelectUploadDialog = ref(false);
const selectUploadData = ref({
  file: null,
  uploads: [],
  showMatchScore: true,
  onSelect: null,
  onCancel: null,
});

// 插件管理器实例
let pluginManager = null;

// 驱动适配器句柄
let fsAdapterHandle = null;
let fsUploadSession = null;

const disposeFsAdapterHandle = () => {
  if (fsAdapterHandle?.adapter?.destroy) {
    try {
      fsAdapterHandle.adapter.destroy();
    } catch (error) {
      log.warn("[Uppy] 清理StorageAdapter失败", error);
    }
  }
  fsAdapterHandle = null;
};

const disposeFsSession = (shouldCancel = false) => {
  if (shouldCancel) {
    try {
      fsUploadSession?.cancel?.();
    } catch {}
  }
  try {
    fsUploadSession?.destroy?.();
  } catch {}
  fsUploadSession = null;
};

const storageConfigsStore = useStorageConfigsStore();
const { createFsUploadSession } = useShareUploadController();
const driverStrategy = ref(STORAGE_STRATEGIES.PRESIGNED_SINGLE);
const mountsCache = ref([]);
const mountsLoading = ref(false);

const enforceUploadMethodByDriver = (driver) => {
  const fsCaps = driver?.capabilities?.fs || {};
  const allowPresigned = fsCaps.presignedSingle === true;
  const allowMultipart = fsCaps.multipart === true;
  const allowStream = fsCaps.backendStream !== false;
  const allowForm = fsCaps.backendForm !== false;
  canUsePresigned.value = allowPresigned;
  canUseMultipart.value = allowMultipart;
  canUseStream.value = allowStream;
  canUseForm.value = allowForm;
  currentDriverType.value = driver?.config?.storage_type || driver?.type || null;

  const pickFallback = () => {
    if (allowMultipart) return "multipart";
    if (allowPresigned) return "presigned";
    if (allowStream) return "stream";
    if (allowForm) return "form";
    return "stream";
  };

  if (uploadMethod.value === "presigned" && !allowPresigned) uploadMethod.value = pickFallback();
  if (uploadMethod.value === "multipart" && !allowMultipart) uploadMethod.value = pickFallback();
  if (uploadMethod.value === "stream" && !allowStream) uploadMethod.value = pickFallback();
  if (uploadMethod.value === "form" && !allowForm) uploadMethod.value = pickFallback();
};

const getMountRootFromPath = (path) => {
  const normalized = normalizeFsPath(path);
  const segments = normalized.split("/").filter(Boolean);
  if (!segments.length) return null;
  return `/${segments[0]}`;
};

const effectiveUploadPath = computed(() => resolveTelegramStagingRoute(props.currentPath).path);
const isStagingRoute = computed(() => resolveTelegramStagingRoute(props.currentPath).staging);

const ensureMountsLoaded = async () => {
  if (mountsCache.value.length || mountsLoading.value) return;
  mountsLoading.value = true;
  try {
    const { useAdminMountService } = await import("@/modules/admin/services/mountService.js");
    const { getMountsList } = useAdminMountService();
    const mounts = await getMountsList();
    mountsCache.value = Array.isArray(mounts) ? mounts : [];
  } catch (error) {
    log.error("[Uppy] 加载挂载列表失败", error);
  } finally {
    mountsLoading.value = false;
  }
};

const getStorageConfigIdForCurrentPath = async () => {
  await ensureMountsLoaded();
  const mountRoot = getMountRootFromPath(props.currentPath);
  if (!mountRoot) return null;
  const mount = mountsCache.value.find((item) => item.mount_path === mountRoot);
  return mount?.storage_config_id || null;
};

const ensureStorageConfigForCurrentPath = async () => {
  const id = isStagingRoute.value
    ? await (async () => { await ensureMountsLoaded(); const r = getMountRootFromPath(effectiveUploadPath.value); return mountsCache.value.find((i) => i.mount_path === r)?.storage_config_id || null; })()
    : await getStorageConfigIdForCurrentPath();
  return ensureStorageConfigById(id);
};

const ensureStorageConfigForMount = async (mountRoot) => {
  await ensureMountsLoaded();
  const id = mountsCache.value.find((i) => i.mount_path === mountRoot)?.storage_config_id || null;
  return ensureStorageConfigById(id);
};

const ensureStorageConfigById = async (id) => {
  if (!id) throw new Error(t("file.messages.noStorageConfig"));

  // 1) 尝试通过通用 storageConfigsStore 加载配置（可能对非 admin 返回 403）
  let loadError = null;
  try {
    if (!storageConfigsStore.hasFreshCache.value) {
      await storageConfigsStore.loadConfigs();
    }
  } catch (e) {
    // 记录加载错误，但先不急着决定提示内容
    loadError = e;
  }

  // 如果缓存中已有目标配置，直接返回
  if (storageConfigsStore.getConfigById(id)) return id;

  // 如果加载过程中发生错误（例如非 admin 无权访问存储配置列表），
  // 且仍然找不到目标配置，则将原始错误抛出，交由上层统一规范化（包括权限错误提示）。
  if (loadError) {
    throw loadError;
  }

  // 2) admin 场景下的兜底：直接调用 admin storageConfigService 补全配置列表
  try {
    const { useAdminStorageConfigService } = await import("@/modules/admin/services/storageConfigService.js");
    const { getStorageConfigs } = useAdminStorageConfigService();
    const resp = await getStorageConfigs();
    if (resp?.data) {
      storageConfigsStore.replaceConfigs(resp.data);
      if (storageConfigsStore.getConfigById(id)) return id;
    }
  } catch (e) {
    // admin 兜底失败时不覆盖之前的错误语义，仍然落到“缺少配置”提示
  }

  // 3) 确实不存在该存储配置（或配置被删除）
  throw new Error(`${t("file.messages.noStorageConfig")}: ${id}`);
};

// 上传模式配置
const uploadModes = computed(() => {
  return [
    {
      value: "presigned",
      label: t("mount.uppy.presignedUpload"),
      modeLabel: t("mount.uppy.presignedMode"),
      tooltip: t("mount.uppy.presignedModeTooltip"),
      disabled: !canUsePresigned.value,
    },
    {
      value: "stream",
      label: t("mount.uppy.streamUpload"),
      modeLabel: t("mount.uppy.streamMode"),
      tooltip: t("mount.uppy.streamModeTooltip"),
      disabled: !canUseStream.value,
    },
    {
      value: "form",
      label: t("mount.uppy.formUpload"),
      modeLabel: t("mount.uppy.formMode"),
      tooltip: t("mount.uppy.formModeTooltip"),
      disabled: !canUseForm.value,
    },
    {
      value: "multipart",
      label: t("mount.uppy.multipartUpload"),
      modeLabel: t("mount.uppy.multipartMode"),
      tooltip: t("mount.uppy.multipartModeTooltip"),
      badge: t("mount.uppy.resumeSupport"),
      disabled: !canUseMultipart.value,
    },
  ];
});

const {
  ensureUploadIdForFile,
  resetBackendProgressTracking,
  updateBrowserProgressState,
  startBackendProgressPolling,
} = useUppyBackendProgress({
  uppy: uppyInstance,
  isDirectMode: () => uploadMethod.value === "stream",
});

// 计算属性
const canStartUpload = computed(() => {
  const hasFiles = fileCount.value > 0 && !isUploading.value;
  if (!hasFiles) return false;

  // 如果当前模式已被禁用，就不允许“开始上传”
  if (uploadMethod.value === "presigned") return canUsePresigned.value === true;
  if (uploadMethod.value === "multipart") return canUseMultipart.value === true;
  if (uploadMethod.value === "stream") return canUseStream.value === true;
  if (uploadMethod.value === "form") return canUseForm.value === true;
  return false;
});

const enabledPluginsCount = computed(() => {
  return pluginManager ? pluginManager.getEnabledPluginsCount() : 0;
});

/**
 * 切换插件状态
 */
const togglePlugin = (pluginKey) => {
  if (pluginManager) {
    pluginManager.togglePlugin(pluginKey);
    mediaPlugins.value = pluginManager.getPluginList();
    if (props.isOpen && uppyInstance.value) {
      setupUppy();
    }
  }
};

/**
 * 获取Dashboard插件配置
 */
const getDashboardConfig = () => ({
  inline: true,
  target: uppyContainerRef.value.container,
  theme: props.darkMode ? "dark" : "light",
  width: "100%",
  height: typeof window !== 'undefined' && window.innerWidth < 640 ? 240 : 340,
  showProgressDetails: true,
  showRemoveButtonAfterComplete: true,
  hideUploadButton: true,
  hidePauseResumeButton: false,
  proudlyDisplayPoweredByUppy: false,
  disableLocalFiles: false,
  metaFields: [
    {
      id: "name",
      name: t("mount.uppy.fileName"),
      placeholder: t("mount.uppy.customFilename"),
    },
  ],
  locale: {
    strings: {
      dataUploadedOfTotal: "%{complete} / %{total}",
    },
  },
});

/**
 * 获取ServerResumePlugin插件配置
 */
const getServerResumeConfig = () => ({
  autoCheck: true,
  matchThreshold: 0.8,
  timeWindow: 24,
  showConfirmDialog: true,
  currentPath: effectiveUploadPath.value,
  maxSelectionOptions: 5,
  showMatchScore: true,
  shouldUseMultipart: () => uploadMethod.value === 'multipart',
  resolveStorageConfigId: async () => await ensureStorageConfigForCurrentPath(),
  // 让 ServerResumePlugin 能读取 StorageAdapter 的本地分片账本（client_keeps）
  storagePrefix: fsAdapterHandle?.adapter?.config?.storagePrefix || 'uppy_multipart_',
  cacheExpiry: fsAdapterHandle?.adapter?.config?.cacheExpiry || 24 * 60 * 60 * 1000,
});

const strategyMap = {
  stream: STORAGE_STRATEGIES.BACKEND_STREAM, // 流式直传：PUT /fs/upload
  form: STORAGE_STRATEGIES.BACKEND_FORM,     // 表单上传：POST /fs/upload
  presigned: STORAGE_STRATEGIES.PRESIGNED_SINGLE,
  multipart: STORAGE_STRATEGIES.PRESIGNED_MULTIPART,
};

/**
 * 配置上传方式
 */
const configureUploadMethod = async () => {
  try {
    const storageConfigId = await ensureStorageConfigForCurrentPath();
    const driver = resolveDriverByConfigId(storageConfigId);
    enforceUploadMethodByDriver(driver);
    if (isStagingRoute.value) uploadMethod.value = "multipart";
    driverStrategy.value = strategyMap[uploadMethod.value] || STORAGE_STRATEGIES.BACKEND_STREAM;
    if (
      driver?.fs?.applyFsUploader &&
      (driverStrategy.value === STORAGE_STRATEGIES.PRESIGNED_SINGLE ||
        driverStrategy.value === STORAGE_STRATEGIES.PRESIGNED_MULTIPART ||
        driverStrategy.value === STORAGE_STRATEGIES.BACKEND_STREAM ||
        driverStrategy.value === STORAGE_STRATEGIES.BACKEND_FORM)
    ) {
      disposeFsAdapterHandle();
      const handle = driver.fs.applyFsUploader(uppyInstance.value, { strategy: driverStrategy.value, path: effectiveUploadPath.value });
      fsAdapterHandle = handle ? { ...handle, mode: handle.mode || driverStrategy.value } : null;
    }
  } catch (e) {
    log.warn('[Uppy] configureUploadMethod 解析驱动失败', e);
    disposeFsAdapterHandle();
  }
};

/**
 * 配置 ServerResumePlugin 插件
 * - 避免重复安装相同 id 的插件
 * - 根据当前上传模式动态开启/关闭并更新配置
 */
const configureServerResumePlugin = () => {
  const uppy = uppyInstance.value;
  if (!uppy) return;

  const existing = uppy.getPlugin('ServerResumePlugin');

  if (uploadMethod.value === 'multipart') {
    const opts = getServerResumeConfig();
    if (existing) {
      try {
        existing.setOptions(opts);
      } catch (e) {
        log.warn('[Uppy] 更新 ServerResumePlugin 配置失败', e);
      }
    } else {
      uppy.use(ServerResumePlugin, opts);
    }
  } else if (existing) {
    // 非分片模式时移除插件，避免多次初始化
    try {
      uppy.removePlugin(existing);
    } catch (e) {
      log.warn("[Uppy] 移除 ServerResumePlugin 失败（可忽略）", e);
    }
  }
};

/**
 * 配置 Sha256PreprocessPlugin 插件（预签名模式使用）
 * “计算 sha256” 发生在 preprocess 阶段，Uppy 面板就能显示进度
 */
const configureSha256PreprocessPlugin = () => {
  const uppy = uppyInstance.value;
  if (!uppy) return;

  const existing = uppy.getPlugin("Sha256PreprocessPlugin");

  // 只有当“该驱动的预签名模式确实需要 sha256”时才开启：
  // HuggingFace LFS 需要 sha256(oid) 才能换到 uploadUrl
  const requireSha256ForPresign = fsAdapterHandle?.adapter?.config?.requireSha256ForPresign === true;

  if ((uploadMethod.value === "presigned" || uploadMethod.value === "multipart") && requireSha256ForPresign) {
    const opts = {
      enabled: true,
      maxWebCryptoSize: 10_000_000,
      metaKey: "cloudpasteSha256",
    };

    if (existing) {
      try {
        existing.setOptions(opts);
      } catch (e) {
        log.warn("[Uppy] 更新 Sha256PreprocessPlugin 配置失败", e);
      }
    } else {
      uppy.use(Sha256PreprocessPlugin, opts);
    }
  } else if (existing) {
    try {
      uppy.removePlugin(existing);
    } catch (e) {
      log.warn("[Uppy] 移除 Sha256PreprocessPlugin 失败（可忽略）", e);
    }
  }
};

/**
 * 设置断点续传对话框事件监听器
 */
const setupResumeDialogEvents = () => {
  uppyInstance.value.on("server-resume-select-dialog", (data) => {
    selectUploadData.value = {
      file: data.file,
      uploads: data.uploads,
      showMatchScore: data.showMatchScore,
      onSelect: data.onSelect,
      onCancel: data.onCancel,
    };
    showSelectUploadDialog.value = true;
  });
};

/**
 * 初始化Uppy实例
 */
const setupUppy = async () => {
  try {
    if (uppyInstance.value) {
      disposeFsSession(true);
      destroyUppy();
    }
    disposeFsAdapterHandle();

    await initializeUppy({
      id: "new-uppy-dashboard",
      locale: locale.value,
    });

    pluginManager = createUppyPluginManager(uppyInstance.value, locale.value);
    mediaPlugins.value = pluginManager.getPluginList();

    // 设置 URL 导入插件回调
    pluginManager.setUrlImportCallbacks({
      validateUrlInfo,
      fetchUrlContent,
    });

    uppyInstance.value.use(Dashboard, getDashboardConfig());

    // 安装“断点续传检查”插件：
    configureServerResumePlugin();
    if (uploadMethod.value === "multipart") {
      setupResumeDialogEvents();
    }

    await configureUploadMethod();
    // configureUploadMethod 可能会创建 StorageAdapter（其中含有 storagePrefix/cacheExpiry），
    // 这里再更新一次 ServerResumePlugin 的配置，确保 client_keeps 能读到本地账本。
    configureServerResumePlugin();

    configureSha256PreprocessPlugin();

    await pluginManager.addPluginsToUppy();
  } catch (error) {
    log.error("[Uppy] 初始化失败:", error);
    errorMessage.value = t("mount.uppy.initializationFailed", { message: error.message });
  }
};

/**
 * 处理上传完成事件
 */
const handleUploadComplete = async (result) => {
  isUploading.value = false;

  if (result.successful.length > 0) {
    // skipUpload（秒传/去重）统计来源说明：
    // - 对 presigned-single：commit 阶段会清理 uploadSessions，所以必须在 runFsCommitIfNeeded 里先做快照并写回 result.cloudpaste
    // - 对 multipart（HuggingFace 的 skipUpload=true）：complete 阶段会清理 uploadSessions，因此必须依赖 file.meta.cloudpasteSkipUpload
    let skippedUploadCount = 0;
    try {
      const fromMeta = result.successful.filter((file) => file?.meta?.cloudpasteSkipUpload === true).length;
      const fromCloudpaste = Number(result?.cloudpaste?.skippedUploadCount || 0);
      skippedUploadCount = Math.max(fromMeta, fromCloudpaste);
    } catch {
      skippedUploadCount = Number(result?.cloudpaste?.skippedUploadCount || 0);
    }

    const successCount = result.successful.length;
    const message =
      skippedUploadCount > 0
        ? `上传完成：成功 ${successCount} 个（其中 ${skippedUploadCount} 个已跳过上传/秒传）`
        : `上传完成：成功 ${successCount} 个`;

    emit("upload-success", {
      count: result.successful.length,
      skippedUploadCount,
      message,
      commitFailures: [],
      commitStats: {
        successCount: result.successful.length,
        failureCount: 0,
        totalCount: result.successful.length,
      },
      results: result.successful.map((file) => ({
        name: file.name,
        size: file.size,
        type: file.type,
        url: file.uploadURL,
      })),
    });

    setTimeout(() => {
      if (uppyInstance.value) {
        uppyInstance.value.clear();
      }
    }, 4000);
  }

  if (result.failed.length > 0) {
    const firstError = result.failed[0].error;
    emit("upload-error", new Error(firstError?.message || "上传失败"));
  }
};

const runFsCommitIfNeeded = async (result) => {
  if (!result) return;
  result.failed = result.failed || [];
  result.successful = result.successful || [];
  if (!fsAdapterHandle?.adapter || fsAdapterHandle.mode !== STORAGE_STRATEGIES.PRESIGNED_SINGLE) {
    return;
  }
  if (!result.successful.length) {
    return;
  }

  // 先快照本次上传的 skipUpload 信息（对象已存在/秒传/去重）：
  // commitPresignedUpload 成功后会 delete uploadSessions，所以必须在 commit 前保存。
  const adapter = fsAdapterHandle.adapter;
  const skipSnapshot = {};
  try {
    if (adapter?.isUploadSkipped && typeof adapter.isUploadSkipped === "function") {
      result.successful.forEach((file) => {
        skipSnapshot[file.id] = adapter.isUploadSkipped(file.id) === true;
      });
    }
  } catch (e) {
    log.warn("[Uppy] 生成 skipUpload 快照失败，将忽略该提示", e);
  }

  try {
    const summary = await fsAdapterHandle.adapter.batchCommitPresignedUploads(result.successful);
    const failures = summary?.failures || [];
    if (!failures.length) {
      result.cloudpaste = {
        ...(result.cloudpaste || {}),
        skippedUploadCount: result.successful.filter((file) => skipSnapshot[file.id] === true).length,
      };
      return;
    }

    const failureMap = new Map();
    failures.forEach((failure) => {
      const error = new Error(failure.error || "提交预签名上传失败");
      failureMap.set(failure.fileId, error);
    });

    const remaining = [];
    result.successful.forEach((file) => {
      const failureError = failureMap.get(file.id);
      if (failureError) {
        try {
          uppyInstance.value?.emit?.("upload-error", file, failureError);
        } catch {}
        result.failed.push({ file, error: failureError });
      } else {
        remaining.push(file);
      }
    });

    result.successful = remaining;
    result.cloudpaste = {
      ...(result.cloudpaste || {}),
      skippedUploadCount: result.successful.filter((file) => skipSnapshot[file.id] === true).length,
    };
  } catch (error) {
    const failureError = error instanceof Error ? error : new Error(String(error));
    const failedFiles = result.successful.slice();
    failedFiles.forEach((file) => {
      try {
        uppyInstance.value?.emit?.("upload-error", file, failureError);
      } catch {}
      result.failed.push({ file, error: failureError });
    });
    result.successful = [];
    result.cloudpaste = {
      ...(result.cloudpaste || {}),
      skippedUploadCount: 0,
    };
  }
};

/**
 * 规范化 FS 上传错误信息，统一处理权限错误等场景
 */
const normalizeFsUploadError = (error) => {
  if (!error) {
    return t("file.messages.uploadFailed");
  }

  const status = error?.request?.status || error?.response?.status;
  const body = error?.response?.body;
  const code = body?.code || error.code;

  // 权限错误：后端返回 403 或特定错误码时，统一提示为“没有权限使用此存储配置”
  if (status === 403 || code === "FS_PERMISSION_DENIED") {
    return t("file.messages.permissionError");
  }

  if (typeof body?.message === "string" && body.message) {
    return body.message;
  }

  if (typeof error.message === "string" && error.message) {
    return error.message;
  }

  return t("file.messages.uploadFailed");
};


/**
 * Drive 大文件分段中转：段 Blob 经现有 R2 上传通道（无头 Uppy 会话 +
 * multipart，与 Telegram 中转同路）传到 /r2/drive-staging/<jobId>/partNNN
 */
const uploadDriveSegment = async ({ blob, partName, jobId, onBytes }) => {
  const r2ConfigId = await ensureStorageConfigForMount("/r2");
  const session = createFsUploadSession({
    storageConfigId: r2ConfigId,
    fsOptions: {
      strategy: STORAGE_STRATEGIES.PRESIGNED_MULTIPART,
      path: `/r2/drive-staging/${jobId}`,
    },
    events: {
      onProgress: (progress) => onBytes?.(progress?.percent ?? 0),
    },
  });
  driveSegmentSession = session;
  try {
    session.addFile(
      { data: blob, name: partName, type: "application/octet-stream" },
      { name: partName }
    );
    const result = await session.start();
    if (result?.failed?.length) {
      throw new Error(result.failed[0]?.error?.message || "分段上传失败");
    }
    if (!result?.successful?.length) {
      throw new Error("分段上传未完成（无成功记录）");
    }
  } finally {
    if (driveSegmentSession === session) driveSegmentSession = null;
    try {
      session.destroy();
    } catch {}
  }
};

const runDriveRelayTask = async (task) => {
  driveRelayTask = task;
  driveRelaySignal = { aborted: false };
  driveRelay.value = {
    name: task.file.name,
    size: task.file.size,
    phase: "init",
    seg: 0,
    segCount: task.resume.segCount || 0,
    consumedSegs: 0,
    offset: 0,
    segPercent: 0,
    error: "",
  };
  const key = getDriveRelayKey();
  await runDriveRelayUpload({
    file: task.file,
    mount: task.mount,
    dir: task.dir,
    key,
    resume: task.resume,
    signal: driveRelaySignal,
    uploadSegment: uploadDriveSegment,
    onProgress: (progress) => {
      driveRelay.value = { ...driveRelay.value, ...progress, error: "" };
    },
  });
  driveRelayTask = null;
};

const retryDriveRelay = async () => {
  if (!driveRelayTask || isUploading.value) return;
  isUploading.value = true;
  errorMessage.value = "";
  try {
    await runDriveRelayTask(driveRelayTask);
    emit("upload-success", {
      count: 1,
      message: "大文件中转上传完成，已存入 Drive",
      results: [{ name: driveRelay.value?.name, size: driveRelay.value?.size }],
    });
  } catch (error) {
    log.error("[Uppy] Drive 中转重试失败", error);
    driveRelay.value = { ...driveRelay.value, phase: "error", error: error.message || String(error) };
    errorMessage.value = error.message || String(error);
    emit("upload-error", error);
  } finally {
    isUploading.value = false;
  }
};

/** 从 Uppy 队列摘出需走 Drive 中转的大文件（小文件留在队列走原路） */
const extractDriveRelayTasks = () => {
  if (!isDriveMountPath(props.currentPath)) return [];
  const target = parseDriveTarget(props.currentPath);
  const relayFiles = uppyInstance.value
    .getFiles()
    .filter((file) => file.data && (file.size || file.data.size || 0) > DRIVE_RELAY_THRESHOLD_BYTES);
  return relayFiles.map((file) => {
    let { dir } = target;
    let name = file.meta?.name || file.name;
    const relativePath = file.meta?.relativePath;
    if (typeof relativePath === "string" && relativePath.includes("/")) {
      const parts = relativePath.split("/").filter(Boolean);
      dir = [dir, ...parts.slice(0, -1)].filter(Boolean).join("/");
      if (!file.meta?.name || file.meta.name === file.name) name = parts[parts.length - 1];
    }
    const task = {
      file: { data: file.data, name, size: file.size || file.data.size },
      mount: target.mount,
      dir,
      resume: {},
    };
    uppyInstance.value.removeFile(file.id);
    return task;
  });
};

/**
 * 开始上传
 */
const startUpload = async () => {
  if (!uppyInstance.value || !canStartUpload.value || isUploading.value) {
    return;
  }

  // Drive 大文件（>80MB）先走 R2 分段中转；小文件留在队列走原路
  const relayTasks = extractDriveRelayTasks();
  if (relayTasks.length) {
    isUploading.value = true;
    errorMessage.value = "";
    let relayDone = 0;
    for (const task of relayTasks) {
      try {
        await runDriveRelayTask(task);
        relayDone += 1;
      } catch (error) {
        log.error("[Uppy] Drive 中转上传失败", error);
        driveRelayTask = task;
        driveRelay.value = { ...driveRelay.value, phase: "error", error: error.message || String(error) };
        errorMessage.value = error.message || String(error);
        emit("upload-error", error);
        break;
      }
    }
    isUploading.value = false;
    if (driveRelaySignal?.aborted) return;
    if (!uppyInstance.value.getFiles().length) {
      if (relayDone > 0 && relayDone === relayTasks.length) {
        emit("upload-success", {
          count: relayDone,
          message: `大文件中转上传完成：成功 ${relayDone} 个，已存入 Drive`,
          results: relayTasks.map((task) => ({ name: task.file.name, size: task.file.size })),
        });
      }
      return;
    }
    // 还有小文件，继续走原上传流程
  }

  try {
    errorMessage.value = "";
    isUploading.value = true;
    const storageConfigId = await ensureStorageConfigForCurrentPath();
    try {
      const driver = resolveDriverByConfigId(storageConfigId);
      enforceUploadMethodByDriver(driver);
    } catch (e) {
      log.warn("[Uppy] startUpload 驱动解析失败", e);
    }

    if (isStagingRoute.value) uploadMethod.value = "multipart";
    driverStrategy.value = strategyMap[uploadMethod.value] || STORAGE_STRATEGIES.BACKEND_STREAM;

    disposeFsSession();
    resetBackendProgressTracking();
    fsUploadSession = createFsUploadSession({
      storageConfigId,
      fsOptions: { strategy: driverStrategy.value, path: effectiveUploadPath.value },
      uppy: uppyInstance.value,
      events: {
        onProgress: (progress) => {
          if (progress) {
            updateBrowserProgressState(progress);
          }
        },
        onError: ({ error }) => {
          errorMessage.value = normalizeFsUploadError(error);
        },
        onComplete: async (result) => {
          try {
            await runFsCommitIfNeeded(result);
            await handleUploadComplete(result);
          } finally {
            resetBackendProgressTracking();
            disposeFsSession();
          }
        },
      },
    });

    if (uploadMethod.value === "stream") {
      try {
        uppyInstance.value.getFiles().forEach((file) => ensureUploadIdForFile(file));
      } catch {}
      startBackendProgressPolling();
    }

    await fsUploadSession.start();
  } catch (error) {
    log.error("[Uppy] 上传失败", error);
    errorMessage.value = normalizeFsUploadError(error);
    emit("upload-error", error);
    disposeFsSession();
  } finally {
    resetBackendProgressTracking();
    isUploading.value = false;
  }
};

const closeModal = () => {
  if (driveRelaySignal) driveRelaySignal.aborted = true;
  try {
    driveSegmentSession?.cancel?.();
  } catch {}
  if (uppyInstance.value) {
    uppyInstance.value.cancelAll?.();
    uppyInstance.value.clear();
  }
  errorMessage.value = "";
  isUploading.value = false;
  resetBackendProgressTracking();
  disposeFsSession(true);
  disposeFsAdapterHandle();
  emit("close");
};

/**
 * 处理上传选择对话框确认
 */
const handleUploadSelect = (selectedUpload) => {
  showSelectUploadDialog.value = false;
  if (selectUploadData.value.onSelect) {
    selectUploadData.value.onSelect(selectedUpload);
  }
};

/**
 * 处理上传选择对话框取消
 */
const handleUploadSelectCancel = () => {
  showSelectUploadDialog.value = false;
  if (selectUploadData.value.onCancel) {
    selectUploadData.value.onCancel();
  }
};

// 监听上传方式变化，重新初始化 Uppy（确保清理旧插件）
watch(
  () => uploadMethod.value,
  async () => {
    if (props.isOpen && uppyInstance.value && !isUploading.value) {
      resetBackendProgressTracking();
      disposeFsSession(true);
      await setupUppy();
    }
  }
);

// 监听弹窗打开状态
watch(
  () => props.isOpen,
  async (newValue) => {
    if (newValue) {
      await ensureMountsLoaded();
      try {
        await storageConfigsStore.loadConfigs();
      } catch (e) {}
      await nextTick();
      await setupUppy();
    } else if (uppyInstance.value) {
      uppyInstance.value.cancelAll?.();
      uppyInstance.value.clear();
      errorMessage.value = "";
      isUploading.value = false;
      resetBackendProgressTracking();
      disposeFsSession(true);
      disposeFsAdapterHandle();
    }
  }
);

// 监听路径变化
watch(
  () => props.currentPath,
  async () => {
    if (!props.isOpen || !uppyInstance.value || isUploading.value) {
      return;
    }
    resetBackendProgressTracking();
    disposeFsSession(true);
    await setupUppy();
  }
);

// 监听暗色模式变化
watch(
  () => props.darkMode,
  async () => {
    if (props.isOpen && uppyInstance.value) {
      resetBackendProgressTracking();
      disposeFsSession(true);
      await setupUppy();
    }
  }
);

// 监听语言变化
watch(
  () => locale.value,
  () => {
    if (pluginManager) {
      pluginManager.updateLocale(locale.value);
      mediaPlugins.value = pluginManager.getPluginList();
    }
    if (props.isOpen && uppyInstance.value) {
      resetBackendProgressTracking();
      disposeFsSession(true);
      setupUppy();
    }
  }
);

// 生命周期
onMounted(async () => {
  if (props.isOpen) {
    await ensureMountsLoaded();
    await nextTick();
    await setupUppy();
  }
});

onBeforeUnmount(() => {
  destroyUppy();
  resetBackendProgressTracking();
  disposeFsSession(true);
  disposeFsAdapterHandle();
});
</script>

<style scoped>
/* 组件特有样式 */
/* 阶段2 token 覆盖段（scoped 内追加；脚本/模板逻辑未改，无属性选择器）
   玻璃/过渡色/缓动/圆角统一引用 --cp-*；深色条件类显式深玻璃，
   因 Teleport 弹窗脱离 .dark 祖先、var(--cp-*) 会回落浅色。 */
.bg-white{background:var(--cp-surface);border-color:var(--cp-border);backdrop-filter:blur(18px) saturate(1.5)}
.bg-gray-800{background:linear-gradient(160deg,rgba(255,255,255,.07),rgba(99,102,241,.05));border-color:rgba(165,180,252,.18);backdrop-filter:blur(18px) saturate(1.5)}
.bg-gray-700{background:rgba(255,255,255,.07);border-color:rgba(165,180,252,.14)}
.bg-gray-200{background:var(--cp-track)}
.border-gray-200{border-color:var(--cp-border-soft)}
.border-gray-700{border-color:rgba(255,255,255,.09)}
.text-gray-900{color:var(--cp-text)}
.text-gray-100{color:#f5f5f7}
.shadow-xl{box-shadow:var(--cp-elev-2)}
.rounded-md{border-radius:var(--cp-radius)}
.rounded-lg{border-radius:var(--cp-radius-lg)}
.bg-blue-600{background:var(--cp-brand-grad);color:#fff}
.hover\:bg-gray-200:hover{background:var(--cp-track)}
.hover\:bg-gray-700:hover{background:rgba(255,255,255,.08)}
.hover\:bg-blue-700:hover{filter:brightness(1.06)}
.bg-black{background:var(--cp-mask);backdrop-filter:blur(10px) saturate(1.3)}
:deep(.uppy-Dashboard-inner){border-radius:var(--cp-radius-xl);background:var(--cp-surface);border:1px solid var(--cp-border);backdrop-filter:blur(20px) saturate(1.5);box-shadow:var(--cp-elev-2)}
:deep(.uppy-Dashboard-AddFiles){border-radius:var(--cp-radius-lg);border-color:var(--cp-border)}
:deep(.uppy-StatusBar){border-radius:0 0 var(--cp-radius-xl) var(--cp-radius-xl);background:var(--cp-glass)}
:deep(.uppy-c-btn-primary){background:var(--cp-brand-grad);border-radius:var(--cp-radius-sm);transition:filter var(--cp-dur-fast) var(--cp-ease),transform var(--cp-dur-fast) var(--cp-ease)}
:deep(.uppy-c-btn-primary:hover){filter:brightness(1.06)}
</style>
<style scoped>
.cp-upload-overlay{background:var(--cp-mask);backdrop-filter:blur(16px) saturate(1.45);-webkit-backdrop-filter:blur(16px) saturate(1.45);animation:cp-upload-fade .38s var(--cp-ease) both}
.cp-upload-panel{border-radius:30px 30px 0 0;background:radial-gradient(110% 55% at 50% -8%,var(--cp-glow-a),transparent 62%),var(--cp-popover-bg);border:1px solid var(--cp-border);border-bottom:none;box-shadow:var(--cp-elev-2),0 -18px 60px rgba(91,91,214,.22);backdrop-filter:blur(30px) saturate(1.65);-webkit-backdrop-filter:blur(30px) saturate(1.65);color:var(--cp-text);overflow:hidden;animation:cp-upload-rise .5s var(--cp-ease) both}
.cp-upload-panel>:first-child,.cp-upload-panel>:nth-child(3){border-color:var(--cp-border-soft) !important;background:linear-gradient(180deg,color-mix(in srgb,var(--cp-glow-a) 20%,transparent),transparent)}
.cp-upload-panel::before{content:"";position:absolute;inset:0 0 auto;height:110px;pointer-events:none;background:linear-gradient(180deg,color-mix(in srgb,var(--cp-glow-b) 42%,transparent),transparent);mask-image:linear-gradient(180deg,#000,transparent)}
@media(min-width:640px){.cp-upload-panel{border-radius:30px;border-bottom:1px solid var(--cp-border)}}
@keyframes cp-upload-fade{from{opacity:0}}
@keyframes cp-upload-rise{from{opacity:0;transform:translateY(28px) scale(.99)}}
html[data-cp-perf="lite"] .cp-upload-overlay,html[data-cp-perf="lite"] .cp-upload-panel{backdrop-filter:blur(8px) saturate(1.2);-webkit-backdrop-filter:blur(8px) saturate(1.2)}

/* 进度条平滑：XHR progress 事件稀疏时用宽度过渡衔接，避免 0->100 跳变观感 */
:deep(.uppy-StatusBar-progress),:deep(.uppy-Dashboard-progress){transition:width .35s linear}
@media(prefers-reduced-motion:reduce){:deep(.uppy-StatusBar-progress),:deep(.uppy-Dashboard-progress){transition:none}}
</style>
