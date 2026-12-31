<template>
  <div class="vditor-editor-wrapper">
    <!-- 工具栏操作提示（无选区/无光标时给出反馈，不再静默无响应） -->
    <div v-if="toolbarHint" class="cp-toolbar-hint" role="status">{{ toolbarHint }}</div>
    <!-- 纯文本编辑器 (在纯文本模式下显示) -->
    <textarea
      v-if="isPlainTextMode"
      :class="[
        'w-full p-4 font-mono text-base border rounded-lg resize-y focus:outline-none focus:ring-2',
        miniMode ? 'h-[250px]' : 'h-[600px]',
        darkMode ? 'bg-gray-800 border-gray-700 text-gray-100 focus:ring-primary-600' : 'bg-white border-gray-300 text-gray-900 focus:ring-primary-500',
      ]"
      v-model="plainTextContent"
      :placeholder="placeholder || $t('markdown.plainTextPlaceholder')"
      @input="syncContentFromPlainText"
    ></textarea>

    <!-- Markdown编辑器 (在Markdown模式下显示) -->
    <div v-else :id="vditorId" class="w-full border rounded-lg" :class="darkMode ? 'border-gray-700' : 'border-gray-200'"></div>

    <!-- 确认对话框：用于“清空内容”等需要二次确认的操作 -->
    <ConfirmDialog
      v-bind="dialogState"
      @confirm="handleConfirm"
      @cancel="handleCancel"
    />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import { useBreakpoints, breakpointsTailwind } from "@vueuse/core";
import { loadVditor, VDITOR_ASSETS_BASE } from "@/utils/vditorLoader.js";
import ConfirmDialog from "@/components/common/dialogs/ConfirmDialog.vue";
import { useConfirmDialog } from "@/composables/core/useConfirmDialog.js";
import { createLogger } from "@/utils/logger.js";

// 国际化函数
const { t } = useI18n();
const breakpoints = useBreakpoints(breakpointsTailwind);
const isMobileScreen = breakpoints.smaller("md"); // < 768px
const { dialogState, confirm, handleConfirm, handleCancel } = useConfirmDialog();
const log = createLogger("VditorUnified");

// 优化的表情配置
const getOptimizedEmojis = () => ({
  // 基本表情 (20个)
  smile: "😊",
  joy: "😂",
  laughing: "😆",
  wink: "😉",
  heart_eyes: "😍",
  thinking: "🤔",
  worried: "😟",
  cry: "😢",
  angry: "😠",
  sunglasses: "😎",
  // 手势表情 (10个)
  thumbsup: "👍",
  thumbsdown: "👎",
  ok_hand: "👌",
  clap: "👏",
  muscle: "💪",
  // 心形表情 (5个)
  heart: "❤️",
  yellow_heart: "💛",
  green_heart: "💚",
  blue_heart: "💙",
  broken_heart: "💔",
  // 符号表情 (10个)
  check: "✅",
  x: "❌",
  warning: "⚠️",
  question: "❓",
  exclamation: "❗",
  star: "⭐",
  fire: "🔥",
  zap: "⚡",
  rocket: "🚀",
  bulb: "💡",
});

// Props
const props = defineProps({
  darkMode: {
    type: Boolean,
    default: false,
  },
  isPlainTextMode: {
    type: Boolean,
    default: false,
  },
  modelValue: {
    type: String,
    default: "",
  },
  miniMode: {
    type: Boolean,
    default: false,
  },
  placeholder: {
    type: String,
    default: "",
  },
});

// Emits
const emit = defineEmits(["update:modelValue", "editor-ready", "content-change", "import-file", "clear-content", "show-copy-formats"]);

const confirmClearContent = () => {
  confirm({
    title: t("common.dialogs.warningTitle"),
    message: t("markdown.messages.confirmClearContent"),
    confirmType: "warning",
    darkMode: props.darkMode,
  }).then((ok) => {
    if (ok) emit("clear-content");
  });
};

// 编辑器实例
let editor = null;
// 组件卸载标记
let isUnmounted = false;
// 每个组件实例一个唯一 id，避免多个 VditorUnified 同屏时 id 冲突
const vditorId = `vditor-${Math.random().toString(16).slice(2)}-${Date.now()}`;

// 纯文本内容
const plainTextContent = ref("");
// 原始纯文本内容（保留格式）
const originalPlainTextContent = ref("");

// 内容变化缓存
let lastKnownValue = "";

// 工具栏提示（自动消失）
const toolbarHint = ref("");
let toolbarHintTimer = null;
const showToolbarHint = (msg) => {
  toolbarHint.value = msg;
  clearTimeout(toolbarHintTimer);
  toolbarHintTimer = setTimeout(() => (toolbarHint.value = ""), 2600);
};

