<script setup>
import { ref, reactive, onMounted } from "vue";
import { useLocalStorage } from "@vueuse/core";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { ApiStatus } from "@/api/ApiStatus";
import { useAuthStore } from "@/stores/authStore.js";
import { IconKey, IconUser, IconUsers } from "@/components/icons";
import { createLogger } from "@/utils/logger.js";

const props = defineProps({
  darkMode: {
    type: Boolean,
    required: true,
  },
});

const router = useRouter();
const { t } = useI18n();
const log = createLogger("AdminLoginView");
const authStore = useAuthStore();

const loading = ref(false);
const error = ref("");
const isApiKeyMode = ref(false);
const guestEnabled = ref(false);
const rememberMe = ref(false);

const form = reactive({
  username: "",
  password: "",
});

const apiKeyForm = reactive({
  apiKey: "",
});

const toggleLoginMode = () => {
  isApiKeyMode.value = !isApiKeyMode.value;
  error.value = "";
};

const LOGIN_PREF_KEY = "cp_admin_login_pref";
const storedLoginPref = useLocalStorage(LOGIN_PREF_KEY, null);

const loadRemembered = () => {
  try {
    const data = storedLoginPref.value;
    if (!data) return;

    if (data.lastMode === "admin") {
      isApiKeyMode.value = false;
      if (data.rememberAdmin && data.adminUsername) {
        form.username = data.adminUsername;
        rememberMe.value = true;
      }
    } else if (data.lastMode === "apikey") {
      isApiKeyMode.value = true;
      if (data.rememberApiKey && data.apiKey) {
        apiKeyForm.apiKey = data.apiKey;
        rememberMe.value = true;
      }
    }
  } catch {
    // ignore
  }
};

const saveRemembered = (mode) => {
  const payload = {
    lastMode: mode,
    rememberAdmin: mode === "admin" && rememberMe.value,
    adminUsername: mode === "admin" && rememberMe.value ? form.username : "",
    rememberApiKey: mode === "apikey" && rememberMe.value,
    apiKey: mode === "apikey" && rememberMe.value ? apiKeyForm.apiKey : "",
  };
  try {
    storedLoginPref.value = payload;
  } catch {
    // ignore
  }
};

const handleLogin = async () => {
  if (isApiKeyMode.value) {
    return handleApiKeyLogin();
  }

  if (!form.username || !form.password) {
    error.value = t("admin.login.inputRequired.usernamePassword");
    return;
  }

  loading.value = true;
  error.value = "";

  try {
    await authStore.adminLogin(form.username, form.password);
    saveRemembered("admin");

    // 登录成功，智能重定向到合适的管理页面
    const redirectQuery = router.currentRoute.value.query.redirect;
    if (redirectQuery) {
      router.push(redirectQuery);
    } else {
      // 没有指定重定向路径，使用智能重定向
      router.push("/admin");
    }
  } catch (err) {
    log.error("管理员登录失败:", err);
    if (err.status === ApiStatus.UNAUTHORIZED || err.response?.status === ApiStatus.UNAUTHORIZED || err.code === ApiStatus.UNAUTHORIZED) {
      error.value = t("admin.login.errors.invalidCredentials") || "用户名或密码错误";
    } else if (err.message && err.message.includes("认证失败")) {
      error.value = t("admin.login.errors.invalidCredentials") || "用户名或密码错误";
    } else {
      error.value = err.message || t("admin.login.errors.loginFailed");
    }
  } finally {
    loading.value = false;
  }
};

