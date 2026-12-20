<template>
  <div class="admin-shell h-screen" :class="darkMode ? 'bg-gray-900' : 'bg-gray-100'">
    <AdminSidebar
      :dark-mode="darkMode"
      :permissions="userPermissions"
      :is-mobile-sidebar-open="isMobileSidebarOpen"
      @close-mobile-sidebar="closeMobileSidebar"
      @sidebar-toggle="handleSidebarToggle"
      @logout="handleLogout"
    />

    <!-- 移动端顶部栏 -->
    <AdminHeader :dark-mode="darkMode" @toggle-mobile-sidebar="toggleMobileSidebar" />

    <!-- 主内容区域 - 混合导航模式，响应侧边栏收缩状态 -->
    <main
      class="admin-main w-full md:w-auto md:fixed md:left-64 md:top-16 md:right-0 md:bottom-0 md:overflow-y-auto focus:outline-none z-40 transition-all duration-300"
      :class="[sidebarCollapsed ? 'md:left-16' : 'md:left-64', darkMode ? 'bg-gray-900' : 'bg-white md:bg-gray-100']"
    >
      <!-- 背景颜色包装器 -->
      <div class="admin-stage min-h-full flex flex-col pt-2 md:pt-4 pb-4 px-2 sm:px-4 md:px-6 lg:px-8" :class="darkMode ? 'bg-gray-900' : 'bg-gray-100 md:bg-transparent'">
        <!-- 内容区域 -->
        <div class="admin-column w-full mx-auto flex-1 flex flex-col" style="max-width: 1280px">
          <div class="admin-panel rounded-lg flex-1 flex flex-col" :class="darkMode ? 'bg-gray-800' : 'bg-white border border-gray-200'">
            <!-- 页面内容 -->
            <div class="admin-panel-inner p-2 md:p-4 flex-1 flex flex-col">
              <router-view :permissions="userPermissions" :dark-mode="darkMode" @logout="handleLogout" />
            </div>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useEventListener } from "@vueuse/core";
import AdminSidebar from "@/modules/admin/components/AdminSidebar.vue";
import AdminHeader from "@/modules/admin/components/AdminHeader.vue";
import { useAuthStore } from "@/stores/authStore.js";
import { useThemeMode } from "@/composables/core/useThemeMode.js";


const { isDarkMode: darkMode } = useThemeMode();
const authStore = useAuthStore();
const router = useRouter();


// 计算用户权限
const userPermissions = computed(() => ({
  isAdmin: authStore.isAdmin,
  text: authStore.hasTextManagePermission,
  file: authStore.hasFileManagePermission,
  mount: authStore.hasMountPermission,
}));

const isMobileSidebarOpen = ref(false);
const sidebarCollapsed = ref(false);

const toggleMobileSidebar = () => {
  isMobileSidebarOpen.value = !isMobileSidebarOpen.value;
};

const closeMobileSidebar = () => {
  isMobileSidebarOpen.value = false;
};

// 处理侧边栏收缩状态变化
const handleSidebarToggle = (event) => {
  sidebarCollapsed.value = event.collapsed;
};

// 在组件加载时验证认证状态
onMounted(async () => {
  // 如果需要重新验证，则进行验证
  if (authStore.needsRevalidation) {
    await authStore.validateAuth();
  }

  // 监听认证状态变化事件（VueUse 自动管理监听器与清理）
  useEventListener(window, "auth-state-changed", handleAuthStateChange);
});


// 处理认证状态变化
const handleAuthStateChange = (event) => {
  // 由于使用了响应式的计算属性，UI会自动更新
};

const emit = defineEmits(["logout"]);

// 处理登出
const handleLogout = async () => {
  await authStore.logout();
  // 登出后重定向到首页
  router.push({ name: "Home" });
};
</script>

<style scoped>
/* 大改版 B · 管理外壳：侧栏/内容层级。脚本与绑定未动，模板仅加语义 class。
   只引用 --cp-* token；统一缓动 cubic-bezier(.22,1,.36,1)；边界一律过渡色。 */
