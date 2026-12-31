<template>
  <div class="editor-container mx-auto px-3 sm:px-6 flex-1 flex flex-col pt-6 sm:pt-8 w-full max-w-full sm:max-w-6xl">
    <!-- 隐藏的文件输入控件 -->
    <input type="file" ref="markdownImporter" accept=".md,.markdown,.mdown,.mkd" style="display: none" @change="importMarkdownFile" />

    <!-- 页面标题和模式切换 -->
    <div class="header page-hero mb-4 border-b pb-2" :class="darkMode ? 'border-gray-700' : 'border-gray-200'">
      <div class="hero-row flex justify-between items-center">
        <h2 class="hero-title text-xl font-semibold" style="transition:opacity .3s">{{ isPlainTextMode ? $t("markdown.plainTextTitle", "纯文本编辑器") : $t("markdown.title") }}</h2>
        <button
          class="mode-btn px-2 py-1 text-sm rounded transition-colors"
          :class="darkMode ? 'bg-gray-700 hover:bg-gray-600 text-gray-200' : 'bg-gray-100 hover:bg-gray-200 text-gray-700'"
          @click="toggleEditorMode"
        >
          {{ isPlainTextMode ? $t("markdown.switchToMarkdown") : $t("markdown.switchToPlainText") }}
        </button>
      </div>
    </div>

    <!-- 权限管理组件 -->
    <PermissionManager
      :dark-mode="darkMode"
      permission-type="text"
      :permission-required-text="$t('markdown.permissionRequired')"
      :login-auth-text="$t('markdown.loginOrAuth')"
      @permission-change="handlePermissionChange"
      @navigate-to-admin="navigateToAdmin"
    />

    <!-- 编辑器组件 -->
    <div class="editor-wrapper editor-card">
      <div class="flex flex-col md:flex-row gap-4">
        <VditorUnified
          ref="editorRef"
          :dark-mode="darkMode"
          :is-plain-text-mode="isPlainTextMode"
          v-model="editorContent"
          @editor-ready="handleEditorReady"
          @content-change="handleContentChange"
          @import-file="triggerImportFile"
          @clear-content="clearEditorContent"
          @show-copy-formats="showCopyFormatsMenu"
        />
      </div>
    </div>

    <!-- 表单组件 -->
    <EditorForm
      ref="formRef"
      :dark-mode="darkMode"
      :has-permission="hasPermission"
      :is-submitting="isSubmitting"
      :saving-status="savingStatus"
      @submit="saveContent"
      @form-change="handleFormChange"
    />

    <!-- 分享链接组件 -->
    <ShareLinkBox
      ref="shareLinkRef"
      :dark-mode="darkMode"
      :label="t('markdown.shareLink')"
      :share-link="shareLink"
      :copy-tooltip="t('markdown.copyLink')"
      :copy-success-text="t('markdown.linkCopied')"
      :copy-failure-text="t('markdown.copyFailed')"
      :show-qr-button="true"
      :qr-tooltip="t('markdown.showQRCode')"
      :secondary-link="rawShareLink"
      :secondary-tooltip="t('markdown.copyRawLink')"
      :secondary-success-text="t('markdown.rawLinkCopied')"
      :secondary-failure-text="t('markdown.copyFailed')"
      :show-countdown="false"
      :countdown-seconds="15"
      :countdown-formatter="formatCountdownText"
      @show-qr-code="showQRCode"
      @status-message="handleStatusMessage"
      @countdown-end="handleCountdownEnd"
    />

    <!-- 二维码弹窗组件 -->
    <QRCodeModal :visible="showQRCodeModal" :share-link="shareLink" @close="closeQRCodeModal" @status-message="handleStatusMessage" />

    <!-- 复制格式菜单组件 -->
    <CopyFormatMenu
      :visible="copyFormatMenuVisible"
      :position="copyFormatMenuPosition"
      :editor="currentEditor"
      :dark-mode="darkMode"
      @close="closeCopyFormatMenu"
      @status-message="handleStatusMessage"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from "vue";
