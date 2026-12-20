<template>
  <button
    type="button"
    ref="buttonRef"
    @click="toggleLanguageMenu"
    :class="[
      'p-2 rounded-full focus:outline-none transition-colors relative',
      darkMode ? 'text-blue-300 hover:text-blue-200 hover:bg-gray-700' : 'text-gray-500 hover:text-gray-600 hover:bg-gray-100',
    ]"
    :aria-label="$t('language.toggle')"
  >
    <span class="sr-only">{{ $t("language.toggle") }}</span>
    <IconTranslate />

    <!-- 当前语言指示器 -->
    <span class="absolute -top-0.5 -right-0.5 inline-flex items-center justify-center h-4 min-w-4 px-0.5 rounded-full bg-indigo-500 text-[9px] leading-none text-white shadow">
      {{ currentLanguage === "zh-CN" ? "zh" : "en" }}
    </span>

    <!-- 语言选择下拉菜单 -->
    <div
      v-show="showLanguageMenu"
      class="lang-menu absolute right-0 top-full mt-3 py-1.5 w-44 max-w-[calc(100vw-24px)] rounded-2xl shadow-2xl z-[140] overflow-hidden"
      :class="darkMode ? 'bg-gray-900/95 border border-white/10' : 'bg-white/95 border border-gray-200/80'"
    >
      <a
        href="#"
        @click.prevent="changeLanguage('zh-CN')"
        class="block px-4 py-2 text-sm"
        :class="[
          currentLanguage === 'zh-CN' ? (darkMode ? 'bg-gray-700 text-white' : 'bg-gray-100 text-gray-900') : '',
          darkMode ? 'text-gray-300 hover:bg-gray-700 hover:text-white' : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900',
        ]"
      >
        {{ $t("language.zh") }}
      </a>
      <a
        href="#"
        @click.prevent="changeLanguage('en-US')"
        class="block px-4 py-2 text-sm"
        :class="[
          currentLanguage === 'en-US' ? (darkMode ? 'bg-gray-700 text-white' : 'bg-gray-100 text-gray-900') : '',
          darkMode ? 'text-gray-300 hover:bg-gray-700 hover:text-white' : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900',
        ]"
      >
        {{ $t("language.en") }}
      </a>
    </div>
  </button>
</template>

<script setup>
import { ref, computed, onMounted } from "vue";
import { useLocalStorage, onClickOutside } from "@vueuse/core";
import { useI18n } from "vue-i18n";
import { saveLanguagePreference } from "../i18n";
import { IconTranslate } from "@/components/icons";

const props = defineProps({
  darkMode: {
    type: Boolean,
    default: false,
  },
});

const { locale, t } = useI18n();
const buttonRef = ref(null);
const showLanguageMenu = ref(false);
const currentLanguage = computed(() => locale.value);
const storedLanguage = useLocalStorage("language", locale.value);

// 初始化时检查当前语言
onMounted(() => {
  // 确保语言与本地存储一致
  if (storedLanguage.value && storedLanguage.value !== locale.value) {
    locale.value = storedLanguage.value;
  }
});

// 切换语言菜单显示状态
const toggleLanguageMenu = () => {
  showLanguageMenu.value = !showLanguageMenu.value;
};

// 切换语言
const changeLanguage = (lang) => {
  locale.value = lang;
  saveLanguagePreference(lang);
  showLanguageMenu.value = false;

  // 触发全局事件，用于通知其他组件语言已更改
  window.dispatchEvent(new CustomEvent("languageChanged", { detail: { locale: lang } }));
};

// 点击外部关闭菜单（VueUse 自动管理监听器与清理）
onClickOutside(buttonRef, () => {
  if (!showLanguageMenu.value) return;
  showLanguageMenu.value = false;
});
</script>

<style scoped>
.lang-menu{background:var(--cp-popover-bg);border:1px solid var(--cp-border);backdrop-filter:blur(32px) saturate(1.7);-webkit-backdrop-filter:blur(32px) saturate(1.7);box-shadow:var(--cp-elev-2)}
</style>
