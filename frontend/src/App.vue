<script setup>
import { ref, onMounted, computed, watch } from "vue";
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

// 首屏加载幕 + 路由功能遮罩过场（纯视觉层，不阻塞功能）
const splashPhase = ref("show"); // show -> fade -> gone
const curtainPhase = ref("idle"); // idle -> in -> out
const curtainTitleKey = ref("nav.home");
let curtainTimer = null;
const pageTitleKeys = { home: "nav.home", upload: "nav.upload", "mount-explorer": "nav.mountExplorer", admin: "nav.admin" };
watch(() => route.fullPath, (to, from) => {
  if (!from || splashPhase.value !== "gone") return;
  curtainTitleKey.value = pageTitleKeys[activePage.value] || "app.title";
  curtainPhase.value = "in";
  clearTimeout(curtainTimer);
  curtainTimer = setTimeout(() => { curtainPhase.value = "out"; }, 620);
  setTimeout(() => { if (curtainPhase.value === "out") curtainPhase.value = "idle"; }, 1350);
});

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
    // 加载幕：等页面资源就绪且至少展示 900ms 后缓慢淡出
    const startedAt = Date.now();
    const dismissSplash = () => {
      const wait = Math.max(0, 900 - (Date.now() - startedAt));
      setTimeout(() => {
        splashPhase.value = "fade";
        setTimeout(() => { splashPhase.value = "gone"; }, 780);
      }, wait);
    };
    if (document.readyState === "complete") dismissSplash();
    else window.addEventListener("load", dismissSplash, { once: true });
    setTimeout(() => { if (splashPhase.value === "show") dismissSplash(); }, 3500);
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

    <div v-if="splashPhase !== 'gone'" class="cp-splash" :class="{ fading: splashPhase === 'fade' }" aria-hidden="true">
      <img class="cp-splash-art" src="/images/splash-art.svg" alt="" aria-hidden="true" />
      <div class="cp-splash-inner">
        <span class="cp-splash-mark"><i></i></span>
        <span class="cp-splash-title">{{ siteConfigStore.siteTitle || $t("app.title") }}</span>
        <span class="cp-splash-bar"><i></i></span>
      </div>
    </div>

    <div v-if="curtainPhase !== 'idle'" class="cp-curtain" :class="curtainPhase" aria-hidden="true">
      <img class="cp-curtain-art" src="/images/curtain-art.svg" alt="" aria-hidden="true" />
      <div class="cp-curtain-inner">
        <span class="cp-curtain-mark"><i></i></span>
        <span class="cp-curtain-title">{{ $t(curtainTitleKey) }}</span>
        <span class="cp-curtain-line"></span>
      </div>
    </div>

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
/* 外壳（大改版）：粘性悬浮大顶栏、渐变品牌、胶囊导航；只引用 --cp-* token，类名不变 */
.shell{position:relative;display:flex;flex-direction:column;min-height:100dvh;background:transparent;color:var(--cp-text);transition:color var(--cp-dur) var(--cp-ease)}
.shell-aurora{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:0;-webkit-mask-image:linear-gradient(to bottom,#000 50%,transparent 92%);mask-image:linear-gradient(to bottom,#000 50%,transparent 92%)}
.s-orb{position:absolute;border-radius:50%;filter:blur(110px)}
.s-orb-a{width:820px;height:820px;left:-280px;top:-420px;background:var(--cp-brand-1);opacity:.24}
.s-orb-b{width:720px;height:720px;right:-240px;top:-340px;background:var(--cp-brand-3);opacity:.17}
.dark .s-orb-a{opacity:.4}.dark .s-orb-b{opacity:.26}
/* 粘性悬浮大顶栏 */
.shell-header{position:sticky;top:14px;z-index:60;padding:0 20px}
.header-inner{position:relative;z-index:2;max-width:var(--cp-shell-max);margin:0 auto;min-height:76px;display:flex;align-items:center;gap:22px;padding:10px 14px 10px 20px;border-radius:26px;background:var(--cp-glass);border:1px solid var(--cp-border);backdrop-filter:blur(26px) saturate(1.7);box-shadow:var(--cp-elev-2),inset 0 1px 0 rgba(255,255,255,.22);transition:box-shadow var(--cp-dur) var(--cp-ease),background var(--cp-dur) var(--cp-ease),transform var(--cp-dur) var(--cp-ease);animation:cp-page-in var(--cp-dur-slow) var(--cp-ease) both}
.brand-lockup{display:flex;align-items:center;gap:14px;color:inherit;text-decoration:none;flex-shrink:0}
.brand-mark{width:48px;height:48px;border-radius:16px;background:var(--cp-brand-grad);display:grid;place-items:center;box-shadow:var(--cp-brand-shadow),inset 0 1px 0 rgba(255,255,255,.45);transition:transform var(--cp-dur) var(--cp-ease-spring)}
.brand-lockup:hover .brand-mark{transform:translateY(-2px) rotate(-4deg) scale(1.04)}
.brand-mark i{width:21px;height:21px;border-radius:7px;background:rgba(255,255,255,.95);box-shadow:inset 0 0 0 5px rgba(124,58,237,.32)}
.brand-title{font-size:23px;font-weight:800;letter-spacing:-.035em;white-space:nowrap;background:var(--cp-grad-text);-webkit-background-clip:text;background-clip:text;color:transparent}
/* 导航：激活态渐变胶囊白字 */
.pill-nav{position:relative;display:flex;gap:4px;margin:0 auto;padding:5px;border-radius:var(--cp-radius-pill);background:var(--cp-track);border:1px solid var(--cp-border-soft);backdrop-filter:blur(12px)}
.pill-nav a{padding:11px 22px;border-radius:var(--cp-radius-pill);color:inherit;text-decoration:none;font-size:15px;font-weight:620;opacity:.66;white-space:nowrap;transition:opacity var(--cp-dur) var(--cp-ease),background var(--cp-dur) var(--cp-ease),box-shadow var(--cp-dur) var(--cp-ease),transform var(--cp-dur) var(--cp-ease),color var(--cp-dur) var(--cp-ease)}
.pill-nav a:hover{opacity:1;transform:translateY(-1px)}
.pill-nav a.active{opacity:1;color:#fff;background:var(--cp-brand-grad);box-shadow:var(--cp-brand-shadow)}
.header-actions{display:flex;align-items:center;gap:6px;margin-left:auto}
.icon-btn{position:relative;display:grid;place-items:center;width:46px;height:46px;border:1px solid transparent;border-radius:15px;background:transparent;color:inherit;opacity:.76;cursor:pointer;text-decoration:none;transition:opacity var(--cp-dur-fast) var(--cp-ease),background var(--cp-dur-fast) var(--cp-ease),transform var(--cp-dur-fast) var(--cp-ease),border-color var(--cp-dur-fast) var(--cp-ease)}
.icon-btn:hover{opacity:1;background:rgba(147,51,234,.13);border-color:var(--cp-border);transform:translateY(-1.5px)}
.icon-btn .dot{position:absolute;top:9px;right:9px;width:9px;height:9px;border-radius:50%;background:#ef4444;box-shadow:0 0 0 3px var(--cp-surface-solid)}
.menu-btn{display:none}
.menu-btn svg{transition:transform var(--cp-dur) var(--cp-ease)}
.menu-btn[aria-expanded="true"] svg{transform:rotate(90deg)}
.mobile-panel{display:none}
/* 主区域更宽、大留白 */
.shell-main{position:relative;z-index:1;flex:1;display:flex;flex-direction:column;width:100%;max-width:var(--cp-shell-max);margin:0 auto;padding:34px 20px 0;box-sizing:border-box;overflow-x:clip;animation:cp-page-in var(--cp-dur-slow) var(--cp-ease) both}
.shell-main.with-pad{padding-bottom:56px}
.shell-view{flex:1;display:flex;flex-direction:column;transition:opacity var(--cp-dur) var(--cp-ease),transform var(--cp-dur) var(--cp-ease)}
.shell-view.fading{opacity:0;transform:translateY(8px)}
/* 页脚玻璃大卡 */
.shell-footer{position:relative;z-index:1;margin-top:auto;padding:0 20px 22px}
.footer-inner{max-width:var(--cp-shell-max);margin:0 auto;padding:30px 28px;text-align:center;border-radius:var(--cp-radius-xl);background:var(--cp-surface);border:1px solid var(--cp-border);backdrop-filter:blur(22px) saturate(1.6);box-shadow:var(--cp-elev-1);color:var(--cp-text-2)}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
@media(max-width:900px){.pill-nav a{padding:10px 15px;font-size:14px}.brand-title{font-size:20px}}
@media(max-width:760px){
  .pill-nav{display:none}
  .menu-btn{display:grid}
  .shell-header{top:10px;padding:0 12px}
  .header-inner{min-height:66px;border-radius:22px;padding:8px 10px 8px 14px;gap:12px}
  .brand-mark{width:42px;height:42px;border-radius:14px}
  .shell-main{padding:22px 14px 0}
  .shell-main.with-pad{padding-bottom:40px}
  .shell-footer{padding:0 12px 16px}
  .footer-inner{padding:24px 18px;border-radius:var(--cp-radius-lg)}
  .mobile-panel{position:absolute;left:12px;right:12px;top:calc(100% + 10px);z-index:80;display:grid;gap:4px;margin:0;padding:0 10px;border-radius:24px;background:var(--cp-surface-solid);border:1px solid transparent;backdrop-filter:blur(28px) saturate(1.6);box-shadow:var(--cp-elev-2);max-height:0;overflow:hidden;opacity:0;visibility:hidden;transform:translateY(-8px) scale(.99);pointer-events:none;transition:max-height .48s var(--cp-ease),opacity .36s var(--cp-ease),padding .48s var(--cp-ease),transform .48s var(--cp-ease),visibility .48s}
  .mobile-panel.open{max-height:360px;opacity:1;visibility:visible;transform:none;pointer-events:auto;padding:10px;border-color:var(--cp-border)}
  .mobile-panel a{padding:16px 18px;border-radius:16px;color:inherit;text-decoration:none;font-size:16px;font-weight:620;opacity:.72;transition:opacity var(--cp-dur-fast) var(--cp-ease),background var(--cp-dur-fast) var(--cp-ease),color var(--cp-dur-fast) var(--cp-ease)}
  .mobile-panel a.active{opacity:1;color:#fff;background:var(--cp-brand-grad);box-shadow:var(--cp-brand-shadow)}
}
@media(prefers-reduced-motion:reduce){.shell *{transition-duration:.01ms;animation-duration:.01ms}}

/* 首屏加载幕 */
.cp-splash{position:fixed;inset:0;z-index:200;display:grid;place-items:center;background:var(--cp-bg);transition:opacity .78s var(--cp-ease),visibility .78s}
.cp-splash::before{content:"";position:absolute;inset:0;background:radial-gradient(720px 460px at 22% 18%,var(--cp-glow-a),transparent 62%),radial-gradient(640px 420px at 82% 82%,var(--cp-glow-b),transparent 60%);-webkit-mask-image:radial-gradient(120% 120% at 50% 50%,#000 55%,transparent 100%);mask-image:radial-gradient(120% 120% at 50% 50%,#000 55%,transparent 100%)}
.cp-splash.fading{opacity:0;visibility:hidden;pointer-events:none}
.cp-splash-inner{position:relative;display:flex;flex-direction:column;align-items:center;gap:20px;animation:cp-splash-in .7s var(--cp-ease) both;transition:transform .78s var(--cp-ease),opacity .78s var(--cp-ease)}
.cp-splash.fading .cp-splash-inner{transform:translateY(-14px) scale(.97);opacity:0}
.cp-splash-mark{width:88px;height:88px;border-radius:28px;background:var(--cp-brand-grad);display:grid;place-items:center;box-shadow:0 24px 60px rgba(99,102,241,.45);animation:cp-splash-pulse 1.8s var(--cp-ease) infinite}
.cp-splash-mark i{width:38px;height:38px;border-radius:13px;background:rgba(255,255,255,.95);box-shadow:inset 0 0 0 9px rgba(99,102,241,.3)}
.cp-splash-title{font-size:clamp(30px,6vw,42px);font-weight:800;letter-spacing:-.03em;background:var(--cp-grad-text,var(--cp-brand-grad));-webkit-background-clip:text;background-clip:text;color:transparent}
.cp-splash-bar{width:168px;height:5px;border-radius:99px;background:var(--cp-track);overflow:hidden}
.cp-splash-bar i{display:block;height:100%;width:42%;border-radius:99px;background:var(--cp-brand-grad);animation:cp-splash-slide 1.15s var(--cp-ease) infinite}
@keyframes cp-splash-in{from{opacity:0;transform:translateY(18px) scale(.96)}to{opacity:1;transform:none}}
@keyframes cp-splash-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.055)}}
@keyframes cp-splash-slide{0%{transform:translateX(-110%)}100%{transform:translateX(410%)}}
/* 路由功能遮罩过场（pointer-events:none，不阻塞操作） */
.cp-curtain{position:fixed;inset:0;z-index:190;display:grid;place-items:center;pointer-events:none;background:linear-gradient(160deg,color-mix(in srgb,var(--cp-bg) 88%,transparent),color-mix(in srgb,var(--cp-glow-a) 55%,var(--cp-bg)) 55%,color-mix(in srgb,var(--cp-glow-b) 45%,var(--cp-bg)));backdrop-filter:blur(22px) saturate(1.5);-webkit-backdrop-filter:blur(22px) saturate(1.5);clip-path:circle(0% at 50% 42%);transition:clip-path .62s var(--cp-ease),opacity .68s var(--cp-ease)}
.cp-curtain.in{clip-path:circle(135% at 50% 42%);opacity:1}
.cp-curtain.out{clip-path:circle(135% at 50% 42%);opacity:0}
.cp-curtain-inner{display:flex;flex-direction:column;align-items:center;gap:16px;opacity:0;transform:translateY(22px) scale(.96);transition:opacity .5s var(--cp-ease) .12s,transform .55s var(--cp-ease) .12s}
.cp-curtain.in .cp-curtain-inner{opacity:1;transform:none}
.cp-curtain.out .cp-curtain-inner{opacity:0;transform:translateY(-16px) scale(.98);transition-delay:0s}
.cp-curtain-mark{width:64px;height:64px;border-radius:21px;background:var(--cp-brand-grad);display:grid;place-items:center;box-shadow:0 18px 44px rgba(99,102,241,.42)}
.cp-curtain-mark i{width:27px;height:27px;border-radius:9px;background:rgba(255,255,255,.95);box-shadow:inset 0 0 0 6px rgba(99,102,241,.3)}
.cp-curtain-title{font-size:clamp(34px,7vw,56px);font-weight:800;letter-spacing:-.035em;line-height:1.05;text-align:center;padding:0 20px;background:var(--cp-grad-text,var(--cp-brand-grad));-webkit-background-clip:text;background-clip:text;color:transparent}
.cp-curtain-line{width:120px;height:4px;border-radius:99px;background:var(--cp-brand-grad);transform:scaleX(0);transition:transform .55s var(--cp-ease) .22s}
.cp-curtain.in .cp-curtain-line{transform:scaleX(1)}
@media(prefers-reduced-motion:reduce){.cp-splash,.cp-curtain,.cp-splash-inner,.cp-curtain-inner{transition-duration:.01ms;animation:none}.cp-splash-mark,.cp-splash-bar i{animation:none}}

.cp-splash-art{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.5;-webkit-mask-image:radial-gradient(115% 115% at 50% 45%,#000 40%,transparent 78%);mask-image:radial-gradient(115% 115% at 50% 45%,#000 40%,transparent 78%);animation:cp-art-drift 9s var(--cp-ease) infinite alternate}
.cp-curtain-art{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.42;-webkit-mask-image:radial-gradient(120% 120% at 50% 42%,#000 35%,transparent 80%);mask-image:radial-gradient(120% 120% at 50% 42%,#000 35%,transparent 80%)}
.cp-curtain-inner{position:relative}
@keyframes cp-art-drift{from{transform:scale(1.02) translateY(0)}to{transform:scale(1.09) translateY(-14px)}}
@media(prefers-reduced-motion:reduce){.cp-splash-art{animation:none}}
</style>