import { useDebounceFn, useEventListener, useLocalStorage, useTimeoutFn } from "@vueuse/core";
import { useI18n } from "vue-i18n";
import { useAuthStore } from "@/stores/authStore";
import { usePasteService } from "@/modules/paste";
import { useGlobalMessage } from "@/composables/core/useGlobalMessage.js";
import { createLogger } from "@/utils/logger.js";

// 导入子组件
import VditorUnified from "@/components/common/VditorUnified.vue";
import PermissionManager from "@/components/common/PermissionManager.vue";
import EditorForm from "@/modules/paste/editor/components/EditorForm.vue";
import ShareLinkBox from "@/components/common/ShareLinkBox.vue";
import QRCodeModal from "@/modules/paste/editor/components/QRCodeModal.vue";
import CopyFormatMenu from "@/modules/paste/editor/components/CopyFormatMenu.vue";

const { t } = useI18n();
const log = createLogger("MarkdownEditor");

// 使用认证Store
const authStore = useAuthStore();
const pasteService = usePasteService();
const { showSuccess, showError, showWarning, showInfo } = useGlobalMessage();

// Props
const props = defineProps({
  darkMode: {
    type: Boolean,
    default: false,
  },
});

// 组件引用
const editorRef = ref(null);
const formRef = ref(null);
const shareLinkRef = ref(null);
const markdownImporter = ref(null);

// 状态变量
const savingStatus = ref("");
const isSubmitting = ref(false);
const shareLink = ref("");
const currentSharePassword = ref("");
const draftContent = useLocalStorage("cloudpaste-content", "");

// savingStatus 自动清理
const clearSavingStatusDelayMs = ref(0);
const { start: startClearSavingStatus, stop: stopClearSavingStatus } = useTimeoutFn(
  () => {
    savingStatus.value = "";
  },
  clearSavingStatusDelayMs,
  { immediate: false }
);

const rawShareLink = computed(() => {
  if (!shareLink.value) return "";
  const slug = shareLink.value.split("/").pop();
  return slug ? pasteService.getRawPasteUrl(slug, currentSharePassword.value || null) : "";
});

const formatCountdownText = (seconds) => t("markdown.linkExpireIn", { seconds });
const isPlainTextMode = ref(false);
const editorContent = ref("");
const currentEditor = ref(null);

// 从Store获取权限状态的计算属性（文本分享创建权限）
const hasPermission = computed(() => authStore.hasTextSharePermission);

// 二维码弹窗状态
const showQRCodeModal = ref(false);

// 复制格式菜单状态
const copyFormatMenuVisible = ref(false);
const copyFormatMenuPosition = ref({ x: 0, y: 0 });

// 权限变化处理 - 当权限状态改变时执行相应的业务逻辑
const handlePermissionChange = (hasPermissionValue) => {
  log.debug("权限状态变化", hasPermissionValue);
  // 权限状态会自动更新，这里只需要记录日志
};

const handleEditorReady = (editor) => {
  currentEditor.value = editor;

  // 验证编辑器实例
  if (!editor || typeof editor.getValue !== "function" || typeof editor.getHTML !== "function") {
    log.error("Editor instance validation failed, missing required methods");
  }
};

const handleContentChange = (content) => {
  editorContent.value = content;
  autoSaveDebounce();
};

const handleFormChange = (formData) => {
  // 表单数据变化处理
  log.debug("Form data changed:", formData);
};

// options.key：带键 toast 通道（同 key 替换上一条）；options.duration：展示时长（0=常驻待替换）
const handleStatusMessage = (payload, options = {}) => {
  const message = typeof payload === "string" ? payload : payload?.message;
  const type = options.type || (typeof payload === "object" && payload?.type ? payload.type : "info");

  if (!message) return;

  savingStatus.value = message;

  const toastOptions = options.key ? { key: options.key } : undefined;
  if (type === "error") {
    showError(message, options.duration, toastOptions);
  } else if (type === "success") {
    showSuccess(message, options.duration, toastOptions);
  } else if (type === "warning") {
    showWarning(message, options.duration, toastOptions);
  } else {
    showInfo(message, options.duration, toastOptions);
  }

  stopClearSavingStatus();
  clearSavingStatusDelayMs.value = type === "error" ? 4000 : 3000;
  startClearSavingStatus();
};