// 字数统计：不含空白与 Markdown 标记（Vditor 自带 text 计数含标记与行号，口径不准）
const countWords = (md) => {
  const text = String(md || "")
    .replace(/^\s*(```|~~~).*$/gm, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_~`#>|]/g, "")
    .replace(/\s+/g, "");
  return [...text].length;
};
const updateCounter = () => {
  const el = document.getElementById(vditorId)?.querySelector(".vditor-counter");
  if (el && editor && typeof editor.getValue === "function") {
    el.textContent = `${countWords(editor.getValue())} 字`;
    el.setAttribute("aria-label", "字数（不含空白与 Markdown 标记）");
    el.title = "字数（不含空白与 Markdown 标记）";
  }
};

// IR/WYSIWYG 会自动补闭合围栏，用户再手动敲一个闭合围栏会多出空块：
// 围栏行数为奇数且文末是紧贴上一闭合围栏的游离围栏时，去掉它（SV 模式不处理）
const cleanDanglingFence = (content) => {
  const mode = editor?.getCurrentMode?.();
  if (mode !== "ir" && mode !== "wysiwyg") return content;
  const lines = String(content || "").split("\n");
  let last = lines.length - 1;
  while (last >= 0 && lines[last].trim() === "") last -= 1;
  if (last < 1 || lines[last].trim() !== "```" || lines[last - 1].trim() !== "```") return content;
  const fenceCount = lines.filter((l) => /^\s*(```|~~~)/.test(l)).length;
  if (fenceCount % 2 === 0) return content;
  lines.splice(last, 1);
  return lines.join("\n");
};

// 工具栏 tooltip 补齐 + 公众号/知乎等按钮补 title（重挂载后同样生效）
const TOOLBAR_LABELS = {
  emoji: "表情", headings: "标题", bold: "加粗", italic: "斜体", strike: "删除线", link: "链接",
  list: "无序列表", "ordered-list": "有序列表", check: "任务列表", outdent: "减少缩进", indent: "增加缩进",
  quote: "引用", line: "分割线", code: "代码块", "inline-code": "行内代码",
  "insert-before": "在上方插入行", "insert-after": "在下方插入行", table: "表格",
  undo: "撤销", redo: "重做", fullscreen: "全屏", "edit-mode": "编辑模式", both: "分屏预览",
  outline: "大纲", preview: "预览", export: "导出", help: "帮助",
  desktop: "桌面预览", tablet: "平板预览", mobile: "手机预览", "mp-wechat": "复制到公众号", zhihu: "复制到知乎",
};
const enhanceToolbar = () => {
  const container = document.getElementById(vditorId);
  if (!container) return;
  container.querySelectorAll(".vditor-toolbar button, .vditor-preview__action button").forEach((btn) => {
    const type = btn.getAttribute("data-type") || "";
    const label = btn.getAttribute("aria-label") || btn.title || TOOLBAR_LABELS[type];
    if (label) {
      btn.setAttribute("aria-label", label);
      btn.title = label;
    }
  });
  updateCounter();
};

// 工具栏点击拦截：无光标时提示并聚焦；无选区插入链接时给可见占位文字
const NEEDS_CURSOR = ["bold", "italic", "strike", "link", "list", "ordered-list", "check", "quote", "code", "inline-code", "table", "line", "headings", "emoji", "insert-before", "insert-after", "outdent", "indent"];
// 进入全屏前的滚动位置与编辑器高度，必须在 Vditor 给容器加
// .vditor--fullscreen（position:fixed 脱离文档流）之前捕获：
// class 一生效页面高度骤减，浏览器先把 scrollY 钳制回顶部附近，
// 之后（MutationObserver 里）再读 window.scrollY 读到的已是钳制后的值，
// 这正是第四轮 rAF 恢复滚动位置始终失败的原因。
let preFullscreenScrollY = null;
let preFullscreenHeight = null;
const onToolbarClickCapture = (e) => {
  const btn = e.target.closest?.(".vditor-toolbar button[data-type]");
  if (!btn || !editor) return;
  const type = btn.getAttribute("data-type");
  const container = document.getElementById(vditorId);
  if (type === "fullscreen" && container && !container.classList.contains("vditor--fullscreen")) {
    // 捕获阶段先于 Vditor 自身的点击处理，此时容器仍在文档流中
    preFullscreenScrollY = window.scrollY;
    preFullscreenHeight = container.offsetHeight;
    // 若这次点击最终没进入全屏，清掉预存值避免下次误用
    setTimeout(() => {
      if (!container.classList.contains("vditor--fullscreen")) {
        preFullscreenScrollY = null;
        preFullscreenHeight = null;
      }
    }, 600);
  }
  const sel = window.getSelection();
  const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  const inEditor = !!(range && container && container.contains(range.startContainer) && !btn.contains(range.startContainer));
  if (!inEditor && NEEDS_CURSOR.includes(type)) {
    showToolbarHint("请先点击编辑区放置光标（或选中文字），再使用工具栏");
    editor.focus?.();
    return;
  }
  if (type === "link" && inEditor && range.collapsed && typeof editor.insertMD === "function") {
    e.preventDefault();
    e.stopPropagation();
    editor.insertMD("[链接文字](https://)");
    showToolbarHint("已插入链接占位，请把「链接文字」和地址改成你的内容");
  } else if (["bold", "italic", "strike", "inline-code"].includes(type) && inEditor && range.collapsed) {
    showToolbarHint("未选中文字：已插入格式标记，在标记中间输入即可");
  }
};

// 退出全屏：复用 Vditor 全屏按钮自身的切换逻辑（图标、body overflow、zIndex 一并还原），
// 避免手工摘 class 与 Vditor 内部状态不一致。
let lastEscHandledAt = 0;
// 注意：Vditor 把 .vditor 与 .vditor--fullscreen 类加在 #vditorId 元素自身
// （initUI 清空其 innerHTML 并 addClass），不是子孙节点；查全屏必须先查自身，
// 只用 querySelector 查子孙永远找不到，这正是上一轮 Esc 无反应的根因。
const getFullscreenEl = () => {
  const container = document.getElementById(vditorId);
  if (!container) return null;
  if (container.classList.contains("vditor--fullscreen")) return container;
  return container.querySelector(".vditor--fullscreen");
};
const exitFullscreen = () => {
  const vditorEl = getFullscreenEl();
  if (!vditorEl) return false;
  const btn = vditorEl.querySelector('.vditor-toolbar button[data-type="fullscreen"]');
  if (btn) {
    btn.click();
  } else {
    vditorEl.classList.remove("vditor--fullscreen");
    vditorEl.style.zIndex = "";
    document.body.style.overflow = "";
  }
  return true;
};

// Esc 处理：下拉/表情/标题等面板开着时先关面板，再按一次才退出全屏。
// 返回是否已处理（关了面板或退了全屏）。
const getOpenPanels = (container) =>
  [...container.querySelectorAll(".vditor-panel, .vditor-hint")].filter((el) => {
    // 本组件转 fixed 的面板带 data-cp-panel-fixed 标记，打开状态以标记为准，
    // 不依赖计算样式/几何（标题面板曾被漏检，Esc 直接退全屏且面板仍开）。
    if (el.dataset.cpPanelFixed) return true;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return cs.display !== "none" && cs.visibility !== "hidden" && rect.height > 0 && rect.width > 0;
  });
const handleEsc = () => {
  const container = document.getElementById(vditorId);
  if (!container) return false;
  const openPanels = getOpenPanels(container);
  if (openPanels.length) {
    openPanels.forEach((el) => (el.style.display = "none"));
    lastEscHandledAt = Date.now();
    return true;
  }
  if (exitFullscreen()) {
    lastEscHandledAt = Date.now();
    return true;
  }
  return false;
};

// Esc 必须在捕获阶段拦截：Vditor 自身 hotkey（编辑区获焦时调 options.esc）
// 与冒泡到 window 的兜底监听顺序不可靠，标题面板开着时曾同按既退全屏又留面板。
// 捕获阶段先于 Vditor 处理并 stopPropagation，一次按键只做一件事：
// 有面板先关面板（全屏/非全屏一致），无面板且全屏才退出；都不是则放行不拦截。
const onWindowKeydown = (e) => {
  if (e.key !== "Escape" || e.isComposing || e.defaultPrevented) return;
  if (dialogState.isOpen) return;
  const container = document.getElementById(vditorId);
  if (!container) return;
  const inContainer =
    e.target === document.body || e.target === container || container.contains(e.target);
  if (!inContainer && !getFullscreenEl()) return;
  if (!getOpenPanels(container).length && !getFullscreenEl()) return;
  e.preventDefault();
  e.stopPropagation();
  handleEsc();
};

// 全屏时把编辑器元素移到 body 下、退出时还原回原位。
// 祖先链（shell-main 的 overflow-x:clip + 入场动画填充帧、editor-container 入场动画、
// 各层玻璃/层叠上下文）会锚定或裁切 position:fixed，逐个中和属性已实测不可靠；
// 移到 body 后 fixed 直接相对视口，三处挂载（首页/文本查看/后台设置）统一生效。
// 移动 DOM 节点不影响 Vditor 内部引用与已绑定的事件监听。
let fullscreenObserver = null;
let fullscreenPlaceholder = null;
const restoreFromFullscreenHost = () => {
  const container = document.getElementById(vditorId);
  if (container && fullscreenPlaceholder?.parentNode) {
    fullscreenPlaceholder.parentNode.insertBefore(container, fullscreenPlaceholder);
    fullscreenPlaceholder.remove();
  }
  fullscreenPlaceholder = null;
};
const syncFullscreenHost = () => {
  const container = document.getElementById(vditorId);
  if (!container) return;
  const isFullscreen = container.classList.contains("vditor--fullscreen");
  if (isFullscreen && container.parentNode !== document.body) {
    // 占位块保留编辑器原高度：全屏期间页面高度不变，滚动位置不被钳制，
    // 退出时天然回到原处；注释节点零高度会让页面塌缩、scrollY 被钳到顶部。
    fullscreenPlaceholder = document.createElement("div");
    fullscreenPlaceholder.setAttribute("aria-hidden", "true");
    fullscreenPlaceholder.dataset.cpVditorFullscreenAnchor = "1";
    const cs = getComputedStyle(container);
    fullscreenPlaceholder.style.cssText =
      `height:${preFullscreenHeight ?? 0}px;width:100%;visibility:hidden;` +
      `margin-top:${cs.marginTop};margin-bottom:${cs.marginBottom};`;
    container.parentNode.insertBefore(fullscreenPlaceholder, container);
    document.body.appendChild(container);
    window.dispatchEvent(new Event("resize"));
  } else if (!isFullscreen && fullscreenPlaceholder) {
    restoreFromFullscreenHost();
    window.dispatchEvent(new Event("resize"));
    // 兜底恢复进入前的滚动位置：html 有 scroll-behavior:smooth，
    // 必须 behavior:"instant" 立即到位；双 rAF 等布局稳定后再校准一次。
    if (preFullscreenScrollY != null) {
      const y = preFullscreenScrollY;
      preFullscreenScrollY = null;
      preFullscreenHeight = null;
      const restore = () => {
        if (Math.abs(window.scrollY - y) > 2) {
          window.scrollTo({ top: y, left: 0, behavior: "instant" });
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(restore));
      setTimeout(restore, 80);
    }
  }
};
const observeFullscreen = () => {
  const container = document.getElementById(vditorId);
  if (!container || fullscreenObserver) return;
  fullscreenObserver = new MutationObserver(syncFullscreenHost);
  fullscreenObserver.observe(container, { attributes: true, attributeFilter: ["class"] });
};

// 工具栏面板（表情/标题/导出/编辑模式等 .vditor-panel 与 .vditor-hint）防裁切：
// 面板原为工具栏项内 absolute 定位，会被祖先 overflow（窄屏工具栏 overflow-x:auto、
// wrapper overflow:hidden）裁切，或被内容区层叠盖住，宽窄视口/全屏均有复现。
// 面板打开时转 position:fixed 并保留其几何位置（钳制在视口内），fixed 脱离
// overflow 裁切；若祖先有 transform/filter/backdrop-filter 等 containing-block
// 制造者，fixed 相对该祖先定位，坐标需减去祖先 rect 补偿。关闭时还原内联样式。
let panelObserver = null;
let panelRaf = 0;
const panelOriginalStyle = new WeakMap();
const findContainingBlock = (el) => {
  let node = el.parentElement;
  while (node && node !== document.body) {
    const cs = getComputedStyle(node);
    if (
      cs.transform !== "none" || cs.filter !== "none" || cs.perspective !== "none" ||
      (cs.backdropFilter && cs.backdropFilter !== "none") ||
      /transform|filter|perspective/.test(cs.willChange || "") ||
      /layout|paint|strict|content/.test(cs.contain || "")
    ) return node;
    node = node.parentElement;
  }
  return null;
};
const positionPanelFixed = (panel) => {
  const rect = panel.getBoundingClientRect();
  if (!rect.height) return;
  if (!panelOriginalStyle.has(panel)) panelOriginalStyle.set(panel, panel.getAttribute("style") || "");
  const margin = 8;
  let left = rect.left;
  let top = rect.top;
  left = Math.max(margin, Math.min(left, window.innerWidth - rect.width - margin));
  if (top + rect.height > window.innerHeight - margin) {
    top = Math.max(margin, window.innerHeight - rect.height - margin);
  }
  const cb = findContainingBlock(panel);
  if (cb) {
    const cbRect = cb.getBoundingClientRect();
    left -= cbRect.left;
    top -= cbRect.top;
  }
  panel.style.position = "fixed";
  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(top)}px`;
  panel.style.right = "auto";
  panel.style.zIndex = "420";
  panel.style.maxWidth = `calc(100vw - ${margin * 2}px)`;
  panel.dataset.cpPanelFixed = "1";
};
const restorePanelStyle = (panel) => {
  if (!panel.dataset.cpPanelFixed) return;
  delete panel.dataset.cpPanelFixed;
  const original = panelOriginalStyle.get(panel);
  if (original) panel.setAttribute("style", original);
  else panel.removeAttribute("style");
  // 还原后 Vditor 的 display:none 必须保留，避免面板复活
  panel.style.display = "none";
};
const syncPanels = () => {
  const container = document.getElementById(vditorId);
  if (!container) return;
  container.querySelectorAll(".vditor-panel, .vditor-hint").forEach((panel) => {
    const cs = getComputedStyle(panel);
    const visible = cs.display !== "none" && cs.visibility !== "hidden";
    if (visible) {
      if (!panel.dataset.cpPanelFixed) positionPanelFixed(panel);
    } else if (panel.dataset.cpPanelFixed) {
      restorePanelStyle(panel);
    }
  });
};
const scheduleSyncPanels = () => {
  if (panelRaf) return;
  panelRaf = requestAnimationFrame(() => {
    panelRaf = 0;
    syncPanels();
  });
};
const repositionOpenPanels = () => {
  const container = document.getElementById(vditorId);
  if (!container) return;
  container.querySelectorAll(".vditor-panel[data-cp-panel-fixed], .vditor-hint[data-cp-panel-fixed]").forEach((panel) => {
    // 先清 fixed 标记按当前几何重算（滚动/缩放后按钮位置已变）
    delete panel.dataset.cpPanelFixed;
    const original = panelOriginalStyle.get(panel);
    if (original) panel.setAttribute("style", original);
    panel.style.display = "block";
    positionPanelFixed(panel);
  });
};
const observePanels = () => {
  const container = document.getElementById(vditorId);
  if (!container || panelObserver) return;
  panelObserver = new MutationObserver(scheduleSyncPanels);
  panelObserver.observe(container, { attributes: true, attributeFilter: ["style", "class"], subtree: true });
  window.addEventListener("resize", repositionOpenPanels);
  window.addEventListener("scroll", repositionOpenPanels, true);
};
const stopObservePanels = () => {
  panelObserver?.disconnect();
  panelObserver = null;
  if (panelRaf) cancelAnimationFrame(panelRaf);
  panelRaf = 0;
  window.removeEventListener("resize", repositionOpenPanels);
  window.removeEventListener("scroll", repositionOpenPanels, true);
};

// 获取编辑器配置
const getEditorConfig = () => {
  // 编辑器主题：只有 "classic" 和 "dark"
  const editorTheme = props.darkMode ? "dark" : "classic";
  // 内容主题：用于预览区域
  const contentTheme = props.darkMode ? "dark" : "light";

  // 检测是否为移动设备（按 Tailwind 断点：< 768）
  const isMobile = isMobileScreen.value;
  // Mini 模式：移动端使用即时渲染(ir)，桌面端使用分屏(sv)
  // 完整模式：移动端使用即时渲染(ir)，桌面端使用分屏(sv)
  const defaultMode = isMobile || props.miniMode ? "ir" : "sv";
  const enableOutline = !isMobile && !props.miniMode;

  // Mini 模式的简化工具栏
  const miniToolbar = [
    "bold",
    "italic",
    "strike",
    "|",
    "list",
    "ordered-list",
    "|",
    "link",
    "quote",
    "line",
    "|",
    "undo",
    "redo",
    {
      name: "clear-content-mini",
      icon: '<svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z"></path></svg>',
      tip: t("markdown.toolbar.clearContent"),
      click() {
        confirmClearContent();
      },
    },
    "|",
    "fullscreen",
    "edit-mode",
  ];

  // 完整工具栏
  const fullToolbar = [
    "emoji",
    "headings",
    "bold",
    "italic",
    "strike",
    "link",
    "|",
    "list",
    "ordered-list",
    "check",
    "outdent",
    "indent",
    "|",
    "quote",
    "line",
    "code",
    "inline-code",
    "insert-before",
    "insert-after",
    "|",
    // "upload",
    "table",
    "|",
    "undo",
    "redo",
    "|",
    {
      name: "import-markdown",
      icon: '<svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M5,20H19V18H5M19,9H15V3H9V9H5L12,16L19,9Z"></path></svg>',
      tip: t("markdown.toolbar.importFile"),
      click() {
        emit("import-file");
      },
    },
    {
      name: "clear-content",
      icon: '<svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z"></path></svg>',
      tip: t("markdown.toolbar.clearContent"),
      click() {
        confirmClearContent();
      },
    },
    {
      name: "copy-formats",
      icon: '<svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M19,21H8V7H19M19,5H8A2,2 0 0,0 6,7V21A2,2 0 0,0 8,23H19A2,2 0 0,0 21,21V7A2,2 0 0,0 19,5M16,1H4A2,2 0 0,0 2,3V17H4V3H16V1Z"></path></svg>',
      tip: t("markdown.toolbar.copyFormats"),
      click(event) {
        // 获取按钮位置信息
        const buttonElement = event.target.closest(".vditor-tooltipped");
        if (buttonElement) {
          const rect = buttonElement.getBoundingClientRect();
          emit("show-copy-formats", {
            x: rect.left,
            y: rect.bottom + 5,
          });
        } else {
          emit("show-copy-formats");
        }
      },
    },
    "|",
    "fullscreen",
    "edit-mode",
    "both",
    "outline",
    "preview",
    "export",
    "help",
  ];

  return {
    height: props.miniMode ? 220 : Math.min(520, Math.round(window.innerHeight*0.62)),
    minHeight: props.miniMode ? 200 : 400,
    width: "100%",
    mode: defaultMode, // 保持原有的响应式模式逻辑
    theme: editorTheme,
    cdn: VDITOR_ASSETS_BASE,
    resize: {
      enable: true,
      position: "bottom",
    },
    counter: {
      enable: !props.miniMode, // Mini 模式不显示计数器
      type: "text",
      after: () => updateCounter(),
    },
    tab: "\t",
    indent: {
      tab: "\t",
      codeBlock: 4,
    },
    preview: {
      delay: 100, // 近即时预览（原 800ms 明显滞后）
      maxWidth: 800,
      mode: "both",
      theme: {
        current: contentTheme,
        path: `${VDITOR_ASSETS_BASE}/dist/css/content-theme`,
      },
      hljs: {
        lineNumber: !props.miniMode, // Mini 模式不显示行号
        style: props.darkMode ? "vs2015" : "github",
        js: `${VDITOR_ASSETS_BASE}/dist/js/highlight.js/third-languages.js`,
        css: (style) => `${VDITOR_ASSETS_BASE}/dist/js/highlight.js/styles/${style}.min.css`,
      },
      actions: props.miniMode ? [] : ["desktop", "tablet", "mobile", "mp-wechat", "zhihu"],
      markdown: {
        toc: !props.miniMode, // Mini 模式不需要目录
        mark: true,
        footnotes: !props.miniMode,
        autoSpace: true,
        listStyle: true,
        task: true,
        paragraphBeginningSpace: true,
        fixTermTypo: true,
        media: !props.miniMode, // Mini 模式不需要媒体支持
        mermaid: {
          theme: props.darkMode ? "dark" : "default",
          useMaxWidth: false,
        },
      },
      math: {
        engine: "KaTeX",
        inlineDigit: true,
      },
    },
    typewriterMode: !props.miniMode, // Mini 模式关闭打字机模式
    outline: {
      enable: enableOutline,
      position: "left",
    },
    hint: {
      delay: 200,
      emoji: props.miniMode ? {} : getOptimizedEmojis(), // Mini 模式简化表情
    },
    toolbar: props.miniMode ? miniToolbar : fullToolbar,
    placeholder: props.placeholder || t("markdown.editorPlaceholder"),
    cache: props.miniMode
      ? {
          enable: false,
        }
      : {
          enable: true,
          id: "cloudpaste-editor",
          after: (html) => {
            // 缓存后的回调，可以进行一些清理工作
            return html;
          },
        },
    upload: props.miniMode
      ? false
      : {
          accept: "image/*,.zip,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx",
          token: "",
          linkToImgUrl: "/api/fetch?url=",
          filename(name) {
            return name.replace(/\W/g, "");
          },
        },
    // Esc 退出全屏（面板开着时先关面板，见 handleEsc）
    esc: () => {
      handleEsc();
    },
    after: () => {
      enhanceToolbar();
      emit("editor-ready", editor);
    },
    input: () => {
      try {
        if (editor && editor.getValue && typeof editor.getValue === "function") {
          let content = editor.getValue();
          const cleaned = cleanDanglingFence(content);
          if (cleaned !== content) {
            content = cleaned;
            editor.setValue(content);
            editor.focus?.();
          }
          if (content !== lastKnownValue) {
            lastKnownValue = content;
            emit("update:modelValue", content);
            emit("content-change", content);
          }
        }
      } catch (error) {
        log.error("获取编辑器内容时出错:", error);
      }
    },
    customKeymap: {
      Tab: () => {
        return false;
      },
    },
  };
};

// 初始化编辑器
const initEditor = async () => {
  if (isUnmounted) return;
  const vditorContainer = document.getElementById(vditorId);
  if (!vditorContainer) {
    log.error("找不到vditor容器元素，无法初始化编辑器");
    return;
  }

  try {
    // 懒加载Vditor
    const VditorConstructor = await loadVditor();

    // 使用配置函数获取编辑器配置
    const config = getEditorConfig();

    if (isUnmounted) return;
    editor = new VditorConstructor(vditorId, config);
    observeFullscreen();
    observePanels();
    if (!vditorContainer.dataset.cpToolbarBound) {
      vditorContainer.dataset.cpToolbarBound = "1";
      vditorContainer.addEventListener("click", onToolbarClickCapture, true);
    }
  } catch (error) {
    log.error("Vditor编辑器初始化失败:", error);
  }
};

// 安全设置编辑器内容
const safeSetValue = (content) => {
  if (!editor || !editor.setValue || typeof editor.setValue !== "function") return;

  setTimeout(() => {
    if (editor && editor.setValue && typeof editor.setValue === "function") {
      try {
        editor.setValue(content);
      } catch (error) {
        log.error("设置编辑器内容失败:", error);
      }
    }
  }, 500);
};

// 同步纯文本内容
const syncContentFromPlainText = () => {
  originalPlainTextContent.value = plainTextContent.value;
  emit("update:modelValue", plainTextContent.value);
  emit("content-change", plainTextContent.value);
};

// 获取编辑器内容
const getValue = () => {
  if (props.isPlainTextMode) {
    return originalPlainTextContent.value || plainTextContent.value;
  } else if (editor && editor.getValue && typeof editor.getValue === "function") {
    try {
      return editor.getValue();
    } catch (error) {
      log.error("获取编辑器内容时出错:", error);
      return "";
    }
  }
  return "";
};

// 设置编辑器内容
const setValue = (content) => {
  // 始终先同步内部的纯文本状态
  plainTextContent.value = content;
  originalPlainTextContent.value = content;

  // 在 Markdown 模式下，通过 safeSetValue 进行延迟、容错的写入
  if (!props.isPlainTextMode) {
    safeSetValue(content);
  }
};

// 获取HTML内容
const getHTML = () => {
  if (editor && editor.getHTML && typeof editor.getHTML === "function") {
    try {
      return editor.getHTML();
    } catch (error) {
      log.error("获取HTML内容时出错:", error);
      return "";
    }
  }
  return "";
};

// 清空内容
const clearContent = () => {
  // Markdown 模式下，同样通过 safeSetValue 清空，避免在销毁/重建期间直接访问实例内部状态
  if (!props.isPlainTextMode) {
    safeSetValue("");
  }
  plainTextContent.value = "";
  originalPlainTextContent.value = "";
  emit("update:modelValue", "");
  emit("content-change", "");
};

// 监听内容变化
watch(
  () => props.modelValue,
  (newValue) => {
    // 避免不必要的getValue()调用
    if (newValue !== lastKnownValue) {
      setValue(newValue);
      lastKnownValue = newValue;
    }
  },
  { immediate: true }
);

// 监听暗色模式变化
watch(
  () => props.darkMode,
  async (newDarkMode, oldDarkMode) => {
    if (!props.isPlainTextMode && editor && newDarkMode !== oldDarkMode) {
      try {
        let currentValue = "";

        // 安全地获取当前内容
        if (editor && editor.getValue && typeof editor.getValue === "function") {
          try {
            currentValue = editor.getValue();
          } catch (e) {
            log.warn("获取编辑器内容失败，使用空内容:", e);
            currentValue = "";
          }
        }

        // 重新初始化编辑器以应用新主题
        if (editor.destroy) {
          editor.destroy();
        }
        editor = null;

        await initEditor();

        // 设置内容
        if (currentValue) {
          safeSetValue(currentValue);
        }
      } catch (error) {
        log.error("切换主题时出错:", error);
      }
    }
  }
);

// 监听模式切换
watch(
  () => props.isPlainTextMode,
  async (newMode, oldMode) => {
    if (newMode && oldMode !== newMode) {
      // 切到纯文本：先把 Markdown 编辑器当前正文同步过来，避免丢内容
      try {
        const cur = editor && typeof editor.getValue === "function" ? editor.getValue() : (props.modelValue || "");
        plainTextContent.value = cur;
        originalPlainTextContent.value = cur;
        lastKnownValue = cur;
      } catch (e) {
        plainTextContent.value = props.modelValue || plainTextContent.value;
      }
    }
    if (!newMode && oldMode !== newMode) {
      // 切换到Markdown模式
      await nextTick();

      if (editor) {
        try {
          if (editor.destroy) {
            editor.destroy();
          }
        } catch (e) {
          log.error("销毁编辑器时出错:", e);
        }
        editor = null;
      }

      // 切回 Markdown 时保留纯文本正文
      const preserved = plainTextContent.value || props.modelValue || "";
      // 初始化编辑器
      const initializeEditor = async () => {
        try {
          await initEditor();

          // 设置内容
          const contentToSet = preserved;
          if (contentToSet) {
            safeSetValue(contentToSet);
          }
        } catch (error) {
          log.error("初始化编辑器时出错:", error);
        }
      };

      if (window.requestIdleCallback) {
        window.requestIdleCallback(initializeEditor, { timeout: 1000 });
      } else {
        setTimeout(initializeEditor, 100);
      }
    }
  }
);

// 组件挂载
onMounted(async () => {
  window.addEventListener("keydown", onWindowKeydown, true);
  if (!props.isPlainTextMode) {
    await nextTick();

    // 使用requestIdleCallback优化初始化时机
    const initializeEditor = async () => {
      try {
        if (isUnmounted) return;
        await initEditor();

        // 设置初始内容
        if (props.modelValue && editor) {
          safeSetValue(props.modelValue);
        }
      } catch (error) {
        log.error("初始化编辑器时出错:", error);
      }
    };

    if (window.requestIdleCallback) {
      window.requestIdleCallback(initializeEditor, { timeout: 1000 });
    } else {
      // 降级方案
      setTimeout(initializeEditor, 100);
    }
  } else {
    plainTextContent.value = props.modelValue;
    originalPlainTextContent.value = props.modelValue;
  }
});

// 组件卸载
onUnmounted(() => {
  window.removeEventListener("keydown", onWindowKeydown, true);
  fullscreenObserver?.disconnect();
  fullscreenObserver = null;
  stopObservePanels();
  restoreFromFullscreenHost();
  document.body.style.overflow = "";
  isUnmounted = true;
  if (!props.isPlainTextMode && editor) {
    try {
      if (editor.destroy && editor.element) {
        editor.destroy();
      }
      editor = null;
    } catch (e) {
      log.warn("销毁编辑器时发生错误:", e);
      editor = null;
    }
  }
});

// 暴露方法
defineExpose({
  getValue,
  setValue,
  getHTML,
  clearContent,
  editor: () => editor,
});
</script>

<style scoped>
.vditor-editor-wrapper {
  width: 100%;
  position: relative;
}
.cp-toolbar-hint{position:absolute;top:52px;left:50%;transform:translateX(-50%);z-index:40;padding:.55rem 1rem;border-radius:999px;background:var(--cp-surface);border:1px solid var(--cp-border);backdrop-filter:blur(18px) saturate(1.5);box-shadow:var(--cp-elev-2);color:var(--cp-text);font-size:.85rem;white-space:nowrap;max-width:94%;overflow:hidden;text-overflow:ellipsis;animation:cp-hint-in var(--cp-dur) var(--cp-ease) both}
@keyframes cp-hint-in{from{opacity:0;transform:translate(-50%,-6px)}to{opacity:1;transform:translate(-50%,0)}}
/* 公众号/知乎按钮始终带文字标签（不依赖挂载时机） */
:deep(.vditor-preview__action button[data-type="mp-wechat"]),
:deep(.vditor-preview__action button[data-type="zhihu"]){display:inline-flex;align-items:center;gap:4px;width:auto;padding:0 8px}
:deep(.vditor-preview__action button[data-type="mp-wechat"]::after){content:"公众号";font-size:12px}
:deep(.vditor-preview__action button[data-type="zhihu"]::after){content:"知乎";font-size:12px}

/* 纯文本编辑器样式 */
textarea {
  resize: vertical;
  min-height: 220px;
  font-family: Consolas, Monaco, "Andale Mono", "Ubuntu Mono", monospace;
  line-height: 1.6;
  tab-size: 4;
  -moz-tab-size: 4;
  transition: border-color 0.2s, box-shadow 0.2s;
}

textarea:focus {
  outline: none;
}

/* 纯文本编辑器暗色模式 */
textarea.bg-gray-800 {
  color: #d4d4d4;
}

/* 预览区域的文字颜色 */
:deep(.vditor-reset) {
  color: v-bind('props.darkMode ? "#d4d4d4" : "#374151"') !important;
}

/* 表格暗色模式背景 */
:deep(.vditor-reset table),
:deep(.vditor-reset thead),
:deep(.vditor-reset tbody),
:deep(.vditor-reset tr),
:deep(.vditor-reset th),
:deep(.vditor-reset td) {
  background-color: v-bind('props.darkMode ? "transparent" : ""') !important;
  background: v-bind('props.darkMode ? "transparent" : ""') !important;
}

/* Vditor 玻璃化：工具栏胶囊 + 编辑区融入主题。
   wrapper 与工具栏禁止 backdrop-filter：前者会为 fixed 全屏建立 containing block
   使其锚在卡片，后者形成层叠上下文使下拉/表情/标题面板被预览区盖住。
   玻璃观感由半透明背景色 + 边框 + 阴影保留；工具栏抬升层级保证面板在预览区之上。 */
.vditor-editor-wrapper{border-radius:24px;overflow:hidden;border:1px solid var(--cp-border);background:radial-gradient(100% 40% at 50% 0%,var(--cp-glow-a),transparent 62%),var(--cp-surface);box-shadow:var(--cp-elev-1)}
:deep(.vditor){background:transparent !important;border:none !important;color:var(--cp-text);overflow:visible !important}
:deep(.vditor-toolbar){position:relative;z-index:30;background:color-mix(in srgb,var(--cp-glow-a) 26%,var(--cp-surface)) !important;border-bottom:1px solid var(--cp-border-soft) !important;padding:8px 10px !important}
:deep(.vditor-content){position:relative;z-index:1}
:deep(.vditor-panel){z-index:40 !important;background:var(--cp-popover-bg,var(--cp-surface)) !important;border:1px solid var(--cp-border) !important;box-shadow:var(--cp-elev-2) !important;color:var(--cp-text)}
:deep(.vditor-toolbar__item .vditor-tooltipped){border-radius:12px !important;background:var(--cp-track);border:1px solid var(--cp-border-soft);margin:2px;transition:background .25s var(--cp-ease),transform .25s var(--cp-ease)}
:deep(.vditor-toolbar__item .vditor-tooltipped:hover){background:var(--cp-brand-grad);transform:translateY(-1px)}
:deep(.vditor-toolbar__item svg){color:var(--cp-text)}
:deep(.vditor-toolbar__item .vditor-tooltipped:hover svg){color:#fff}
:deep(.vditor-content),:deep(.vditor-ir),:deep(.vditor-wysiwyg),:deep(.vditor-sv){background:transparent !important;color:var(--cp-text) !important}
:deep(.vditor-reset){color:var(--cp-text) !important}
:deep(.vditor-counter){background:transparent !important;color:var(--cp-text-2) !important}
</style>
