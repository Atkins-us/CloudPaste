<template>
  <div v-if="open" class="fs-media-lightbox-menu p-lightbox-menu" :class="darkMode ? 'is-dark' : 'is-light'" :style="menuStyle">
    <div class="action-menu action-menu--lightbox" role="menu" :aria-label="t('mount.fileItem.moreActions', bi('更多操作', 'More actions'))">
      <button class="action-menu__item action-download" type="button" role="menuitem" @click="$emit('download')">
        <span class="action-menu__icon" aria-hidden="true">
          <IconDownload size="md" />
        </span>
        <span class="action-menu__text">{{ t("mount.fileItem.download") }}</span>
        <span class="action-menu__shortcut">Ctrl-D</span>
      </button>

      <button class="action-menu__item action-link" type="button" role="menuitem" @click="$emit('get-link')">
        <span class="action-menu__icon" aria-hidden="true">
          <IconLink size="md" />
        </span>
        <span class="action-menu__text">{{ t("mount.fileItem.getLink") }}</span>
        <span class="action-menu__shortcut">Ctrl-L</span>
      </button>

      <div class="action-menu__divider" role="separator"></div>

      <button class="action-menu__item action-close" type="button" role="menuitem" @click="$emit('close')">
        <span class="action-menu__icon" aria-hidden="true">
          <IconClose size="md" />
        </span>
        <span class="action-menu__text">{{ t("common.close") }}</span>
        <span class="action-menu__shortcut">Esc</span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { useEventListener, useWindowSize } from "@vueuse/core";
import { IconClose, IconDownload, IconLink } from "@/components/icons";
import { useI18n } from "vue-i18n";

const { t, locale } = useI18n();
const bi = (zh, en) => (locale.value?.startsWith("en") ? en : zh);

const props = defineProps({
  open: { type: Boolean, default: false },
  darkMode: { type: Boolean, default: false },
  anchorEl: { type: Object, default: null }, // HTMLElement | null
});

defineEmits(["download", "get-link", "close"]);

const viewportTick = ref(0);
const { width: windowWidth, height: windowHeight } = useWindowSize();

const clamp = (n, min, max) => {
  return Math.max(min, Math.min(max, n));
};

const menuStyle = computed(() => {
  // 触发响应式更新（resize/scroll）
  void viewportTick.value;

  // 默认位置（无锚点时保持旧行为）
  const fallback = { position: "fixed", top: "56px", right: "12px" };

  const el = props.anchorEl;
  if (!props.open || !el || typeof el.getBoundingClientRect !== "function") return fallback;

  const rect = el.getBoundingClientRect();
  const right = clamp(Math.round(windowWidth.value - rect.right - 6), 12, Math.max(12, windowWidth.value - 12));
  const top = clamp(Math.round(rect.bottom + 8), 12, Math.max(12, windowHeight.value - 12));

  return {
    position: "fixed",
    top: `${top}px`,
    right: `${right}px`,
  };
});

const bump = () => {
  viewportTick.value += 1;
};

watch(
  () => props.open,
  (v) => {
    if (v) bump();
  }
);

useEventListener(window, "resize", bump, { passive: true });
useEventListener(window, "scroll", bump, { passive: true, capture: true });
</script>

<style scoped>
/* 阶段2 token 覆盖段（scoped 内追加；脚本/模板逻辑未改，无属性选择器）
   玻璃/过渡色/缓动/圆角统一引用 --cp-*；深色条件类显式深玻璃，
   因 Teleport 弹窗脱离 .dark 祖先、var(--cp-*) 会回落浅色。 */
.fs-media-lightbox-menu{background:linear-gradient(160deg,rgba(255,255,255,.07),rgba(99,102,241,.05));border:1px solid rgba(165,180,252,.18);border-radius:var(--cp-radius-lg);box-shadow:0 24px 70px rgba(0,0,0,.55);backdrop-filter:blur(20px) saturate(1.5);transition:all var(--cp-dur-fast) var(--cp-ease)}
.p-lightbox-menu{background:linear-gradient(160deg,rgba(255,255,255,.07),rgba(99,102,241,.05));border:1px solid rgba(165,180,252,.18);border-radius:var(--cp-radius-lg);box-shadow:0 24px 70px rgba(0,0,0,.55);backdrop-filter:blur(20px) saturate(1.5);transition:all var(--cp-dur-fast) var(--cp-ease)}
.action-menu{border-radius:var(--cp-radius-sm);transition:all var(--cp-dur-fast) var(--cp-ease)}
.action-menu--lightbox{border-radius:var(--cp-radius-sm);transition:all var(--cp-dur-fast) var(--cp-ease)}
.action-menu__item{border-radius:var(--cp-radius-sm);transition:all var(--cp-dur-fast) var(--cp-ease)}
.action-download{border-radius:var(--cp-radius-sm);transition:all var(--cp-dur-fast) var(--cp-ease)}
.action-menu__icon{border-radius:var(--cp-radius-sm);transition:all var(--cp-dur-fast) var(--cp-ease)}
.action-menu__text{border-radius:var(--cp-radius-sm);transition:all var(--cp-dur-fast) var(--cp-ease)}
.action-menu__shortcut{background:var(--cp-track);border:1px solid var(--cp-border-soft);border-radius:99px;transition:all var(--cp-dur-fast) var(--cp-ease)}
.action-link{border-radius:var(--cp-radius-sm);transition:all var(--cp-dur-fast) var(--cp-ease)}
.action-menu__divider{background:linear-gradient(90deg,transparent,var(--cp-border),transparent);border-color:transparent}
.action-close{border-radius:var(--cp-radius-sm);transition:all var(--cp-dur-fast) var(--cp-ease)}
</style>