const handleCountdownEnd = () => {
  // 链接不再倒计时自动隐藏，避免用户没复制就消失
};

// 导航到管理页面
const navigateToAdmin = () => {
  // 使用全局 routerUtils 进行导航
  import("@/router").then(({ routerUtils }) => {
    routerUtils.navigateTo("admin");
  });
};

// 编辑器模式切换
const toggleEditorMode = () => {
  isPlainTextMode.value = !isPlainTextMode.value;
  log.debug("切换编辑器模式:", isPlainTextMode.value ? t("markdown.switchToPlainText") : t("markdown.switchToMarkdown"));
};

// 触发文件导入
const triggerImportFile = () => {
  if (markdownImporter.value) {
    markdownImporter.value.click();
  }
};

// 导入Markdown文件
const importMarkdownFile = (event) => {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    const content = e.target.result;
    if (editorRef.value) {
      editorRef.value.setValue(content);
    }
    editorContent.value = content;
  };
  reader.readAsText(file);

  // 清空文件输入
  event.target.value = "";
};

// 清空编辑器内容
const clearEditorContent = () => {
  if (editorRef.value) {
    editorRef.value.clearContent();
  }
  editorContent.value = "";
};

// 根据当前工具栏按钮位置更新复制格式菜单的位置
const updateCopyFormatMenuPosition = () => {
  if (!copyFormatMenuVisible.value) {
    return;
  }

  const copyFormatBtn = document.querySelector('.vditor-toolbar .vditor-tooltipped[data-type="copy-formats"]');
  if (copyFormatBtn) {
    const rect = copyFormatBtn.getBoundingClientRect();
    copyFormatMenuPosition.value = {
      x: rect.left,
      y: rect.bottom + 5,
    };
  }
};

// 显示复制格式菜单
const showCopyFormatsMenu = (position) => {
  if (!currentEditor.value) return;

  // 如果传入了位置参数，直接使用
  if (position && position.x !== undefined && position.y !== undefined) {
    copyFormatMenuPosition.value = position;
  } else {
    // 否则尝试获取工具栏中复制格式按钮的位置
    const copyFormatBtn = document.querySelector('.vditor-toolbar .vditor-tooltipped[data-type="copy-formats"]');
    if (copyFormatBtn) {
      const rect = copyFormatBtn.getBoundingClientRect();
      copyFormatMenuPosition.value = {
        x: rect.left,
        y: rect.bottom + 5,
      };
    } else {
      // 使用默认位置
      copyFormatMenuPosition.value = { x: 100, y: 100 };
    }
  }

  copyFormatMenuVisible.value = true;
};

// 关闭复制格式菜单
const closeCopyFormatMenu = () => {
  copyFormatMenuVisible.value = false;
};

// 窗口尺寸变化时，保持菜单跟随工具栏按钮（自动清理）
useEventListener(window, "resize", updateCopyFormatMenuPosition);

// 显示二维码
const showQRCode = () => {
  showQRCodeModal.value = true;
};

// 关闭二维码弹窗
const closeQRCodeModal = () => {
  showQRCodeModal.value = false;
};

