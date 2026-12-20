<template>
  <!-- 返回顶部按钮 - 位于 FAB 左侧，避免冲突 -->
  <Teleport to="body">
    <Transition name="fade-scale">
      <button
        v-if="isVisible"
        @click="scrollToTop"
        class="fixed bottom-4 right-16 z-40 p-2.5 rounded-full shadow-lg transition-all duration-200"
        :class="darkMode 
          ? 'bg-gray-700 hover:bg-gray-600 text-gray-300 hover:text-gray-100' 
          : 'bg-white hover:bg-gray-50 text-gray-600 hover:text-gray-900 border border-gray-200'"
        :title="t('common.backToTop')"
      >
        <IconArrowUp size="sm" class="w-4 h-4" aria-hidden="true" />
      </button>
    </Transition>
  </Teleport>
</template>

<script setup>
import { computed } from 'vue'
import { useScroll } from '@vueuse/core'
import { useI18n } from 'vue-i18n'
import { IconArrowUp } from '@/components/icons'

const props = defineProps({
  darkMode: {
    type: Boolean,
    default: false
  },
  threshold: {
    type: Number,
    default: 300
  }
})

const { t } = useI18n()
const { y } = useScroll(window, { behavior: 'smooth' })
const isVisible = computed(() => y.value > props.threshold)

// 平滑滚动到顶部
function scrollToTop() {
  y.value = 0
}
</script>

<style scoped>
/* 淡入缩放动画 */
.fade-scale-enter-active,
.fade-scale-leave-active {
  transition: all 200ms cubic-bezier(0.4, 0, 0.2, 1);
}

.fade-scale-enter-from,
.fade-scale-leave-to {
  opacity: 0;
  transform: scale(0.8);
}
/* 阶段2 token 覆盖段（scoped 内追加；脚本/模板逻辑未改，无属性选择器）
   玻璃/过渡色/缓动/圆角统一引用 --cp-*；深色条件类显式深玻璃，
   因 Teleport 弹窗脱离 .dark 祖先、var(--cp-*) 会回落浅色。 */
.fade-scale-enter-active{transition-timing-function:var(--cp-ease);transition-duration:var(--cp-dur)}
.fade-scale-leave-active{transition-timing-function:var(--cp-ease);transition-duration:var(--cp-dur)}
.bg-white{background:var(--cp-surface);border-color:var(--cp-border);backdrop-filter:blur(18px) saturate(1.5)}
.bg-gray-700{background:rgba(255,255,255,.07);border-color:rgba(165,180,252,.14)}
.bg-gray-600{background:rgba(255,255,255,.10)}
.bg-gray-50{background:var(--cp-track)}
.border-gray-200{border-color:var(--cp-border-soft)}
.text-gray-900{color:var(--cp-text)}
.text-gray-100{color:#f5f5f7}
.shadow-lg{box-shadow:var(--cp-elev-1)}
.hover\:bg-gray-50:hover{background:var(--cp-track)}
.hover\:bg-gray-600:hover{background:rgba(255,255,255,.10)}
</style>
