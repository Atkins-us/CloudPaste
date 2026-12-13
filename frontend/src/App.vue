<script setup>
import { ref, onMounted, computed } from "vue";
import { useRoute } from "vue-router";
import { useEventListener } from "@vueuse/core";
import EnvSwitcher from "./components/EnvSwitcher.vue";
import LanguageSwitcher from "./components/LanguageSwitcher.vue";
import PWAInstallPrompt from "./components/PWAInstallPrompt.vue";
import GlobalMusicPlayer from "./components/common/GlobalMusicPlayer.vue";
import { useAuthStore } from "./stores/authStore.js";
import { useSiteConfigStore } from "./stores/siteConfigStore.js";
import FooterMarkdownRenderer from "./modules/admin/components/FooterMarkdownRenderer.vue";
import { useGlobalMessage } from "@/composables/core/useGlobalMessage.js";
import { useThemeMode } from "@/composables/core/useThemeMode.js";
import AnnouncementModal from "@/modules/admin/components/AnnouncementModal.vue";
import { IconBell, IconClose, IconComputerDesktop, IconGithub, IconHamburger, IconMoon, IconSun } from "@/components/icons";
import { Notivue, NotivueSwipe, Notification } from "notivue";
import { cloudPasteLightTheme, cloudPasteDarkTheme } from "@/styles/notivueTheme";
import { createLogger } from "@/utils/logger.js";

const route = useRoute();
const log = createLogger("App");

// 使用认证Store和站点配置Store
const authStore = useAuthStore();
const siteConfigStore = useSiteConfigStore();

// 主题模式: 由全局 composable 统一管理
const { themeMode, isDarkMode, toggleThemeMode } = useThemeMode();

// 全局消息
const { clearMessage, showMessage } = useGlobalMessage();

// 计算当前页面 - 基于路由
const activePage = computed(() => {
  return route.meta?.originalPage || "home";
});

// 前台入口开关（站点设置）
// - store 未初始化前，先按“都显示”处理，避免把用户锁死在空白页面
const canShowHomeEntry = computed(() => !siteConfigStore.isInitialized || siteConfigStore.siteHomeEditorEnabled);
const canShowUploadEntry = computed(() => !siteConfigStore.isInitialized || siteConfigStore.siteUploadPageEnabled);
const canShowMountEntry = computed(() => !siteConfigStore.isInitialized || siteConfigStore.siteMountExplorerEnabled);

// 公告入口（全站）：只有“启用 + 有内容”才显示
const announcementModalRef = ref(null);
const canShowAnnouncementEntry = computed(() => {
  if (!siteConfigStore.isInitialized) return false;
  if (!siteConfigStore.siteAnnouncementEnabled) return false;
  const content = siteConfigStore.siteAnnouncementContent || "";
  return !!content.trim();
});

const hasUnseenAnnouncement = computed(() => {
  const exposed = announcementModalRef.value;
  const raw = exposed?.hasUnseenAnnouncement;
  if (typeof raw === "boolean") return raw;
  return !!raw?.value;
});

const openAnnouncement = () => {
  announcementModalRef.value?.open?.();
};

// 过渡状态，用于页面切换动画
const transitioning = ref(false);

// 移动端菜单状态
const isMobileMenuOpen = ref(false);

// 环境切换器显示状态
const showEnvSwitcher = ref(false);

// GitHub 链接
const githubUrl = "https://github.com/ling-drag0n/CloudPaste";