// 保存内容
const saveContent = async (formData) => {
  if (!hasPermission.value) {
    handleStatusMessage(t("common.noPermission"));
    return;
  }

  if (!editorContent.value.trim()) {
    handleStatusMessage(t("markdown.messages.contentEmpty"));
    return;
  }

  isSubmitting.value = true;
  // 创建分享带键通道：正在创建（常驻）被成功/失败结果替换，始终只显一条最新结果
  handleStatusMessage(t("markdown.messages.creating"), { key: "create-share", type: "info", duration: 0 });

  try {
    // 准备要提交的数据 - 只传递有值的字段
    const pasteData = {
      content: editorContent.value,
    };

    // 只有当字段有值时才添加到请求中
    if (formData.customLink && formData.customLink.trim()) {
      pasteData.slug = formData.customLink.trim();
    }

    if (formData.title && formData.title.trim()) {
      pasteData.title = formData.title.trim();
    }

    if (formData.remark && formData.remark.trim()) {
      pasteData.remark = formData.remark.trim();
    }

    if (formData.password && formData.password.trim()) {
      pasteData.password = formData.password.trim();
    }

    if (formData.max_views && parseInt(formData.max_views) > 0) {
      pasteData.max_views = parseInt(formData.max_views);
    }

    // 始终包含 is_public 字段（布尔值）
    if (typeof formData.is_public === "boolean") {
      pasteData.is_public = formData.is_public;
    }

    // 处理过期时间
    const expiryHours = parseInt(formData.expiry_time);
    if (expiryHours > 0) {
      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + expiryHours);
      pasteData.expires_at = expiresAt.toISOString();
    }

    log.debug("创建分享，数据:", pasteData);

    // 调用领域 service，统一返回 slug
    const slug = await pasteService.createPaste(pasteData);
    log.debug("创建分享结果 slug:", slug);

    // 构建分享链接
    shareLink.value = `${window.location.origin}/paste/${slug}`;
    currentSharePassword.value = formData.password || "";

    // 启动倒计时
    if (shareLinkRef.value) {
      shareLinkRef.value.startCountdown();
    }

    // 重置表单
    if (formRef.value) {
      formRef.value.resetForm();
    }

    handleStatusMessage(t("markdown.messages.createSuccess"), { key: "create-share", type: "success", duration: 3500 });
  } catch (error) {
    log.error("保存失败:", error);

    // 根据错误消息内容进行分类处理
    if (error.message && error.message.includes("已被占用")) {
      handleStatusMessage(t("markdown.messages.linkOccupied"), { key: "create-share", type: "error", duration: 4000 });
    } else if (error.message && error.message.includes("权限")) {
      handleStatusMessage(t("common.noPermission"), { key: "create-share", type: "error", duration: 4000 });
    } else if (error.message && error.message.includes("内容过大")) {
      handleStatusMessage(t("markdown.messages.contentTooLarge"), { key: "create-share", type: "error", duration: 4000 });
    } else {
      handleStatusMessage(`${t("markdown.messages.createFailed")}: ${error.message || t("markdown.messages.unknownError")}`, { key: "create-share", type: "error", duration: 4000 });
    }
  } finally {
    isSubmitting.value = false;
  }
};

// 自动保存
const autoSaveDebounce = useDebounceFn(() => {
  try {
    draftContent.value = editorContent.value;
  } catch (e) {
    log.warn(t("markdown.messages.autoSaveFailed"), e);
  }
}, 1000);

// 组件挂载
onMounted(async () => {
  // 恢复保存的内容
  try {
    if (draftContent.value) {
      editorContent.value = draftContent.value;
    }
  } catch (e) {
    log.warn(t("markdown.messages.restoreContentFailed"), e);
  }
});

// 组件卸载
onUnmounted(() => {
  stopClearSavingStatus();
  autoSaveDebounce.cancel?.();
});
</script>

<style scoped>
/* 大改版 B · 首页编辑器：大标题层级 + 编辑区玻璃大卡 + 大留白。
   脚本逐字未动，模板仅加语义 class；只引用 --cp-* token；
   统一缓动 cubic-bezier(.22,1,.36,1)；边界一律过渡色、无硬分割线。 */
