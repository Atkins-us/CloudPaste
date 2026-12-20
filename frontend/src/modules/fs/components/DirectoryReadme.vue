<template>
  <div v-if="hasContent" class="mt-6 mb-6">
    <div
      class="rounded-xl px-2 py-2 shadow-lg"
      :class="darkMode ? 'bg-gray-800' : 'bg-white'"
    >
      <MarkdownDisplay :content="content" :dark-mode="darkMode" />
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue";
import MarkdownDisplay from "@/components/common/text-preview/MarkdownDisplay.vue";

const props = defineProps({
  position: {
    type: String,
    default: "top", // "top" | "bottom"
  },
  meta: {
    type: Object,
    default: null,
  },
  darkMode: {
    type: Boolean,
    default: false,
  },
});

const content = computed(() => {
  if (!props.meta) {
    return "";
  }
  if (props.position === "bottom") {
    return props.meta.footerMarkdown || "";
  }
  return props.meta.headerMarkdown || "";
});

const hasContent = computed(() => Boolean(content.value && content.value.trim().length > 0));
</script>

<style scoped>
/* 阶段2 token 覆盖段（scoped 内追加；脚本/模板逻辑未改，无属性选择器）
   玻璃/过渡色/缓动/圆角统一引用 --cp-*；深色条件类显式深玻璃，
   因 Teleport 弹窗脱离 .dark 祖先、var(--cp-*) 会回落浅色。 */
.bg-white{background:var(--cp-surface);border-color:var(--cp-border);backdrop-filter:blur(18px) saturate(1.5)}
.bg-gray-800{background:linear-gradient(160deg,rgba(255,255,255,.07),rgba(99,102,241,.05));border-color:rgba(165,180,252,.18);backdrop-filter:blur(18px) saturate(1.5)}
.shadow-lg{box-shadow:var(--cp-elev-1)}
.rounded-xl{border-radius:var(--cp-radius-lg)}
</style>