// 检查是否为开发环境
const isDev = import.meta.env.DEV;

  // 计算是否显示页脚
  const shouldShowFooter = computed(() => {
    // 管理面板页面不显示页脚
    if (activePage.value === "admin") {
      return false;
    }

    // 站点配置还没初始化完之前，不要先按默认值显示页脚
    if (!siteConfigStore.isInitialized) {
      return false;
    }

    const footerMarkdown = siteConfigStore.siteFooterMarkdown;
    return footerMarkdown && footerMarkdown.trim();
  });

  // 切换移动端菜单状态
  const toggleMobileMenu = () => {
    isMobileMenuOpen.value = !isMobileMenuOpen.value;
  };

  const handleGlobalMessageEvent = (event) => {
    const detail = event.detail || {};
    const type = detail.type || "info";
    const content = detail.content || detail.message || "";
    const duration = typeof detail.duration === "number" ? detail.duration : undefined;

    if (!content) return;

    showMessage(type, content, duration);
  };

  const handleGlobalMessageClearEvent = () => {
    clearMessage();
  };

  // 组件挂载时初始化
  onMounted(() => {
    // 在开发环境中始终显示环境切换器
    if (isDev) {
      showEnvSwitcher.value = true;
    } else {
      // 在生产环境中，只有在明确的条件下才显示：
      // 1. 存在管理员token
      // 2. URL中有特定的参数 (showEnvSwitcher) 如："https://域名.com?showEnvSwitcher"
      const hasAdminToken = authStore.isAdmin;
      const urlParams = new URLSearchParams(window.location.search);
      const hasEnvParam = urlParams.has("showEnvSwitcher");

      // 确保在生产环境中默认不显示
      showEnvSwitcher.value = hasAdminToken && hasEnvParam;
    }

    log.debug("应用初始化完成");

    useEventListener(window, "global-message", handleGlobalMessageEvent);
    useEventListener(window, "global-message-clear", handleGlobalMessageClearEvent);
  });


</script>

<template>
  <div class="shell" :class="{ dark: isDarkMode }">
    <div class="shell-aurora" aria-hidden="true"><i class="s-orb s-orb-a"></i><i class="s-orb s-orb-b"></i></div>

    <header class="shell-header">
      <div class="header-inner">
        <router-link to="/" class="brand-lockup" :aria-label="siteConfigStore.siteTitle || $t('app.title')">
          <span class="brand-mark" aria-hidden="true"><i></i></span>
          <span class="brand-title">{{ siteConfigStore.siteTitle || $t("app.title") }}</span>
        </router-link>

        <nav class="pill-nav" aria-label="Primary">
          <router-link v-if="canShowHomeEntry" to="/" :class="{ active: activePage === 'home' }">{{ $t("nav.home") }}</router-link>
          <router-link v-if="canShowUploadEntry" to="/upload" :class="{ active: activePage === 'upload' }">{{ $t("nav.upload") }}</router-link>
          <router-link v-if="canShowMountEntry" to="/mount-explorer" :class="{ active: activePage === 'mount-explorer' }">{{ $t("nav.mountExplorer") }}</router-link>
          <router-link to="/admin" :class="{ active: activePage === 'admin' }">{{ $t("nav.admin") }}</router-link>
        </nav>

        <div class="header-actions">
          <a :href="githubUrl" target="_blank" rel="noopener noreferrer" class="icon-btn" aria-label="GitHub" title="GitHub">
            <IconGithub size="md" aria-hidden="true" />
          </a>
          <button v-if="canShowAnnouncementEntry" type="button" class="icon-btn" @click="openAnnouncement" :aria-label="$t('announcement.title')" :title="$t('announcement.title')">
            <IconBell size="md" aria-hidden="true" />
            <span v-if="hasUnseenAnnouncement" class="dot" aria-hidden="true"></span>
          </button>
          <LanguageSwitcher :darkMode="isDarkMode" />
          <button type="button" class="icon-btn" @click="toggleThemeMode" :aria-label="$t('theme.toggle')">
            <span class="sr-only">{{ $t("theme.toggle") }}</span>
            <IconComputerDesktop v-if="themeMode === 'auto'" size="md" aria-hidden="true" />
            <IconMoon v-else-if="themeMode === 'dark'" size="md" aria-hidden="true" />
            <IconSun v-else size="md" aria-hidden="true" />
          </button>
          <button type="button" class="icon-btn menu-btn" @click="toggleMobileMenu" :aria-expanded="isMobileMenuOpen" :aria-label="$t('nav.menu')">
            <IconHamburger v-if="!isMobileMenuOpen" size="lg" aria-hidden="true" />
            <IconClose v-else size="lg" aria-hidden="true" />
          </button>
        </div>
      </div>

      <nav class="mobile-panel" :class="{ open: isMobileMenuOpen }" aria-label="Mobile">
        <router-link v-if="canShowHomeEntry" to="/" @click="isMobileMenuOpen = false" :class="{ active: activePage === 'home' }">{{ $t("nav.home") }}</router-link>
        <router-link v-if="canShowUploadEntry" to="/upload" @click="isMobileMenuOpen = false" :class="{ active: activePage === 'upload' }">{{ $t("nav.upload") }}</router-link>
        <router-link v-if="canShowMountEntry" to="/mount-explorer" @click="isMobileMenuOpen = false" :class="{ active: activePage === 'mount-explorer' }">{{ $t("nav.mountExplorer") }}</router-link>
        <router-link to="/admin" @click="isMobileMenuOpen = false" :class="{ active: activePage === 'admin' }">{{ $t("nav.admin") }}</router-link>
      </nav>
    </header>

    <main class="shell-main" :class="{ 'with-pad': activePage !== 'admin' }">
      <router-view :dark-mode="isDarkMode" class="shell-view" :class="{ fading: transitioning }" />
    </main>

    <footer v-if="shouldShowFooter" class="shell-footer">
      <div class="footer-inner">
        <FooterMarkdownRenderer :content="siteConfigStore.siteFooterMarkdown" :dark-mode="isDarkMode" />
      </div>
    </footer>

    <PWAInstallPrompt :dark-mode="isDarkMode" />
    <AnnouncementModal ref="announcementModalRef" :content="siteConfigStore.siteAnnouncementContent" :enabled="siteConfigStore.siteAnnouncementEnabled" :dark-mode="isDarkMode" :auto-open="false" />
    <GlobalMusicPlayer />
    <Notivue v-slot="item">
      <NotivueSwipe :item="item">
        <Notification :item="item" :theme="isDarkMode ? cloudPasteDarkTheme : cloudPasteLightTheme" />
      </NotivueSwipe>
    </Notivue>
  </div>
