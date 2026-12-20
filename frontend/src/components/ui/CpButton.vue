<script setup>
defineProps({
  variant: { type: String, default: "primary" }, // primary | ghost
  disabled: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
});
</script>
<template>
  <button class="cp-btn" :class="variant" :disabled="disabled || loading">
    <span v-if="loading" class="cp-spinner" aria-hidden="true"></span>
    <slot />
  </button>
</template>
<style scoped>
.cp-btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:48px;padding:0 22px;border:0;border-radius:16px;font-size:15px;font-weight:650;cursor:pointer;transition:transform var(--cp-dur-fast) var(--cp-ease),box-shadow var(--cp-dur-fast) var(--cp-ease),opacity var(--cp-dur-fast)}
.cp-btn.primary{background:var(--cp-brand-grad);color:#fff;box-shadow:0 12px 30px rgba(99,102,241,.38)}
.cp-btn.primary:hover:not(:disabled){transform:translateY(-1.5px);box-shadow:0 17px 38px rgba(99,102,241,.48)}
.cp-btn.ghost{background:transparent;color:var(--cp-text);opacity:.72}
.cp-btn.ghost:hover:not(:disabled){opacity:1;background:rgba(129,140,248,.1)}
.cp-btn:active:not(:disabled){transform:scale(.985)}
.cp-btn:disabled{opacity:.62;cursor:not-allowed}
.cp-spinner{width:17px;height:17px;border-radius:50%;border:2.5px solid rgba(255,255,255,.35);border-top-color:#fff;animation:cp-spin .7s linear infinite}
@keyframes cp-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.cp-btn{transition:none}.cp-spinner{animation-duration:1.6s}}
</style>
