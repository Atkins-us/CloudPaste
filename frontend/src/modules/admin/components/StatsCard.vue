<template>
  <div class="bg-white dark:bg-gray-800 p-4 sm:p-5 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm flex items-start justify-between hover:shadow-md transition-shadow">
    <div>
      <p class="text-sm font-medium text-gray-500 dark:text-gray-400">{{ title }}</p>
      <h3 class="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-1">{{ value }}</h3>
      <p v-if="trend" class="text-xs text-gray-400 dark:text-gray-500 mt-2">{{ trend }}</p>
    </div>
    <div :class="colorClass + ' p-2 rounded-lg'">
      <component :is="icon" class="w-5 h-5" />
    </div>
  </div>
</template>

<script setup>
defineProps({
  title: {
    type: String,
    required: true
  },
  value: {
    type: Number,
    required: true
  },
  icon: {
    type: Object,
    required: true
  },
  trend: {
    type: String,
    default: null
  },
  colorClass: {
    type: String,
    required: true
  }
})
</script>

<style scoped>
/* 阶段4：设计 token 统一（玻璃/过渡色/缓动/圆角） */
.bg-white{background:var(--cp-surface);backdrop-filter:blur(18px) saturate(1.4)}
.border-gray-200{border-color:var(--cp-border)}
.text-gray-900{color:var(--cp-text)}
.text-gray-500{color:var(--cp-text-2)}
.text-gray-400{color:var(--cp-text-2)}
.rounded-lg{border-radius:var(--cp-radius)}
.shadow-sm{box-shadow:var(--cp-elev-1)}
.hover\:shadow-md:hover{box-shadow:var(--cp-elev-2)}
</style>