.editor-container{
  --b-ease:cubic-bezier(.22,1,.36,1);
  color:var(--cp-text);
  max-width:76rem;
  min-height:700px;
  box-sizing:border-box;
  padding-top:clamp(1.75rem,5vw,3.5rem) !important;
  padding-bottom:clamp(2.5rem,6vw,4.5rem);
  gap:clamp(1rem,2.6vw,1.6rem);
  animation:b-page-in .6s var(--b-ease) both;
}
@keyframes b-page-in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
/* 页头：去掉硬 border-b，渐变光晕 + 渐变线淡出 */
.page-hero{position:relative;border-bottom:0 !important;padding-bottom:clamp(1.1rem,3vw,1.9rem) !important;margin-bottom:.25rem !important}
.page-hero::before{
  content:"";position:absolute;inset:-3.5rem -4rem auto;height:11rem;pointer-events:none;
  background:radial-gradient(34rem 10rem at 16% 30%,var(--cp-glow-a),transparent 65%),radial-gradient(26rem 9rem at 84% 8%,var(--cp-glow-b),transparent 65%);
  -webkit-mask-image:linear-gradient(180deg,#000,transparent);mask-image:linear-gradient(180deg,#000,transparent);
}
.page-hero::after{
  content:"";position:absolute;left:0;right:0;bottom:0;height:1px;pointer-events:none;
  background:linear-gradient(90deg,color-mix(in srgb,var(--cp-glow-b) 75%,transparent),color-mix(in srgb,var(--cp-border) 80%,transparent) 38%,transparent 92%);
}
.hero-row{position:relative;gap:1rem;flex-wrap:wrap}
.hero-title{
  margin:0;
  font-size:clamp(2rem,5.2vw,3.1rem) !important;line-height:1.08;font-weight:800 !important;letter-spacing:-.035em;
  background:linear-gradient(92deg,var(--cp-text) 30%,color-mix(in srgb,var(--cp-text) 55%,var(--cp-glow-b)));
  -webkit-background-clip:text;background-clip:text;color:transparent;
  transition:opacity .35s var(--b-ease);
}
/* 模式切换：玻璃胶囊 */
.mode-btn{
  flex:none;padding:.62rem 1.2rem !important;border-radius:999px !important;
  border:1px solid color-mix(in srgb,var(--cp-border) 85%,transparent);
  background:var(--cp-glass,var(--cp-surface)) !important;color:var(--cp-text-2) !important;
  font-size:.9rem !important;font-weight:650;white-space:normal;line-height:1.3;cursor:pointer;
  -webkit-backdrop-filter:blur(14px) saturate(1.5);backdrop-filter:blur(14px) saturate(1.5);
  box-shadow:var(--cp-elev-1);
  transition:color .3s var(--b-ease),background-color .3s var(--b-ease),transform .3s var(--b-ease),border-color .3s var(--b-ease);
}
.mode-btn:hover{color:var(--cp-text) !important;background:color-mix(in srgb,var(--cp-glow-a) 42%,transparent) !important;transform:translateY(-1px);border-color:color-mix(in srgb,var(--cp-glow-b) 55%,transparent)}
.mode-btn:active{transform:scale(.97)}
/* 编辑区玻璃大卡：全页视觉重心。
   注意：此处禁止 backdrop-filter/filter/transform——它们会为 Vditor 的
   position:fixed 全屏建立 containing block，使全屏锚在卡片而非视口。
   玻璃观感改由半透明渐变背景 + 渐变描边 + 阴影 + 顶部高光保留，边界过渡色不硬切。 */
.editor-card{
  position:relative;
  padding:clamp(.85rem,2.6vw,1.6rem);
  border:1px solid transparent;border-radius:var(--cp-radius-xl,30px);
  background:
    linear-gradient(168deg,color-mix(in srgb,var(--cp-surface) 96%,transparent),color-mix(in srgb,var(--cp-glow-a) 22%,var(--cp-surface))) padding-box,
    linear-gradient(140deg,color-mix(in srgb,var(--cp-glow-b) 80%,transparent),color-mix(in srgb,var(--cp-border) 85%,transparent) 42%,color-mix(in srgb,var(--cp-glow-c) 65%,transparent)) border-box;
  box-shadow:var(--cp-elev-2),0 24px 64px -28px color-mix(in srgb,var(--cp-glow-b) 60%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 22%,transparent);
  transition:box-shadow .5s var(--b-ease);
}
.editor-card::before{
  content:"";position:absolute;inset:0 0 auto;height:120px;border-radius:inherit;pointer-events:none;
  background:linear-gradient(180deg,color-mix(in srgb,var(--cp-glow-a) 44%,transparent),transparent);
  -webkit-mask-image:linear-gradient(180deg,#000,transparent);mask-image:linear-gradient(180deg,#000,transparent);
}
.editor-card:focus-within{box-shadow:var(--cp-elev-2),0 0 0 4px color-mix(in srgb,var(--cp-glow-a) 50%,transparent),0 24px 64px -28px color-mix(in srgb,var(--cp-glow-b) 65%,transparent)}
/* 表单/分享区与编辑卡同层级语言（子组件根元素经 scoped 类命中时生效） */
.form-input{
  width:100%;max-width:100%;padding:.8rem 1rem;
  background:var(--cp-glass,var(--cp-surface));border:1px solid var(--cp-border);color:var(--cp-text);
  border-radius:var(--cp-radius-lg,16px);font-size:1rem;outline:none;
  transition:border-color .3s var(--b-ease),box-shadow .3s var(--b-ease),background-color .3s var(--b-ease);
}
.form-input:focus{border-color:color-mix(in srgb,var(--cp-glow-b) 85%,transparent);box-shadow:0 0 0 4px color-mix(in srgb,var(--cp-glow-a) 55%,transparent)}
.form-label{display:block;margin-bottom:.5rem;font-size:.875rem;color:var(--cp-text-2);font-weight:650}
.btn-primary{
  display:inline-flex;align-items:center;justify-content:center;padding:.8rem 1.6rem;font-weight:700;
  border:0;border-radius:999px;background:var(--cp-brand-grad);color:#fff;cursor:pointer;
  box-shadow:0 14px 32px color-mix(in srgb,var(--cp-glow-b) 58%,transparent);
  transition:transform .35s var(--b-ease),filter .35s var(--b-ease),box-shadow .35s var(--b-ease),opacity .35s var(--b-ease);
}
.btn-primary:hover{filter:brightness(1.06);transform:translateY(-1.5px)}
.btn-primary:active{transform:scale(.98)}
.btn-primary:disabled{opacity:.65;cursor:not-allowed;transform:none}
.share-link-box{
  animation:b-slide-down .5s var(--b-ease) both;
  background:linear-gradient(168deg,color-mix(in srgb,var(--cp-surface) 94%,transparent),color-mix(in srgb,var(--cp-surface) 80%,transparent));
  border:1px solid color-mix(in srgb,var(--cp-border) 85%,transparent);
  -webkit-backdrop-filter:blur(20px) saturate(1.55);backdrop-filter:blur(20px) saturate(1.55);
  box-shadow:var(--cp-elev-1);border-radius:var(--cp-radius-xl,26px);padding:1.25rem;
}
.link-text{text-decoration:none;word-break:break-all;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.link-text:hover{text-decoration:underline}
.mt-4{animation:b-slide-down .5s var(--b-ease) both}
@keyframes b-slide-down{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
#copyFormatMenu{
  min-width:190px;background:var(--cp-surface);border:1px solid color-mix(in srgb,var(--cp-border) 85%,transparent);
  border-radius:var(--cp-radius-lg,18px);box-shadow:var(--cp-elev-2);
  -webkit-backdrop-filter:blur(20px) saturate(1.55);backdrop-filter:blur(20px) saturate(1.55);
  transition:opacity .3s var(--b-ease),transform .3s var(--b-ease);transform-origin:top left;
}
#copyFormatMenu div{transition:background-color .3s var(--b-ease)}
/* 旧工具类兜底映射 */
.border-gray-700,.border-gray-200{border-color:transparent}
.bg-gray-700,.bg-gray-100{background:var(--cp-track)}
.text-gray-200,.text-gray-700{color:var(--cp-text-2)}
.hover\:bg-gray-600:hover,.hover\:bg-gray-200:hover{background:color-mix(in srgb,var(--cp-glow-a) 42%,transparent)}
@media(max-width:640px){
  .editor-container{padding-left:.55rem;padding-right:.55rem;padding-top:1.4rem !important;width:100%;overflow-x:hidden;min-height:0}
  .editor-card{padding:.65rem;border-radius:var(--cp-radius-lg,24px)}
  .form-input,.form-label{width:100%;max-width:100%}
  .form-group{margin-bottom:.75rem}
  .share-link-box{max-width:100%;overflow-x:hidden;padding:1rem}
  .mode-btn{padding:.55rem 1rem !important}
}
@media(prefers-reduced-motion:reduce){
  .editor-container,.share-link-box,.mt-4{animation:none}
  .mode-btn,.btn-primary,.editor-card{transition:none}
}
</style>
