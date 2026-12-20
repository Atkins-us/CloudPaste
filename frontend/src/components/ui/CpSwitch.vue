<script setup>
defineProps({ modelValue: { type: Boolean, default: false }, disabled: { type: Boolean, default: false } });
defineEmits(["update:modelValue"]);
</script>
<template>
  <button type="button" role="switch" class="cp-switch" :class="{ on: modelValue }"
    :aria-checked="modelValue" :disabled="disabled"
    @click="$emit('update:modelValue', !modelValue)">
    <span class="cp-thumb"></span>
  </button>
</template>
<style scoped>
.cp-switch{width:46px;height:26px;min-height:26px;flex:none;border:0;border-radius:99px;position:relative;cursor:pointer;background:var(--cp-track);transition:background var(--cp-dur) var(--cp-ease)}
.cp-switch.on{background:var(--cp-brand-grad)}
.cp-thumb{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.25);transition:transform var(--cp-dur) var(--cp-ease)}
.cp-switch.on .cp-thumb{transform:translateX(20px)}
.cp-switch:disabled{opacity:.5;cursor:not-allowed}
@media(prefers-reduced-motion:reduce){.cp-switch,.cp-thumb{transition:none}}
</style>