const handleApiKeyLogin = async () => {
  if (!apiKeyForm.apiKey) {
    error.value = t("admin.login.inputRequired.apiKey");
    return;
  }

  loading.value = true;
  error.value = "";

  try {
    await authStore.apiKeyLogin(apiKeyForm.apiKey);
    saveRemembered("apikey");

    // 登录成功，智能重定向到合适的管理页面
    const redirectQuery = router.currentRoute.value.query.redirect;
    if (redirectQuery) {
      router.push(redirectQuery);
    } else {
      // 没有指定重定向路径，使用智能重定向
      router.push("/admin");
    }
  } catch (err) {
    log.error("API密钥验证失败:", err);
    // 优先使用HTTP状态码判断错误类型，更可靠
    if (err.status === ApiStatus.UNAUTHORIZED || err.response?.status === ApiStatus.UNAUTHORIZED || err.code === ApiStatus.UNAUTHORIZED) {
      // 401 Unauthorized - API密钥无效
      error.value = t("admin.login.errors.invalidApiKey") || "API密钥无效或未授权";
    } else if (err.status === ApiStatus.FORBIDDEN || err.response?.status === ApiStatus.FORBIDDEN || err.code === ApiStatus.FORBIDDEN) {
      // 403 Forbidden - 权限不足
      error.value = t("admin.login.errors.insufficientPermissions") || "API密钥权限不足";
    } else if (err.message && err.message.includes("认证失败")) {
      // 特殊处理：如果错误消息包含"认证失败"，显示API密钥无效
      error.value = t("admin.login.errors.invalidApiKey") || "API密钥无效或未授权";
    } else {
      // 后备判断：基于错误消息内容判断错误类型（保持兼容性）
      error.value = err.message || t("admin.login.errors.keyValidationFailed");
    }
  } finally {
    loading.value = false;
  }
};

const handleGuestLogin = async () => {
  loading.value = true;
  error.value = "";

  try {
    await authStore.guestLogin();

    const redirectQuery = router.currentRoute.value.query.redirect;
    if (typeof redirectQuery === "string" && redirectQuery.startsWith("/mount-explorer")) {
      router.push(redirectQuery);
    } else {
      router.push({ name: "MountExplorer" });
    }
  } catch (err) {
    log.error("游客登录失败:", err);
    error.value = err.message || t("admin.login.errors.guestLoginFailed", "游客登录失败");
  } finally {
    loading.value = false;
  }
};

onMounted(async () => {
  loadRemembered();
  try {
    const resp = await import("@/api").then((m) => m.api.system.getGuestConfig());
    const data = resp?.data ?? resp;
    guestEnabled.value = Boolean(data && data.enabled && data.key);
  } catch {
    guestEnabled.value = false;
  }
});
</script>

<template>
  <div class="login-shell" :class="{ dark: darkMode }">
    <div class="login-aurora" aria-hidden="true"><i class="orb orb-a"></i><i class="orb orb-b"></i><i class="orb orb-c"></i><i class="grid-fade"></i></div>
    <main class="login-stage">
      <section class="login-card" role="form" :aria-label="isApiKeyMode ? $t('admin.login.apiKeyAuth') : $t('admin.login.adminLogin')">
        <header class="brand">
          <div class="brand-mark" aria-hidden="true"><span></span></div>
          <p class="brand-name">CloudPaste</p>
          <h1>{{ isApiKeyMode ? $t("admin.login.apiKeyAuth") : $t("admin.login.adminLogin") }}</h1>
        </header>

        <div class="mode-switch" role="tablist">
          <button type="button" role="tab" :aria-selected="!isApiKeyMode" :class="{ active: !isApiKeyMode }" @click="isApiKeyMode && toggleLoginMode()">
            <IconUser aria-hidden="true" />{{ $t("admin.login.useAdminAccount") }}
          </button>
          <button type="button" role="tab" :aria-selected="isApiKeyMode" :class="{ active: isApiKeyMode }" @click="!isApiKeyMode && toggleLoginMode()">
            <IconKey aria-hidden="true" />{{ $t("admin.login.useApiKey") }}
          </button>
        </div>

        <form v-if="isApiKeyMode" class="login-form" @submit.prevent="handleLogin">
          <label class="field"><span>{{ $t("admin.login.apiKey") }}</span>
            <input id="apiKey" v-model="apiKeyForm.apiKey" name="apiKey" type="password" required autocomplete="off" spellcheck="false" />
          </label>
          <label class="remember"><input id="remember-api-key" v-model="rememberMe" type="checkbox" /><span>{{ $t("admin.login.rememberMe") }}</span></label>
          <p v-if="error" class="error-box" role="alert">{{ error }}</p>
          <button type="submit" class="submit-btn" :disabled="loading">
            <span v-if="loading" class="spinner" aria-hidden="true"></span>{{ loading ? t("common.loading") : t("common.confirm") }}
          </button>
        </form>

        <form v-else class="login-form" @submit.prevent="handleLogin">
          <label class="field"><span>{{ $t("admin.login.username") }}</span>
            <input id="username" v-model="form.username" name="username" type="text" required autocomplete="username" spellcheck="false" />
          </label>
          <label class="field"><span>{{ $t("admin.login.password") }}</span>
            <input id="password" v-model="form.password" name="password" type="password" autocomplete="current-password" required />
          </label>
          <label class="remember"><input id="remember-admin" v-model="rememberMe" type="checkbox" /><span>{{ $t("admin.login.rememberMe") }}</span></label>
          <p v-if="error" class="error-box" role="alert">{{ error }}</p>
          <button type="submit" class="submit-btn" :disabled="loading">
            <span v-if="loading" class="spinner" aria-hidden="true"></span>{{ loading ? $t("admin.login.loggingIn") : $t("admin.login.loginButton") }}
          </button>
        </form>

        <button v-if="guestEnabled" type="button" class="guest-btn" :disabled="loading" @click="handleGuestLogin">
          <IconUsers aria-hidden="true" />{{ $t("admin.login.useGuest", "以游客身份访问") }}
        </button>
      </section>
    </main>
  </div>
