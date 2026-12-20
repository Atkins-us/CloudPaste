<template>
  <!-- 移动端顶部栏 - 混合导航模式下位于全局header下方 -->
  <div class="admin-mobile-header md:hidden sticky top-16 left-0 right-0 z-40 px-4 py-3 flex items-center" :class="darkMode ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-200'">
    <button
      type="button"
      @click="$emit('toggle-mobile-sidebar')"
      class="h-10 w-10 inline-flex items-center justify-center rounded-md focus:outline-none"
      :class="darkMode ? 'text-gray-300 hover:text-white' : 'text-gray-500 hover:text-gray-900'"
    >
      <span class="sr-only">打开菜单</span>
      <IconHamburger size="lg" aria-hidden="true" />
    </button>
    <h1 class="ml-3 text-lg font-medium" :class="darkMode ? 'text-white' : 'text-gray-900'">
      {{ currentPageTitle }}
    </h1>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { IconHamburger } from "@/components/icons";

const route = useRoute();
const { t } = useI18n();

const props = defineProps({
  darkMode: {
    type: Boolean,
    required: true,
  },
});

const emit = defineEmits(["toggle-mobile-sidebar"]);

// 计算当前页面标题
const currentPageTitle = computed(() => {
  // 根据路由名称返回对应的页面标题
  switch (route.name) {
    case "AdminDashboard":
      return t("pageTitle.adminModules.dashboard");
    case "AdminTextManagement":
      return t("pageTitle.adminModules.textManagement");
    case "AdminFileManagement":
      return t("pageTitle.adminModules.fileManagement");
    case "AdminStorage":
      return t("pageTitle.adminModules.storageConfig");
    case "AdminMountManagement":
      return t("pageTitle.adminModules.mountManagement");
    case "AdminKeyManagement":
      return t("pageTitle.adminModules.keyManagement");
    case "AdminGlobalSettings":
      return t("pageTitle.adminModules.globalSettings");
    case "AdminAccountSettings":
      return t("pageTitle.adminModules.accountSettings");
    case "AdminAccountManagement":
      return t("pageTitle.adminModules.accountSettings");
    case "AdminWebDAVSettings":
      return t("pageTitle.adminModules.webdavSettings");
    default:
      return t("nav.admin");
  }
});
</script>

<style scoped>
/* 组件特定样式 */

/* 阶段4：设计 token 统一（玻璃/过渡色/缓动/圆角） */
.admin-mobile-header{margin:10px 12px 2px;border-radius:20px;border:1px solid var(--cp-border);background:var(--cp-popover-bg);backdrop-filter:blur(28px) saturate(1.65);-webkit-backdrop-filter:blur(28px) saturate(1.65);box-shadow:var(--cp-elev-1),inset 0 1px 0 rgba(255,255,255,.25)}
.bg-white,.bg-gray-800{background:transparent}
.border-gray-200{border-color:var(--cp-border)}
.border-gray-700{border-color:var(--cp-border)}
.text-gray-900{color:var(--cp-text)}
.text-gray-500{color:var(--cp-text-2)}
.text-gray-300{color:var(--cp-text-2)}
.hover\:text-gray-900:hover{color:var(--cp-text)}
.hover\:text-white:hover{color:var(--cp-text)}
.rounded-md{border-radius:var(--cp-radius-sm)}
</style>
