<script setup>
/* 数字变化滚动（借鉴 NumberFlow 的逐位滚动思路，Vue 原生实现，无新依赖）：
   值变化时以 easeOutExpo 在 ~600ms 内从旧值滚到新值，等宽数字防抖动；
   prefers-reduced-motion 或流畅档时直接落值/缩短时长。 */
import { ref, watch, onBeforeUnmount } from "vue";

const props = defineProps({
  value: { type: Number, default: 0 },
  suffix: { type: String, default: "" },
});

const display = ref(Math.round(props.value) || 0);
let raf = 0;

function animate(from, to) {
  cancelAnimationFrame(raf);
  if (from === to) { display.value = to; return; }
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (reduced) { display.value = to; return; }
  const lite = document.documentElement.dataset.cpPerf === "lite";
  const dur = lite ? 320 : 620;
  const t0 = performance.now();
  const tick = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    const eased = p === 1 ? 1 : 1 - Math.pow(2, -10 * p); // easeOutExpo
    display.value = Math.round(from + (to - from) * eased);
    if (p < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

watch(() => props.value, (v) => animate(display.value, Math.round(v) || 0));
onBeforeUnmount(() => cancelAnimationFrame(raf));
</script>

<template>
  <span class="cp-num">{{ display.toLocaleString() }}{{ suffix }}</span>
</template>

<style scoped>
.cp-num { font-variant-numeric: tabular-nums; }
</style>