.admin-shell{
  --b-ease:cubic-bezier(.22,1,.36,1);
  position:relative;
  color:var(--cp-text);
  background:
    radial-gradient(64rem 42rem at 12% -12%,var(--cp-glow-a),transparent 62%),
    radial-gradient(54rem 38rem at 108% -4%,var(--cp-glow-b),transparent 58%),
    radial-gradient(46rem 34rem at 55% 118%,var(--cp-glow-c),transparent 60%),
    var(--cp-bg,var(--cp-surface));
}
/* 主区：与侧栏之间不用硬分割线，用渐变光晕 + 内侧过渡阴影分层 */
.admin-main{
  background:transparent !important;
  transition:left .45s var(--b-ease),background-color .45s var(--b-ease);
  scrollbar-width:thin;
  scrollbar-color:color-mix(in srgb,var(--cp-text-2) 32%,transparent) transparent;
}
.admin-main::-webkit-scrollbar{width:8px}
.admin-main::-webkit-scrollbar-thumb{border-radius:99px;background:color-mix(in srgb,var(--cp-text-2) 28%,transparent)}
.admin-main::-webkit-scrollbar-track{background:transparent}
@media(min-width:768px){
  .admin-main{box-shadow:inset 24px 0 48px -32px var(--cp-glow-a)}
}
.admin-stage{
  background:transparent !important;
  padding-top:clamp(.75rem,2.2vw,1.75rem);
  padding-bottom:clamp(1rem,2.6vw,2.25rem);
  padding-left:clamp(.5rem,2.4vw,2.25rem);
  padding-right:clamp(.5rem,2.4vw,2.25rem);
}
.admin-column{max-width:1400px !important}
/* 内容大卡：玻璃 + 渐变描边（双层背景）+ 顶部高光，替代原白卡+灰边 */
.admin-panel{
  position:relative;
  border:1px solid transparent !important;
  border-radius:var(--cp-radius-xl,28px) !important;
  background:
    linear-gradient(165deg,color-mix(in srgb,var(--cp-surface) 92%,transparent),color-mix(in srgb,var(--cp-surface) 78%,transparent)) padding-box,
    linear-gradient(150deg,color-mix(in srgb,var(--cp-border) 90%,transparent),color-mix(in srgb,var(--cp-glow-b) 55%,transparent) 45%,color-mix(in srgb,var(--cp-border) 35%,transparent)) border-box !important;
  -webkit-backdrop-filter:blur(22px) saturate(1.55);
  backdrop-filter:blur(22px) saturate(1.55);
  box-shadow:var(--cp-elev-2),inset 0 1px 0 color-mix(in srgb,#fff 22%,transparent);
  animation:b-panel-in .6s var(--b-ease) both;
  transition:box-shadow .45s var(--b-ease),background-color .45s var(--b-ease);
}
.admin-panel::before{
  content:"";position:absolute;inset:0 0 auto;height:120px;border-radius:inherit;pointer-events:none;
  background:linear-gradient(180deg,color-mix(in srgb,var(--cp-glow-a) 42%,transparent),transparent);
  -webkit-mask-image:linear-gradient(180deg,#000,transparent);
  mask-image:linear-gradient(180deg,#000,transparent);
}
@keyframes b-panel-in{from{opacity:0;transform:translateY(14px) scale(.995)}to{opacity:1;transform:none}}
.admin-panel-inner{
  position:relative;
  padding:clamp(.85rem,2.4vw,2rem) !important;
  gap:1rem;
}
/* 旧工具类兜底映射（模板条件类仍在，统一到 token） */
.bg-white{background:var(--cp-surface)}
.bg-gray-800{background:var(--cp-surface)}
.bg-gray-900{background:transparent}
.bg-gray-100{background:transparent}
.border-gray-200{border-color:transparent}
.rounded-lg{border-radius:var(--cp-radius-xl,28px)}
.transition-all{transition-timing-function:var(--b-ease)}
.duration-300{transition-duration:.45s}
@media(max-width:767px){
  .admin-panel{border-radius:var(--cp-radius-lg,22px) !important}
  .admin-stage{padding-left:.5rem;padding-right:.5rem}
}
@media(prefers-reduced-motion:reduce){
  .admin-panel{animation:none}
  .admin-main{transition:none}
}
</style>
