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
  const isAdminRoute = String(to || "").startsWith("/admin");
  routeSkeleton.value = true;
  setTimeout(()=>{routeSkeleton.value=false;},perfLite()?260:420);
  if (isAdminRoute) return; // 后台高频操作不放全屏过场，只用局部骨架
  curtainTitleKey.value = pageTitleKeys[activePage.value] || "app.title";
  curtainPhase.value = "in"; playFx("nav");
  clearTimeout(curtainTimer);
  curtainTimer = setTimeout(() => { curtainPhase.value = "out"; }, perfLite()?220:380);
  setTimeout(() => { if (curtainPhase.value === "out") curtainPhase.value = "idle"; }, perfLite()?480:820);
});



// ===== 设备自动判断：手机流畅档 / 电脑全效果档 =====
const perfPref=ref(localStorage.getItem("cp-perf")||"auto"); // auto|lite|full
const perfTier=ref("full"); // 实际生效 lite|full
const perfLite=()=>perfTier.value==="lite";
const detectTier=()=>{
  let score=0;
  if(matchMedia("(pointer: coarse)").matches)score+=2;
  if(navigator.maxTouchPoints>1)score+=1;
  if(/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent))score+=2;
  if(Math.min(innerWidth,innerHeight)<=820)score+=2;
  if(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=4)score+=1;
  if(navigator.deviceMemory&&navigator.deviceMemory<=4)score+=1;
  if(navigator.connection?.saveData)score+=2;
  if(matchMedia("(prefers-reduced-motion: reduce)").matches)score+=3;
  return score>=4?"lite":"full";
};
const applyPerf=()=>{
  perfTier.value=perfPref.value==="auto"?detectTier():perfPref.value;
  document.documentElement.dataset.cpPerf=perfTier.value;
  if(perfLite()){glCleanup?.();glCleanup=null;if(glCanvas.value)glCanvas.value.style.display="none";}
  else if(glCanvas.value&&glCanvas.value.style.display==="none"){glCanvas.value.style.display="";initGL();}
};
const setPerf=(v)=>{perfPref.value=v;localStorage.setItem("cp-perf",v);applyPerf();};
// 帧率实测：自动档下持续掉帧则降流畅档（只降不升，防抖动）
const probeFps=()=>{
  if(perfPref.value!=="auto"||perfLite())return;
  let frames=0,slow=0,last=performance.now();
  const tick=(now)=>{const d=now-last;last=now;if(d>26)slow++;if(++frames<90)requestAnimationFrame(tick);
    else if(slow>28){perfTier.value="lite";document.documentElement.dataset.cpPerf="lite";glCleanup?.();glCleanup=null;if(glCanvas.value)glCanvas.value.style.display="none";}};
  requestAnimationFrame(tick);
};