</template>

<style scoped>
/* 大改版 B · 登录：居中大玻璃卡 + 渐变品牌 + 大尺寸输入。
   脚本/模板逐字未动；只引用 --cp-* token；统一缓动 cubic-bezier(.22,1,.36,1)；
   全宽出血 + mask 淡出，边界无硬边。 */
.login-shell{
  --b-ease:cubic-bezier(.22,1,.36,1);
  position:relative;min-height:100dvh;width:100vw;margin-left:calc(50% - 50vw);
  overflow:hidden;background:transparent;color:var(--cp-text);
  font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;
}
.login-aurora{position:absolute;inset:0;pointer-events:none;-webkit-mask-image:linear-gradient(180deg,transparent,#000 12%,#000 88%,transparent);mask-image:linear-gradient(180deg,transparent,#000 12%,#000 88%,transparent)}
.orb{position:absolute;border-radius:50%;filter:blur(80px);animation:b-drift 14s var(--b-ease) infinite alternate}
.orb-a{width:640px;height:640px;left:-180px;top:-260px;background:var(--cp-glow-a);opacity:.95}
.orb-b{width:560px;height:560px;right:-150px;top:-200px;background:var(--cp-glow-b);opacity:.9;animation-delay:-5s}
.orb-c{width:520px;height:520px;left:40%;bottom:-340px;background:var(--cp-glow-c);opacity:.85;animation-delay:-9s}
@keyframes b-drift{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(36px,24px,0) scale(1.07)}}
.grid-fade{position:absolute;inset:0;background-image:linear-gradient(color-mix(in srgb,var(--cp-text-2) 9%,transparent) 1px,transparent 1px),linear-gradient(90deg,color-mix(in srgb,var(--cp-text-2) 9%,transparent) 1px,transparent 1px);background-size:48px 48px;-webkit-mask-image:radial-gradient(72% 62% at 50% 42%,#000,transparent);mask-image:radial-gradient(72% 62% at 50% 42%,#000,transparent)}
.login-stage{position:relative;z-index:1;min-height:100dvh;display:grid;place-items:center;padding:clamp(20px,5vh,56px) 18px}
/* 大玻璃卡：渐变描边 + 顶部光晕 + 深投影 */
.login-card{
  position:relative;width:min(464px,100%);
  padding:clamp(36px,6vw,52px) clamp(26px,6vw,46px) clamp(30px,5vw,40px);
  border:1px solid transparent;border-radius:var(--cp-radius-xl,32px);
  background:
    linear-gradient(168deg,color-mix(in srgb,var(--cp-surface) 94%,transparent),color-mix(in srgb,var(--cp-surface) 80%,transparent)) padding-box,
    linear-gradient(155deg,color-mix(in srgb,var(--cp-border) 95%,transparent),color-mix(in srgb,var(--cp-glow-b) 65%,transparent) 42%,color-mix(in srgb,var(--cp-border) 30%,transparent)) border-box;
  -webkit-backdrop-filter:blur(26px) saturate(1.6);backdrop-filter:blur(26px) saturate(1.6);
  box-shadow:var(--cp-elev-2),inset 0 1px 0 color-mix(in srgb,#fff 26%,transparent);
  animation:b-card-in .65s var(--b-ease) both;
  transition:transform .5s var(--b-ease),box-shadow .5s var(--b-ease);
}
.login-card::before{content:"";position:absolute;inset:0 0 auto;height:150px;border-radius:inherit;pointer-events:none;background:linear-gradient(180deg,color-mix(in srgb,var(--cp-glow-a) 55%,transparent),transparent);-webkit-mask-image:linear-gradient(180deg,#000,transparent);mask-image:linear-gradient(180deg,#000,transparent)}
.login-card:hover{transform:translateY(-3px)}
@keyframes b-card-in{from{opacity:0;transform:translateY(18px) scale(.982)}to{opacity:1;transform:none}}
.brand{position:relative;text-align:center;margin-bottom:30px}
.brand-mark{width:68px;height:68px;margin:0 auto 18px;border-radius:21px;background:var(--cp-brand-grad);display:grid;place-items:center;box-shadow:0 18px 42px color-mix(in srgb,var(--cp-glow-b) 70%,transparent),inset 0 1px 0 rgba(255,255,255,.45)}
.brand-mark span{width:30px;height:30px;border-radius:10px;background:rgba(255,255,255,.94);box-shadow:inset 0 0 0 7px color-mix(in srgb,var(--cp-glow-b) 55%,transparent)}
.brand-name{margin:0;font-size:12.5px;font-weight:700;letter-spacing:.22em;text-transform:uppercase;color:var(--cp-text-2)}
.brand h1{margin:10px 0 0;font-size:clamp(28px,6vw,34px);line-height:1.15;font-weight:800;letter-spacing:-.03em;background:var(--cp-brand-grad);-webkit-background-clip:text;background-clip:text;color:transparent}
/* 分段控件：滑动指示器，文字换行不截断（min-height 保证两行完整显示） */
.mode-switch{position:relative;display:grid;grid-template-columns:1fr 1fr;padding:5px;border-radius:18px;background:var(--cp-track);box-shadow:inset 0 1px 3px color-mix(in srgb,var(--cp-text) 7%,transparent);margin-bottom:28px}
.mode-switch::before{content:"";position:absolute;top:5px;bottom:5px;left:5px;width:calc(50% - 5px);border-radius:14px;background:var(--cp-seg-thumb,var(--cp-surface));box-shadow:var(--cp-elev-1);transition:transform .45s var(--b-ease)}
.mode-switch:has(button.active:last-child)::before{transform:translateX(100%)}
.mode-switch button{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;gap:7px;min-height:50px;padding:8px 10px;white-space:normal;line-height:1.3;overflow-wrap:anywhere;text-align:center;border:0;border-radius:14px;background:transparent;color:var(--cp-text-2);font-size:14px;font-weight:600;cursor:pointer;transition:color .3s var(--b-ease),opacity .3s var(--b-ease)}
.mode-switch button.active{color:var(--cp-text)}
.mode-switch button:focus-visible{outline:2px solid color-mix(in srgb,var(--cp-glow-b) 80%,transparent);outline-offset:2px}
.login-form{position:relative;display:grid;gap:20px;animation:b-form-fade .45s var(--b-ease) both}
@keyframes b-form-fade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.field{display:grid;gap:9px;font-size:13.5px;font-weight:650;letter-spacing:.02em;color:var(--cp-text-2)}
.field input{height:57px;padding:0 18px;border-radius:17px;border:1px solid var(--cp-border);background:var(--cp-glass,var(--cp-surface));color:var(--cp-text);font-size:16px;outline:none;box-shadow:inset 0 1px 2px color-mix(in srgb,var(--cp-text) 5%,transparent);transition:border-color .3s var(--b-ease),box-shadow .3s var(--b-ease),background-color .3s var(--b-ease)}
.field input:hover{border-color:color-mix(in srgb,var(--cp-border) 55%,var(--cp-text-2))}
.field input:focus{border-color:color-mix(in srgb,var(--cp-glow-b) 85%,transparent);box-shadow:0 0 0 4px color-mix(in srgb,var(--cp-glow-a) 55%,transparent)}
.remember{display:flex;align-items:center;gap:10px;font-size:14.5px;color:var(--cp-text-2);cursor:pointer;user-select:none;width:fit-content}
.remember input{width:18px;height:18px;accent-color:var(--cp-brand-1,#6366f1);cursor:pointer}
.error-box{margin:0;padding:14px 16px;border-radius:16px;font-size:14px;line-height:1.5;background:rgba(239,68,68,.1);color:#b91c1c;border:1px solid rgba(239,68,68,.24);animation:b-form-fade .4s var(--b-ease) both}
.dark .error-box{color:#fca5a5}
.submit-btn{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;height:58px;margin-top:4px;border:0;border-radius:18px;background:var(--cp-brand-grad);color:#fff;font-size:16px;font-weight:700;letter-spacing:.01em;cursor:pointer;box-shadow:0 16px 36px color-mix(in srgb,var(--cp-glow-b) 62%,transparent),inset 0 1px 0 rgba(255,255,255,.35);transition:transform .35s var(--b-ease),box-shadow .35s var(--b-ease),opacity .35s var(--b-ease),filter .35s var(--b-ease)}
.submit-btn:hover:not(:disabled){transform:translateY(-2px);filter:brightness(1.05);box-shadow:0 22px 44px color-mix(in srgb,var(--cp-glow-b) 72%,transparent),inset 0 1px 0 rgba(255,255,255,.35)}
.submit-btn:active:not(:disabled){transform:scale(.985)}
.submit-btn:disabled{opacity:.62;cursor:not-allowed}
.spinner{width:18px;height:18px;border-radius:50%;border:2.5px solid rgba(255,255,255,.35);border-top-color:#fff;animation:b-spin .7s linear infinite}
@keyframes b-spin{to{transform:rotate(360deg)}}
.guest-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:52px;margin-top:18px;padding:8px 12px;border:1px solid transparent;border-radius:17px;background:transparent;color:var(--cp-text-2);font-size:15px;font-weight:600;white-space:normal;line-height:1.3;cursor:pointer;transition:color .3s var(--b-ease),background-color .3s var(--b-ease),border-color .3s var(--b-ease)}
.guest-btn:hover:not(:disabled){color:var(--cp-text);background:color-mix(in srgb,var(--cp-glow-a) 34%,transparent);border-color:color-mix(in srgb,var(--cp-border) 70%,transparent)}
.guest-btn:disabled{opacity:.55;cursor:not-allowed}
@media(max-width:480px){
  .login-stage{padding:18px 14px}
  .login-card{padding:34px 24px 28px;border-radius:var(--cp-radius-lg,26px)}
  .brand-mark{width:60px;height:60px;border-radius:19px}
  .field input{height:54px}
  .submit-btn{height:55px}
}
@media(prefers-reduced-motion:reduce){
  .login-card,.login-form,.error-box,.orb{animation:none}
  .mode-switch::before,.submit-btn,.login-card{transition:none}
  .spinner{animation-duration:1.6s}
}
</style>