</template>

<style>
.shell{position:relative;display:flex;flex-direction:column;min-height:100dvh;background:#f4f5fa;color:#111827;transition:background .3s,color .3s}
.shell.dark{background:#07080c;color:#f5f5f7}
.shell-aurora{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:0;-webkit-mask-image:linear-gradient(to bottom,#000 55%,transparent 92%);mask-image:linear-gradient(to bottom,#000 55%,transparent 92%)}
.s-orb{position:absolute;border-radius:50%;filter:blur(90px)}
.s-orb-a{width:640px;height:640px;left:-200px;top:-320px;background:#6366f1;opacity:.16}
.s-orb-b{width:560px;height:560px;right:-180px;top:-260px;background:#e879f9;opacity:.11}
.dark .s-orb-a{opacity:.26}.dark .s-orb-b{opacity:.16}
.shell-header{position:relative;position:relative;z-index:40;padding:12px 16px 0;background:transparent !important;border:0 !important;backdrop-filter:none !important}
.header-inner{position:relative;z-index:2;overflow:visible;border-color:rgba(15,23,42,.045);max-width:80rem;margin:0 auto;height:62px;display:flex;align-items:center;gap:18px;padding:0 12px 0 16px;border-radius:20px;background:rgba(255,255,255,.72);border:1px solid rgba(15,23,42,.045);backdrop-filter:blur(20px) saturate(1.5);box-shadow:0 12px 36px rgba(15,23,42,.07)}
.dark .header-inner{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.1);box-shadow:0 1px 3px rgba(0,0,0,.4),0 18px 44px rgba(0,0,0,.45)}
.brand-lockup{display:flex;align-items:center;gap:11px;color:inherit;text-decoration:none;flex-shrink:0}
.brand-mark{width:37px;height:37px;border-radius:12px;background:linear-gradient(135deg,#6366f1,#a855f7 55%,#e879f9);display:grid;place-items:center;box-shadow:0 9px 24px rgba(99,102,241,.42);transition:transform .25s cubic-bezier(.22,1,.36,1)}
.brand-lockup:hover .brand-mark{transform:translateY(-1.5px) rotate(-3deg)}
.brand-mark i{width:16px;height:16px;border-radius:5.5px;background:rgba(255,255,255,.94);box-shadow:inset 0 0 0 4px rgba(99,102,241,.3)}
.brand-title{font-size:18.5px;font-weight:720;letter-spacing:-.025em;white-space:nowrap}
.pill-nav{display:flex;gap:3px;margin:0 auto;padding:4px;border-radius:99px;background:rgba(15,23,42,.055)}
.dark .pill-nav{background:rgba(255,255,255,.06)}
.pill-nav a{padding:8px 17px;border-radius:99px;color:inherit;text-decoration:none;font-size:14px;font-weight:560;opacity:.62;transition:all .25s cubic-bezier(.22,1,.36,1);white-space:nowrap}
.pill-nav a:hover{opacity:1}
.pill-nav a.active{opacity:1;background:#fff;box-shadow:0 3px 13px rgba(15,23,42,.14)}
.dark .pill-nav a.active{background:rgba(255,255,255,.14);box-shadow:0 3px 15px rgba(0,0,0,.4)}
.header-actions{display:flex;align-items:center;gap:4px;margin-left:auto}
.icon-btn{position:relative;display:grid;place-items:center;width:40px;height:40px;border:0;border-radius:13px;background:transparent;color:inherit;opacity:.72;cursor:pointer;transition:all .22s cubic-bezier(.22,1,.36,1);text-decoration:none}
.icon-btn:hover{opacity:1;background:rgba(129,140,248,.13);transform:translateY(-1px)}
.icon-btn .dot{position:absolute;top:8px;right:8px;width:8px;height:8px;border-radius:50%;background:#ef4444;box-shadow:0 0 0 2.5px rgba(255,255,255,.85)}
.dark .icon-btn .dot{box-shadow:0 0 0 2.5px #15161d}
.menu-btn{display:none}.menu-btn svg{transition:transform .35s cubic-bezier(.22,1,.36,1),opacity .25s}.menu-btn[aria-expanded="true"] svg{transform:rotate(90deg)}
.mobile-panel{display:none}
.shell-main{position:relative;flex:1;display:flex;flex-direction:column;width:100%}
.shell-main{padding:14px 16px 0;box-sizing:border-box;overflow-x:clip}.shell-main.with-pad{padding-bottom:32px}
.shell-view{flex:1;display:flex;flex-direction:column;transition:opacity .3s}
.shell-view.fading{opacity:0}
.shell-footer{position:relative;z-index:1;margin-top:auto;padding:0 16px 16px}
.footer-inner{max-width:80rem;margin:0 auto;padding:22px;text-align:center;border-radius:20px;background:rgba(255,255,255,.6);border:1px solid rgba(15,23,42,.06);backdrop-filter:blur(16px)}
.dark .footer-inner{background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.08)}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
@media(max-width:760px){
  .pill-nav{display:none}
  .menu-btn{display:grid}
  .shell-header{position:relative;padding:10px 10px 0}
  .header-inner{height:58px;border-radius:17px}
  .mobile-panel{position:absolute;left:12px;right:12px;top:calc(100% + 8px);z-index:80;display:grid;gap:3px;margin:0;padding:0 8px;border-radius:18px;background:rgba(255,255,255,.96);border:1px solid transparent;backdrop-filter:blur(24px) saturate(1.5);box-shadow:0 20px 48px rgba(15,23,42,.12);max-height:0;overflow:hidden;opacity:0;visibility:hidden;transform:translateY(-6px);pointer-events:none;transition:all .32s cubic-bezier(.22,1,.36,1)}
  .dark .mobile-panel{background:rgba(22,23,31,.96);border-color:rgba(255,255,255,.1)}
  .mobile-panel.open{max-height:320px;opacity:1;visibility:visible;transform:none;pointer-events:auto;padding:8px;border-color:rgba(15,23,42,.07)}
  .mobile-panel a{padding:13px 15px;border-radius:13px;color:inherit;text-decoration:none;font-size:15px;font-weight:560;opacity:.7}
  .mobile-panel a.active{opacity:1;background:rgba(129,140,248,.14)}
}
/* 自然过渡：统一缓动、渐隐渐显、边界融合 */
.shell *{transition-timing-function:cubic-bezier(.22,1,.36,1)}
.shell-main{animation:shellFade .45s cubic-bezier(.22,1,.36,1) both}
@keyframes shellFade{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.header-inner{transition:box-shadow .35s cubic-bezier(.22,1,.36,1),background .35s}
.mobile-panel{transition:max-height .42s cubic-bezier(.22,1,.36,1),opacity .32s ease,padding .42s cubic-bezier(.22,1,.36,1),transform .42s cubic-bezier(.22,1,.36,1),visibility .42s}
@media(prefers-reduced-motion:reduce){.shell *{transition-duration:.01ms !important;animation-duration:.01ms !important}}
</style>
