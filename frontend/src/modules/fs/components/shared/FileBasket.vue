<template>
  <div>
    <!-- 文件篮按钮 -->
    <button
      @click="toggleBasket"
      class="relative inline-flex items-center justify-center p-2 sm:px-4 sm:py-1.5 rounded-md sm:rounded-full transition-all duration-200 text-xs sm:text-sm font-medium shadow-sm hover:shadow-md active:scale-95"
      :class="darkMode ? 'bg-primary-600/90 hover:bg-primary-600 text-white' : 'bg-white hover:bg-gray-50 text-gray-700 border border-gray-200'"
      :title="basketTitle"
    >
      <!-- 文件篮图标 -->
      <IconShoppingCart size="sm" class="w-4 h-4 mr-1 sm:mr-1.5" aria-hidden="true" />

      <!-- 按钮文本 -->
      <span class="whitespace-nowrap hidden sm:inline">{{ basketButtonText }}</span>

      <!-- 文件数量徽章 -->
    </button>

    <!-- 文件篮面板 (Popover) -->
    <FileBasketPanel
      v-if="isBasketOpen"
      :is-open="isBasketOpen"
      :dark-mode="darkMode"
      @close="closeBasket"
      @task-created="$emit('task-created', $event)"
      @show-message="$emit('show-message', $event)"
    />
  </div>
</template>

<script setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFileBasket } from "@/composables/file-system/useFileBasket.js";
import { IconShoppingCart } from "@/components/icons";
import FileBasketPanel from "./FileBasketPanel.vue";

const { t } = useI18n();

const props = defineProps({
  darkMode: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(["task-created", "show-message"]);

// 使用文件篮composable
const { collectionCount, hasCollection, directoryCount, basketButtonText, toggleBasket, isBasketOpen, closeBasket } = useFileBasket();

// 文件篮按钮 title 信息
const basketTitle = computed(() => {
  if (!hasCollection.value) {
    return t("fileBasket.panel.empty");
  }
  return t("fileBasket.panel.summary", {
    fileCount: collectionCount.value,
    directoryCount: directoryCount.value,
  });
});
</script>

<style scoped>
/* 阶段2 token 覆盖段（scoped 内追加；脚本/模板逻辑未改，无属性选择器）
   玻璃/过渡色/缓动/圆角统一引用 --cp-*；深色条件类显式深玻璃，
   因 Teleport 弹窗脱离 .dark 祖先、var(--cp-*) 会回落浅色。 */
.bg-white{background:var(--cp-surface);border-color:var(--cp-border);backdrop-filter:blur(18px) saturate(1.5)}
.bg-gray-50{background:var(--cp-track)}
.border-gray-200{border-color:var(--cp-border-soft)}
.shadow-md{box-shadow:var(--cp-elev-1)}
.rounded-md{border-radius:var(--cp-radius)}
.bg-primary-600{background:var(--cp-brand-grad);color:#fff}
.hover\:bg-gray-50:hover{background:var(--cp-track)}
</style>
