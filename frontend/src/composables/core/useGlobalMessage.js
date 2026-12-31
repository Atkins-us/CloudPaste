/**
 * 全局消息管理系统
 * 基于 Notivue 实现，保留向后兼容的 API
 */

import { ref, computed } from "vue";
import { useTimeoutFn } from "@vueuse/core";
import { push } from "notivue";

// 全局消息状态 - 使用单例模式
let globalMessageState = null;

export function useGlobalMessage() {
  // 确保全局只有一个消息管理实例
  if (!globalMessageState) {
    globalMessageState = createMessageState();
  }

  return globalMessageState;
}

/**
 * 创建消息状态管理 
 */
function createMessageState() {
  // ===== 核心状态 =====
  const message = ref(null);

  // ===== 计算属性 =====
  const hasMessage = computed(() => !!message.value);
  const messageType = computed(() => message.value?.type || null);
  const messageContent = computed(() => message.value?.content || null);

  // ===== 核心方法 =====
  const autoClearDelayMs = ref(0);
  const { start: startAutoClear, stop: stopAutoClear } = useTimeoutFn(
    () => {
      message.value = null;
    },
    autoClearDelayMs,
    { immediate: false }
  );

  /**
   * 根据消息类型和自定义 duration 计算最终展示时长
   * - 不传 duration 时使用推荐默认值
   * - 传入 duration 时优先使用调用方指定值
   */
  const resolveDurationByType = (type, duration) => {
    if (typeof duration === "number") {
      return duration;
    }

    switch (type) {
      case "success":
      case "info":
        return 4000; // 成功 / 信息 提示较短
      case "warning":
        return 5500; // 警告略长
      case "error":
        return 6000; // 错误提示再长一些，便于阅读
      default:
        return 5000;
    }
  };

  // 带键通道句柄：同 key 同时最多一条，新消息先关闭上一条再推（不排队、不堆叠）
  const keyedHandles = new Map();

  const closeKeyed = (key) => {
    const handle = keyedHandles.get(key);
    if (handle) {
      keyedHandles.delete(key);
      try {
        handle.destroy ? handle.destroy() : handle.clear?.();
      } catch {
        // 已被用户手动关闭/自动消失时忽略
      }
    }
  };

  /**
   * 显示消息
   * @param {string} type - 消息类型 ('success', 'error', 'warning', 'info')
   * @param {string} content - 消息内容
   * @param {number} [duration] - 显示时长（毫秒），不传则按类型使用推荐默认值；0 表示常驻直到被替换/关闭
   * @param {Object} [options]
   * @param {string} [options.key] - 带键通道（如 "create-share"）：同 key 新消息替换上一条，
   *   绕开 Notivue limit/enqueue 排队——上一条先 destroy 释放名额，新条立即显示最新结果
   */
  const showMessage = (type, content, duration, options = {}) => {
    const key = options?.key || null;
    if (key) closeKeyed(key);
    const finalDuration = resolveDurationByType(type, duration);

    // 清除之前的定时器，确保新消息优先展示
    stopAutoClear();

    // 兼容性：保留旧的“单条消息”状态（有些页面可能还在读 hasMessage/messageContent）
    message.value = {
      type,
      content,
      timestamp: Date.now(),
    };

    // Notivue 渲染（全局提示）；pauseOnHover 已在 main.js 全局开启，关闭按钮为 Notivue 默认
    const notivueOptions = {
      message: content,
      duration: finalDuration > 0 ? finalDuration : Infinity,
    };
    if (key) {
      // 带键通道不排队：跳过 limit:4/enqueue:true 的队列，立即显示最新结果
      notivueOptions.skipQueue = true;
      const forget = () => {
        // 仅当句柄仍是本条时才移除，避免误删已替换的新条
        if (keyedHandles.get(key) === handle) keyedHandles.delete(key);
      };
      notivueOptions.onAutoClear = forget;
      notivueOptions.onManualClear = forget;
    }

    let handle;
    switch (type) {
      case "success":
        handle = push.success(notivueOptions);
        break;
      case "error":
        handle = push.error(notivueOptions);
        break;
      case "warning":
        handle = push.warning(notivueOptions);
        break;
      case "info":
      default:
        handle = push.info(notivueOptions);
        break;
    }
    if (key && handle) keyedHandles.set(key, handle);

    // 自动清除"兼容状态"（Notivue 自己会自动关闭提示，这里只清理 message.value）
    if (finalDuration > 0) {
      autoClearDelayMs.value = finalDuration;
      startAutoClear();
    }
  };

  /**
   * 清除当前消息
   */
  const clearMessage = () => {
    stopAutoClear();
    message.value = null;
    keyedHandles.clear();
    push.clearAll();
  };

  /** 关闭指定带键通道的当前提示（如有） */
  const clearKeyedMessage = (key) => closeKeyed(key);

  // ===== 便捷方法 =====

  /**
   * 显示成功消息
   */
  const showSuccess = (content, duration, options) => {
    showMessage("success", content, duration, options);
  };

  /**
   * 显示错误消息
   */
  const showError = (content, duration, options) => {
    showMessage("error", content, duration, options);
  };

  /**
   * 显示警告消息
   */
  const showWarning = (content, duration, options) => {
    showMessage("warning", content, duration, options);
  };

  /**
   * 显示信息消息
   */
  const showInfo = (content, duration, options) => {
    showMessage("info", content, duration, options);
  };

  return {
    // 状态 - 匹配现有组件期望的结构
    message,

    // 计算属性
    hasMessage,
    messageType,
    messageContent,

    // 核心方法
    showMessage,
    clearMessage,
    clearKeyedMessage,

    // 便捷方法
    showSuccess,
    showError,
    showWarning,
    showInfo,

    // 兼容性别名
    clearCurrentMessage: clearMessage,
  };
}
