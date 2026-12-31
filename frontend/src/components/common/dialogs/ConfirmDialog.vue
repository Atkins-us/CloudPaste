<template>
  <Teleport to="body">
    <div v-if="isOpen" class="fixed inset-0 z-[170] overflow-auto bg-black bg-opacity-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" @click="handleBackdropClick">
      <div class="relative w-full max-w-md max-h-[92dvh] overflow-y-auto p-6 rounded-lg shadow-xl" :class="darkMode ? 'bg-gray-800' : 'bg-white'" @click.stop>
      <!-- 标题和内容 -->
      <div class="mb-4">
        <h3 class="text-lg font-semibold" :class="darkMode ? 'text-gray-100' : 'text-gray-900'">
          {{ title }}
        </h3>
        <p v-if="message" class="text-sm mt-1" :class="darkMode ? 'text-gray-400' : 'text-gray-500'">
          {{ message }}
        </p>
        <!-- 对象明细：单对象 detail / 批量 items 前几项，长名截断 + title tooltip 看全名 -->
        <div v-if="detail" class="cp-confirm-detail" :title="detail">{{ detail }}</div>
        <ul v-if="items && items.length" class="cp-confirm-items">
          <li v-for="(item, idx) in items" :key="idx" :title="item">{{ item }}</li>
          <li v-if="itemsTotal > items.length" class="cp-confirm-more">{{ t("common.dialogs.andMoreItems", { count: itemsTotal }) }}</li>
        </ul>
        <!-- 支持自定义内容插槽 -->
        <div v-if="$slots.content" class="text-sm mt-1" :class="darkMode ? 'text-gray-400' : 'text-gray-500'">
          <slot name="content"></slot>
        </div>
      </div>

      <!-- 按钮组 -->
      <div class="flex justify-end space-x-2">
        <button
          @click="handleCancel"
          :disabled="loading"
          class="px-4 py-2 rounded-md transition-colors"
          :class="[darkMode ? 'text-gray-300 hover:bg-gray-700' : 'text-gray-700 hover:bg-gray-100', loading ? 'opacity-50 cursor-not-allowed' : '']"
        >
          {{ displayCancelText }}
        </button>
        <button @click="handleConfirm" :disabled="loading" class="px-4 py-2 rounded-md text-white transition-colors flex items-center space-x-2" :class="confirmButtonClass">
          <!-- 加载状态图标 -->
          <IconRefresh v-if="loading" class="animate-spin h-4 w-4" aria-hidden="true" />
          <span>{{ loading ? displayLoadingText : displayConfirmText }}</span>
        </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed } from "vue";
import { onKeyStroke } from "@vueuse/core";
import { IconRefresh } from "@/components/icons";
import { useI18n } from "vue-i18n";

// 国际化
const { t } = useI18n();

const props = defineProps({
  isOpen: {
    type: Boolean,
    default: false,
  },
  title: {
    type: String,
    required: true,
  },
  message: {
    type: String,
    default: "",
  },
  // 单个操作对象名称（如文件名/文本标题），长名截断显示、title 看全名
  detail: {
    type: String,
    default: "",
  },
  // 批量操作对象名称（前几项），同上截断 + tooltip
  items: {
    type: Array,
    default: () => [],
  },
  // 批量总数，超过 items 长度时显示“等共 N 项”
  itemsTotal: {
    type: Number,
    default: 0,
  },
  confirmText: {
    type: String,
    default: "",
  },
  cancelText: {
    type: String,
    default: "",
  },
  confirmType: {
    type: String,
    default: "primary", // 'primary', 'danger', 'warning'
    validator: (value) => ["primary", "danger", "warning"].includes(value),
  },
  darkMode: {
    type: Boolean,
    default: false,
  },
  loading: {
    type: Boolean,
    default: false,
  },
  loadingText: {
    type: String,
    default: "",
  },
  allowBackdropClose: {
    type: Boolean,
    default: true,
  },
});

const emit = defineEmits(["confirm", "cancel", "close"]);

// 国际化文本计算属性
const displayConfirmText = computed(() => {
  return props.confirmText || t("common.dialogs.confirm");
});

const displayCancelText = computed(() => {
  return props.cancelText || t("common.dialogs.cancel");
});

const displayLoadingText = computed(() => {
  return props.loadingText || t("common.dialogs.processing");
});

// 确认按钮样式
const confirmButtonClass = computed(() => {
  const baseClass = "transition-colors";
  const loadingClass = props.loading ? "cursor-not-allowed" : "";

  switch (props.confirmType) {
    case "danger":
      return `${baseClass} ${props.loading ? "bg-red-500" : "bg-red-600 hover:bg-red-700"} ${loadingClass}`;
    case "warning":
      return `${baseClass} ${props.loading ? "bg-yellow-500" : "bg-yellow-600 hover:bg-yellow-700"} ${loadingClass}`;
    case "primary":
    default:
      return `${baseClass} ${props.loading ? "bg-primary-500" : props.darkMode ? "bg-primary-600 hover:bg-primary-700" : "bg-primary-500 hover:bg-primary-600"} ${loadingClass}`;
  }
});

// 事件处理
const handleConfirm = () => {
  if (props.loading) return;
  emit("confirm");
};

const handleCancel = () => {
  if (props.loading) return;
  emit("cancel");
  emit("close");
};

const handleBackdropClick = () => {
  if (props.allowBackdropClose && !props.loading) {
    handleCancel();
  }
};

// 键盘事件：ESC 取消，Enter 确认
onKeyStroke("Escape", () => {
  if (!props.isOpen || props.loading) return;
  handleCancel();
});
onKeyStroke("Enter", () => {
  // 危险操作不响应回车，避免误确认删除
  if (!props.isOpen || props.loading || props.confirmType === "danger") return;
  handleConfirm();
});
</script>

<style scoped>
/* 对象明细：主题 token 半透明底 + 渐变过渡边，长名单行截断（title 看全名） */
.cp-confirm-detail,.cp-confirm-items{
  margin-top:.65rem;padding:.6rem .8rem;border-radius:var(--cp-radius-lg,14px);
  background:linear-gradient(160deg,color-mix(in srgb,var(--cp-glow-a) 30%,transparent),color-mix(in srgb,var(--cp-surface) 82%,transparent));
  border:1px solid color-mix(in srgb,var(--cp-border) 80%,transparent);
  color:var(--cp-text);font-size:.875rem;font-weight:600;
}
.cp-confirm-detail{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cp-confirm-items{list-style:none}
.cp-confirm-items li{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:.14rem 0}
.cp-confirm-items .cp-confirm-more{color:var(--cp-text-2);font-weight:500}
</style>
