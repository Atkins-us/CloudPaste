<script setup>
import { computed } from "vue";
const props = defineProps({
  modelValue: { type: [String, Number], required: true },
  options: { type: Array, required: true }, // [{value,label}]
});
defineEmits(["update:modelValue"]);
const index = computed(() => Math.max(0, props.options.findIndex((o) => o.value === props.modelValue)));
</script>
<template>
  <div class="cp-seg" role="tablist" :style="{ '--cp-seg-n': options.length, '--cp-seg-i': index }">
    <span class="cp-seg-thumb" aria-hidden="true"></span>
    <button v-for="o in options" :key="o.value" type="button" role="tab"
      :aria-selected="o.value === modelValue" :class="{ active: o.value === modelValue }"
      @click="$emit('update:modelValue', o.value)">{{ o.label }}</button>
  </div>
</template>
<style scoped>
.cp-seg{position:relative;display:grid;grid-template-columns:repeat(var(--cp-seg-n),1fr);gap:0;padding:4px;border-radius:15px;background:var(--cp-track)}
.cp-seg-thumb{position:absolute;top:4px;bottom:4px;left:4px;width:calc((100% - 8px)/var(--cp-seg-n));border-radius:12px;background:var(--cp-surface-solid);box-shadow:0 2px 8px rgba(15,23,42,.10);transform:translateX(calc(var(--cp-seg-i)*100%));transition:transform var(--cp-dur) var(--cp-ease)}
.cp-seg button{position:relative;z-index:1;min-height:42px;padding:6px 8px;border:0;border-radius:12px;background:transparent;color:var(--cp-text);font-size:13px;font-weight:560;line-height:1.25;white-space:normal;overflow-wrap:anywhere;opacity:.62;cursor:pointer;transition:opacity var(--cp-dur-fast) var(--cp-ease)}
.cp-seg button.active{opacity:1}
@media(prefers-reduced-motion:reduce){.cp-seg-thumb{transition:none}}
</style>