// ===== 更高层次：主题引擎 / 声音触感 / WebGL极光 / 共享元素 / 路由骨架 =====
const cpThemes=[{id:"aurora",label:"极光"},{id:"obsidian",label:"曜石"},{id:"mist",label:"雾白"}];
const cpTheme=ref(localStorage.getItem("cp-theme")||"aurora");
const fxOpen=ref(false);
const fx=ref({sound:false,haptics:false,...JSON.parse(localStorage.getItem("cp-fx")||"{}")});
const routeSkeleton=ref(false);
const glCanvas=ref(null);
let audioCtx=null, glCleanup=null;
const applyTheme=()=>{document.documentElement.dataset.cpTheme=cpTheme.value;};
const setTheme=(id)=>{
  const run=()=>{cpTheme.value=id;localStorage.setItem("cp-theme",id);applyTheme();};
  if(document.startViewTransition&&!matchMedia("(prefers-reduced-motion: reduce)").matches)document.startViewTransition(run);else run();
  playFx("theme");
};
const saveFx=()=>localStorage.setItem("cp-fx",JSON.stringify(fx.value));
const playFx=(kind="nav")=>{
  if(fx.value.haptics&&navigator.vibrate)navigator.vibrate(kind==="theme"?[12,40,12]:10);
  if(!fx.value.sound)return;
  try{
    audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();
    if(audioCtx.state==="suspended")audioCtx.resume();
    const t=audioCtx.currentTime,notes=kind==="theme"?[523.25,783.99]:[659.25,987.77];
    notes.forEach((f,i)=>{
      const o=audioCtx.createOscillator(),g=audioCtx.createGain();
      o.type="sine";o.frequency.value=f;
      g.gain.setValueAtTime(0,t+i*.07);g.gain.linearRampToValueAtTime(.045,t+i*.07+.02);
      g.gain.exponentialRampToValueAtTime(.0001,t+i*.07+.42);
      o.connect(g).connect(audioCtx.destination);o.start(t+i*.07);o.stop(t+i*.07+.45);
    });
  }catch(e){/* 音效失败不影响功能 */}
};
// WebGL 极光/粒子：低端/省流量/reduced-motion 降级静态图
const initGL=()=>{
  const cv=glCanvas.value;if(!cv)return;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const low=(navigator.deviceMemory&&navigator.deviceMemory<=2)||(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=2)||navigator.connection?.saveData;
  if(reduced||low||perfLite()){cv.style.display="none";return;}
  let gl;try{gl=cv.getContext("webgl",{alpha:true,antialias:false});}catch(e){}
  if(!gl){cv.style.display="none";return;}
  const vs="attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  const fs=`precision mediump float;uniform vec2 r;uniform float t;uniform vec2 m;
  float h(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
  void main(){vec2 u=(gl_FragCoord.xy-.5*r)/r.y;u+=m*.12;
  float w=sin(u.x*3.+t*.35)*.22+sin(u.x*6.-t*.22)*.1;
  float band=exp(-pow((u.y-w)*2.6,2.));float band2=exp(-pow((u.y+w*.7+.28)*3.4,2.));
  vec3 c=vec3(.35,.3,.95)*band*.55+vec3(.9,.35,.95)*band2*.4+vec3(.1,.8,.95)*exp(-pow((u.y-w-.45)*4.,2.))*.3;
  vec2 g=floor(gl_FragCoord.xy/3.);float star=step(.997,h(g))*(.5+.5*sin(t*2.+h(g)*40.));
  c+=vec3(star)*.7;gl_FragColor=vec4(c,clamp(band+band2+star,0.,.85));}`;
  const sh=(type,src)=>{const o=gl.createShader(type);gl.shaderSource(o,src);gl.compileShader(o);return o;};
  const pr=gl.createProgram();gl.attachShader(pr,sh(gl.VERTEX_SHADER,vs));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,fs));gl.linkProgram(pr);
  if(!gl.getProgramParameter(pr,gl.LINK_STATUS)){cv.style.display="none";return;}
  gl.useProgram(pr);
  const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const loc=gl.getAttribLocation(pr,"p");gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
  const uR=gl.getUniformLocation(pr,"r"),uT=gl.getUniformLocation(pr,"t"),uM=gl.getUniformLocation(pr,"m");
  let mx=0,my=0,raf=0;const t0=performance.now();
  const resize=()=>{const d=Math.min(devicePixelRatio||1,1.5);cv.width=innerWidth*d*.6;cv.height=innerHeight*d*.6;gl.viewport(0,0,cv.width,cv.height);};
  const onMove=(e)=>{mx=(e.clientX/innerWidth-.5);my=-(e.clientY/innerHeight-.5);};
  const onGyro=(e)=>{if(e.gamma!=null){mx=Math.max(-.5,Math.min(.5,e.gamma/90));my=Math.max(-.5,Math.min(.5,(e.beta-45)/90));}};
  resize();addEventListener("resize",resize);addEventListener("pointermove",onMove,{passive:true});addEventListener("deviceorientation",onGyro);
  const loop=(now)=>{gl.uniform2f(uR,cv.width,cv.height);gl.uniform1f(uT,(now-t0)/1000);gl.uniform2f(uM,mx,my);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);raf=requestAnimationFrame(loop);};
  raf=requestAnimationFrame(loop);
  glCleanup=()=>{cancelAnimationFrame(raf);removeEventListener("resize",resize);removeEventListener("pointermove",onMove);removeEventListener("deviceorientation",onGyro);};
};
// 共享元素：文件行/卡片点击 morph 到预览容器（VT 优先的主题切换见 setTheme，此处 FLIP 兜底全浏览器）
const onSharedClick=(e)=>{
  if(perfLite()||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  const el=e.target.closest(".shell-main li,.shell-main tr,.shell-main .file-item,.shell-main [class*='file-card']");
  if(!el||e.target.closest("button,a,input,select,textarea"))return;
  const r=el.getBoundingClientRect();if(r.width<40||r.height<24)return;
  const clone=el.cloneNode(true);clone.classList.add("cp-morph-clone");
  Object.assign(clone.style,{left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px",opacity:"0.96"});
  document.body.appendChild(clone);
  let done=false;
  const finish=(target)=>{
    if(done)return;done=true;obs.disconnect();
    const tr=target?target.getBoundingClientRect():{left:innerWidth*.08,top:innerHeight*.12,width:innerWidth*.84,height:innerHeight*.7};
    requestAnimationFrame(()=>{Object.assign(clone.style,{left:tr.left+"px",top:tr.top+"px",width:tr.width+"px",height:tr.height+"px",opacity:"0"});});
    setTimeout(()=>clone.remove(),640);
  };
  const obs=new MutationObserver(()=>{
    const t=document.querySelector(".shell-main [class*='preview'],.shell-main dialog,[role='dialog']");
    if(t&&t.getBoundingClientRect().width>120)finish(t);
  });
  obs.observe(document.body,{childList:true,subtree:true});
  setTimeout(()=>finish(null),900);
  playFx("nav");
};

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

  // 页脚版权年份动态化：已保存配置里的旧年份渲染时替换为当前年份
  const footerContent = computed(() =>
    String(siteConfigStore.siteFooterMarkdown || "").replace(/(©|Copyright)\s*\d{4}/gi, `$1 ${new Date().getFullYear()}`)
  );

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
      const wait = Math.max(0, (perfLite()?350:900) - (Date.now() - startedAt));
      setTimeout(() => {
        splashPhase.value = "fade";
        setTimeout(() => { splashPhase.value = "gone"; }, perfLite()?350:780);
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

    applyTheme(); applyPerf(); initGL(); setTimeout(probeFps,1600); document.addEventListener("click",onSharedClick,true);
    log.debug("应用初始化完成");

    useEventListener(window, "global-message", handleGlobalMessageEvent);
    useEventListener(window, "global-message-clear", handleGlobalMessageClearEvent);
  });


</script>

<template>
  <div class="shell" :class="{ dark: isDarkMode }">
    <canvas ref="glCanvas" class="cp-gl" aria-hidden="true"></canvas>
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
          
          <div class="fx-wrap">
            <button type="button" class="icon-btn" @click="fxOpen=!fxOpen" aria-label="主题与效果" title="主题与效果"><span class="fx-dots"><i></i><i></i><i></i></span></button>
            <div v-if="fxOpen" class="fx-panel">
              <div class="fx-themes">
                <button v-for="th in cpThemes" :key="th.id" type="button" class="fx-theme" :class="{active:cpTheme===th.id}" @click="setTheme(th.id)"><span class="fx-swatch" :data-theme="th.id"></span>{{ th.label }}</button>
              </div>
              <div class="fx-perf"><span class="fx-perf-label">动画效果 · 当前{{ perfLite() ? "流畅档" : "全效果档" }}{{ perfPref === "auto" ? "（自动按设备判定）" : "" }}</span><div class="fx-perf-btns"><button type="button" :class="{active:perfPref==='auto'}" @click="setPerf('auto')">自动</button><button type="button" :class="{active:perfPref==='lite'}" @click="setPerf('lite')">流畅</button><button type="button" :class="{active:perfPref==='full'}" @click="setPerf('full')">全效果</button></div></div>
              <label class="fx-row"><span>过场音效</span><input type="checkbox" v-model="fx.sound" @change="saveFx" /></label>
              <label class="fx-row"><span>振动反馈</span><input type="checkbox" v-model="fx.haptics" @change="saveFx" /></label>
            </div>
          </div>
          <button type="button" class="icon-btn" @click="toggleThemeMode" :aria-label="$t('theme.toggle')" :title="themeMode === 'auto' ? '深浅色：跟随系统（点击切换）' : themeMode === 'dark' ? '深浅色：深色（点击切换）' : '深浅色：浅色（点击切换）'">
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

    <div class="cp-route-skeleton" :class="{on:routeSkeleton}" aria-hidden="true"><div class="cp-skeleton row tall"></div><div class="cp-skeleton row"></div><div class="cp-skeleton row"></div></div>
    <main class="shell-main" :class="{ 'with-pad': activePage !== 'admin' }">
      <router-view :dark-mode="isDarkMode" class="shell-view" :class="{ fading: transitioning }" />
    </main>

    <footer v-if="shouldShowFooter" class="shell-footer">
      <div class="footer-inner">
        <FooterMarkdownRenderer :content="footerContent" :dark-mode="isDarkMode" />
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
.header-inner{position:relative;z-index:2;max-width:var(--cp-shell-max);margin:0 auto;min-height:76px;display:flex;align-items:center;gap:22px;padding:10px 14px 10px 20px;border-radius:26px;background:linear-gradient(160deg,color-mix(in srgb,var(--cp-glass) 58%,transparent),color-mix(in srgb,var(--cp-glow-a) 22%,transparent));border:1px solid color-mix(in srgb,var(--cp-border) 72%,transparent);backdrop-filter:blur(22px) saturate(1.7);box-shadow:var(--cp-elev-2),inset 0 1px 0 rgba(255,255,255,.22);transition:box-shadow var(--cp-dur) var(--cp-ease),background var(--cp-dur) var(--cp-ease),transform var(--cp-dur) var(--cp-ease);animation:cp-page-in var(--cp-dur-slow) var(--cp-ease) both}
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
.shell-main{position:relative;z-index:auto;flex:1;display:flex;flex-direction:column;width:100%;max-width:var(--cp-shell-max);margin:0 auto;padding:34px 20px 0;box-sizing:border-box;overflow-x:clip;animation:cp-page-in var(--cp-dur-slow) var(--cp-ease) both}
.shell-main.with-pad{padding-bottom:56px}
.shell-view{flex:1;display:flex;flex-direction:column;transition:opacity var(--cp-dur) var(--cp-ease),transform var(--cp-dur) var(--cp-ease)}
.shell-view.fading{opacity:0;transform:translateY(8px)}
/* 页脚玻璃大卡 */
.shell-footer{position:relative;z-index:auto;margin-top:auto;padding:0 20px 22px}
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
  .mobile-panel{position:absolute;left:12px;right:12px;top:calc(100% + 10px);z-index:130;display:grid;gap:4px;margin:0;padding:0 10px;border-radius:24px;background:var(--cp-popover-bg);border:1px solid transparent;backdrop-filter:blur(32px) saturate(1.7);-webkit-backdrop-filter:blur(32px) saturate(1.7);box-shadow:var(--cp-elev-2);max-height:0;overflow:hidden;opacity:0;visibility:hidden;transform:translateY(-8px) scale(.99);pointer-events:none;transition:max-height .48s var(--cp-ease),opacity .36s var(--cp-ease),padding .48s var(--cp-ease),transform .48s var(--cp-ease),visibility .48s}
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

/* WebGL 极光层（加载幕/首页透出，静态图为降级） */
.cp-gl{position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;opacity:.75;-webkit-mask-image:linear-gradient(to bottom,#000 55%,transparent 96%);mask-image:linear-gradient(to bottom,#000 55%,transparent 96%)}
.cp-splash{z-index:200}.shell-main,.shell-footer{position:relative;z-index:auto}
/* 顶栏及其浮层（主题面板/语言下拉/移动导航）必须高于主内容，避免被后绘的 main 盖住穿透 */
.shell-header{position:sticky;z-index:120}
/* 主题/效果面板 */
.fx-wrap{position:relative}
.fx-dots{display:flex;gap:3px}.fx-dots i{width:8px;height:8px;border-radius:50%;background:var(--cp-brand-1)}.fx-dots i:nth-child(2){background:var(--cp-brand-2)}.fx-dots i:nth-child(3){background:var(--cp-brand-3)}
.fx-panel{position:absolute;right:0;top:calc(100% + 12px);z-index:140;width:min(260px,calc(100vw - 24px));padding:14px;border-radius:22px;background:var(--cp-popover-bg);border:1px solid var(--cp-border);backdrop-filter:blur(32px) saturate(1.7);-webkit-backdrop-filter:blur(32px) saturate(1.7);box-shadow:var(--cp-elev-2),0 24px 64px rgba(67,56,202,.28);animation:cp-content-in .38s var(--cp-ease) both}
.fx-themes{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}
.fx-theme{display:grid;justify-items:center;gap:6px;padding:10px 4px;border-radius:16px;border:1px solid var(--cp-border-soft);background:var(--cp-track);color:inherit;font-size:13px;cursor:pointer;transition:transform var(--cp-dur-fast) var(--cp-ease),border-color var(--cp-dur-fast) var(--cp-ease)}
.fx-theme:hover{transform:translateY(-2px)}.fx-theme.active{border-color:var(--cp-brand-2);box-shadow:var(--cp-ring)}
.fx-swatch{width:30px;height:30px;border-radius:50%;box-shadow:inset 0 1px 0 rgba(255,255,255,.5)}
.fx-swatch[data-theme="aurora"]{background:linear-gradient(135deg,#5b5bd6,#9333ea,#e879f9)}
.fx-swatch[data-theme="obsidian"]{background:linear-gradient(135deg,#0284c7,#2563eb,#06b6d4)}
.fx-swatch[data-theme="mist"]{background:linear-gradient(135deg,#475569,#94a3b8,#e7e5e4)}
.fx-row{display:flex;align-items:center;justify-content:space-between;padding:9px 4px;font-size:14px;cursor:pointer}
.fx-row input{width:20px;height:20px;accent-color:var(--cp-brand-2)}
@media(max-width:760px){.fx-panel{position:fixed;right:12px;left:auto;top:calc(92px + var(--cp-safe-t,0px));max-width:calc(100vw - 24px)}}

/* 响应式外壳：安全区/平板/手机断点 */
.shell-header{padding-top:var(--cp-safe-t)}
.shell-footer{padding-bottom:calc(22px + var(--cp-safe-b))}
@media(max-width:1100px){.pill-nav a{padding:10px 16px}.brand-title{font-size:20px}}
@media(max-width:768px){.header-inner{gap:8px}.header-actions{gap:2px}.icon-btn{width:44px;height:44px;border-radius:13px}.brand-title{font-size:18px;max-width:34vw;overflow:hidden;text-overflow:ellipsis}}
@media(max-width:480px){.brand-title{display:none}.fx-panel{width:min(230px,calc(100vw - 24px))}}
@media(orientation:landscape) and (max-height:500px){.header-inner{min-height:56px}.brand-mark{width:38px;height:38px}.shell-main{padding-top:16px}}

.fx-perf{display:grid;gap:8px;padding:10px 2px 4px}.fx-perf-label{font-size:13px;color:var(--cp-text-2)}
.fx-perf-btns{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.fx-perf-btns button{min-height:36px;border-radius:12px;border:1px solid var(--cp-border);background:var(--cp-track);color:var(--cp-text-2);cursor:pointer;transition:all .25s var(--cp-ease)}
.fx-perf-btns button.active{background:var(--cp-brand-grad,linear-gradient(135deg,#6366f1,#d946ef));color:#fff;border-color:transparent}
html[data-cp-perf="lite"] .header-inner,html[data-cp-perf="lite"] .footer-inner,html[data-cp-perf="lite"] .fx-panel,html[data-cp-perf="lite"] .mobile-panel,html[data-cp-perf="lite"] .pill-nav{backdrop-filter:blur(8px) saturate(1.2);-webkit-backdrop-filter:blur(8px) saturate(1.2)}
html[data-cp-perf="lite"] .s-orb{filter:blur(48px)}
html[data-cp-perf="lite"] .cp-splash{transition-duration:.35s}
html[data-cp-perf="lite"] .cp-gl{display:none}
.shell-header::before{content:"";position:absolute;inset:-18px 0 auto;height:calc(100% + 40px);pointer-events:none;background:linear-gradient(180deg,color-mix(in srgb,var(--cp-bg) 66%,transparent),color-mix(in srgb,var(--cp-bg) 28%,transparent) 60%,transparent);-webkit-mask-image:linear-gradient(180deg,#000 52%,transparent);mask-image:linear-gradient(180deg,#000 52%,transparent);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);z-index:-1}
</style>

