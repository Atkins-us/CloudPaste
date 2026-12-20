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
            <input id="apiKey" v-model="apiKeyForm.apiKey" name="apiKey" type="text" required autocomplete="off" spellcheck="false" />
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
/* 登录页（阶段 1 重写）：只引用 --cp-* token，脚本逻辑未动；
   全宽出血 + 晕染 mask 淡出，无矩形硬边 */
.login-shell{position:relative;min-height:100dvh;width:100vw;margin-left:calc(50% - 50vw);overflow:hidden;background:transparent;color:var(--cp-text);font-family:Inter,system-ui,sans-serif}
.login-aurora{position:absolute;inset:0;pointer-events:none;-webkit-mask-image:linear-gradient(180deg,transparent,#000 14%,#000 86%,transparent);mask-image:linear-gradient(180deg,transparent,#000 14%,#000 86%,transparent)}
.orb{position:absolute;border-radius:50%;filter:blur(70px);opacity:.55}
.orb-a{width:560px;height:560px;left:-140px;top:-220px;background:var(--cp-brand-1)}
.orb-b{width:480px;height:480px;right:-120px;top:-160px;background:var(--cp-brand-3);opacity:.35}
.orb-c{width:420px;height:420px;left:42%;bottom:-280px;background:var(--cp-accent);opacity:.28}
.grid-fade{position:absolute;inset:0;background-image:linear-gradient(rgba(129,140,248,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(129,140,248,.07) 1px,transparent 1px);background-size:44px 44px;-webkit-mask-image:radial-gradient(70% 60% at 50% 40%,#000,transparent);mask-image:radial-gradient(70% 60% at 50% 40%,#000,transparent)}
.login-stage{position:relative;z-index:1;min-height:100dvh;display:grid;place-items:center;padding:28px 18px}
.login-card{width:min(420px,100%);padding:38px 36px 30px;border-radius:var(--cp-radius-xl);background:var(--cp-surface);border:1px solid var(--cp-border);backdrop-filter:blur(22px) saturate(1.5);box-shadow:var(--cp-elev-2);animation:cp-card-in .55s var(--cp-ease) both;transition:transform var(--cp-dur) var(--cp-ease),box-shadow var(--cp-dur) var(--cp-ease)}
.login-card:hover{transform:translateY(-3px)}
@keyframes cp-card-in{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}
.brand{text-align:center;margin-bottom:26px}
.brand-mark{width:54px;height:54px;margin:0 auto 14px;border-radius:17px;background:var(--cp-brand-grad);display:grid;place-items:center;box-shadow:0 14px 34px rgba(99,102,241,.45)}
.brand-mark span{width:24px;height:24px;border-radius:8px;background:rgba(255,255,255,.92);box-shadow:inset 0 0 0 6px rgba(99,102,241,.28)}
.brand-name{margin:0;font-size:13px;font-weight:650;letter-spacing:.16em;text-transform:uppercase;opacity:.55}
.brand h1{margin:8px 0 0;font-size:27px;font-weight:700;letter-spacing:-.025em}
/* 分段控件：滑动指示器，文字换行不截断 */
.mode-switch{position:relative;display:grid;grid-template-columns:1fr 1fr;padding:4px;border-radius:15px;background:var(--cp-track);margin-bottom:24px}
.mode-switch::before{content:"";position:absolute;top:4px;bottom:4px;left:4px;width:calc(50% - 4px);border-radius:12px;background:var(--cp-surface-solid);box-shadow:0 2px 8px rgba(15,23,42,.10);transition:transform var(--cp-dur) var(--cp-ease)}
.mode-switch:has(button.active:last-child)::before{transform:translateX(100%)}
.mode-switch button{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;gap:6px;min-height:42px;padding:6px 8px;white-space:normal;line-height:1.25;overflow-wrap:anywhere;border:0;border-radius:12px;background:transparent;color:inherit;font-size:13px;font-weight:560;opacity:.62;cursor:pointer;transition:opacity var(--cp-dur-fast) var(--cp-ease)}
.mode-switch button.active{opacity:1}
.login-form{display:grid;gap:17px;animation:cp-form-fade .35s ease both}
@keyframes cp-form-fade{from{opacity:0}to{opacity:1}}
.field{display:grid;gap:8px;font-size:13.5px;font-weight:600;letter-spacing:.01em}
.field input{height:50px;padding:0 16px;border-radius:15px;border:1px solid var(--cp-input-border);background:var(--cp-input-bg);color:inherit;font-size:15.5px;outline:none;transition:border-color var(--cp-dur-fast) var(--cp-ease),box-shadow var(--cp-dur-fast) var(--cp-ease)}
.field input:focus{border-color:#818cf8;box-shadow:var(--cp-ring)}
.remember{display:flex;align-items:center;gap:9px;font-size:14px;opacity:.78;cursor:pointer;user-select:none}
.remember input{width:17px;height:17px;accent-color:var(--cp-brand-1)}
.error-box{margin:0;padding:13px 15px;border-radius:14px;font-size:14px;background:rgba(239,68,68,.1);color:#b91c1c;border:1px solid rgba(239,68,68,.22)}
.dark .error-box{color:#fca5a5}
.submit-btn{display:flex;align-items:center;justify-content:center;gap:9px;height:52px;border:0;border-radius:16px;background:var(--cp-brand-grad);color:#fff;font-size:15.5px;font-weight:650;cursor:pointer;box-shadow:0 12px 30px rgba(99,102,241,.38);transition:transform var(--cp-dur-fast) var(--cp-ease),box-shadow var(--cp-dur-fast) var(--cp-ease),opacity var(--cp-dur-fast)}
.submit-btn:hover:not(:disabled){transform:translateY(-1.5px);box-shadow:0 17px 38px rgba(99,102,241,.48)}
.submit-btn:active:not(:disabled){transform:scale(.985)}
.submit-btn:disabled{opacity:.62;cursor:not-allowed}
.spinner{width:17px;height:17px;border-radius:50%;border:2.5px solid rgba(255,255,255,.35);border-top-color:#fff;animation:cp-spin .7s linear infinite}
@keyframes cp-spin{to{transform:rotate(360deg)}}
.guest-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:46px;margin-top:16px;border:0;border-radius:15px;background:transparent;color:inherit;font-size:14.5px;font-weight:560;opacity:.66;cursor:pointer;transition:opacity var(--cp-dur-fast) var(--cp-ease),background var(--cp-dur-fast) var(--cp-ease)}
.guest-btn:hover:not(:disabled){opacity:1;background:rgba(129,140,248,.1)}
@media(max-width:480px){.login-card{padding:32px 24px 26px;border-radius:24px}}
@media(prefers-reduced-motion:reduce){.login-card,.login-form{animation:none}.mode-switch::before,.submit-btn{transition:none}.spinner{animation-duration:1.6s}}
</style>
