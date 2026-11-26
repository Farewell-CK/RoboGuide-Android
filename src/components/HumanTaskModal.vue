<template>
  <dialog
    ref="dialogRef"
    closedby="any"
    aria-labelledby="human-task-title"
    class="rg-dialog m-auto w-[calc(100%-1.5rem)] max-w-md max-h-[88dvh] rounded-2xl bg-slate-900 border border-amber-500/45 shadow-2xl overflow-hidden text-slate-100 animate-slide-up select-none"
    @close="onNativeClose"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
  >
    <div v-if="activeTask" class="flex flex-col max-h-[88dvh] overflow-hidden">
      <!-- Header -->
      <div class="px-4 py-3 border-b border-slate-800 bg-slate-950/90 flex items-center justify-between gap-2 flex-shrink-0">
        <div class="flex items-center gap-2 min-w-0">
          <span
            class="px-2 py-0.5 rounded-lg text-[10.5px] font-bold border whitespace-nowrap flex-shrink-0"
            :class="badgeClass"
          >
            {{ badgeText }}
          </span>
          <h2 id="human-task-title" class="text-sm font-bold text-white truncate">
            {{ activeTask.title }}
          </h2>
        </div>
        <button
          type="button"
          aria-label="暂时收起协同任务弹窗"
          title="暂时收起（任务保留在顶部铃铛通知中）"
          @click="requestMinimize"
          class="min-w-[44px] min-h-[44px] -mr-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center text-sm font-bold flex-shrink-0 active:scale-95 transition"
        >
          ✕
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs">
        <div class="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-2">
          <p class="text-[13px] text-white font-semibold leading-relaxed select-text">
            {{ activeTask.prompt }}
          </p>

          <div
            v-if="activeTask.relatedNodeId || activeTask.relatedRegion"
            class="flex flex-wrap items-center gap-1.5 text-[11px] font-mono pt-1"
          >
            <span
              v-if="activeTask.relatedNodeId"
              class="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-sky-200"
            >
              🐕 {{ activeTask.relatedNodeId }}
            </span>
            <span
              v-if="activeTask.relatedRegion"
              class="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-200"
            >
              📍 {{ activeTask.relatedRegion }}
            </span>
            <span class="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300">
              {{ activeTask.operation }}
            </span>
          </div>

          <div
            v-if="activeTask.predicate"
            class="mt-1 p-2 rounded-xl bg-slate-900 border border-slate-800 text-[10.5px] font-mono text-indigo-200 break-all select-text"
          >
            核验目标：{{ activeTask.predicate }}
          </div>
        </div>

        <!-- Viewfinder Preview for capture tasks -->
        <div
          v-if="activeTask.kind === 'capture'"
          class="relative w-full aspect-video bg-black rounded-2xl overflow-hidden border border-slate-800 flex items-center justify-center"
        >
          <img
            v-if="swarmState.modeType === 'REAL' && liveStreamActive && liveStreamUrl"
            :src="liveStreamUrl"
            alt="手机高精实时取景"
            class="w-full h-full object-cover"
            @error="handleStreamError"
          />
          <div v-else class="text-center p-4 space-y-1.5">
            <div class="text-3xl" aria-hidden="true">📷</div>
            <div class="text-xs font-bold text-slate-100">
              {{
                swarmState.modeType === 'DEMO'
                  ? '[DEMO] 手机高精取景框已就绪'
                  : '正在唤醒手机 Camera2 实时取景…'
              }}
            </div>
            <p class="text-[11px] text-slate-400">
              对准目标后点击下方「确认拍摄并回传」即可采集并上传存证
            </p>
          </div>
        </div>

        <!-- Optional Note Input -->
        <div>
          <label for="human-task-note" class="block text-[11px] text-slate-400 mb-1">
            补充现场说明（可选）
          </label>
          <input
            id="human-task-note"
            v-model="noteInput"
            type="text"
            placeholder="例如：已帮忙推开门 / 目标门牌已拍清"
            class="w-full min-h-[44px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
          />
        </div>

        <!-- Inline Error Feedback -->
        <div
          v-if="errorMsg"
          role="alert"
          class="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/45 text-[11px] text-rose-200 break-words"
        >
          ⚠️ {{ errorMsg }}
        </div>
      </div>

      <!-- Footer Actions -->
      <div class="p-3.5 border-t border-slate-800 bg-slate-950/90 flex flex-wrap gap-2 flex-shrink-0 pb-safe-bottom">
        <template v-if="activeTask.kind === 'capture'">
          <button
            type="button"
            :disabled="isSubmitting"
            @click="submitDecision('confirm', true)"
            class="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold active:scale-95 transition"
          >
            {{ isSubmitting ? '采图回传中…' : '📷 确认拍摄并回传' }}
          </button>
          <button
            type="button"
            :disabled="isSubmitting"
            @click="submitDecision('reject', false)"
            class="min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-200 text-xs font-bold active:scale-95 transition"
          >
            ✖ 无法拍摄
          </button>
        </template>

        <template v-else>
          <button
            type="button"
            :disabled="isSubmitting"
            @click="submitDecision('confirm', false)"
            class="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold active:scale-95 transition"
          >
            {{ isSubmitting ? '提交中…' : '✅ 确认完成' }}
          </button>
          <button
            type="button"
            :disabled="isSubmitting"
            @click="submitDecision('confirm', true)"
            class="min-h-[44px] px-3 py-2 rounded-xl bg-sky-600/85 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold active:scale-95 transition"
          >
            📷 拍照并确认
          </button>
          <button
            type="button"
            :disabled="isSubmitting"
            @click="submitDecision('reject', false)"
            class="min-h-[44px] px-3 py-2 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-200 text-xs font-bold active:scale-95 transition"
          >
            ✖ 无法处理
          </button>
        </template>
      </div>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import {
  dismissHumanTaskModal,
  respondToHumanTask,
  swarmState
} from '../services/telemetryService';
import { PhoneNode } from '../services/phoneNodePlugin';

const dialogRef = ref<HTMLDialogElement | null>(null);
const noteInput = ref('');
const errorMsg = ref('');
const isSubmitting = ref(false);
const liveStreamActive = ref(false);
const liveStreamUrl = ref('');

let pressedOutside = false;
let isUnmounting = false;

const activeTask = computed(() =>
  swarmState.activeHumanTaskId
    ? swarmState.pendingHumanTasks.find(t => t.executionId === swarmState.activeHumanTaskId) || null
    : null
);

const badgeText = computed(() => {
  switch (activeTask.value?.kind) {
    case 'capture':
      return '📷 协同采图';
    case 'verify_arrival':
      return '✅ 到场核验';
    default:
      return '🤝 人工协助';
  }
});

const badgeClass = computed(() => {
  switch (activeTask.value?.kind) {
    case 'capture':
      return 'bg-sky-500/20 text-sky-200 border-sky-400/40';
    case 'verify_arrival':
      return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40';
    default:
      return 'bg-amber-500/20 text-amber-200 border-amber-400/40';
  }
});

async function startViewfinderIfNeeded() {
  if (swarmState.modeType !== 'REAL' || activeTask.value?.kind !== 'capture') {
    await stopViewfinder();
    return;
  }
  try {
    const perm = await PhoneNode.requestCameraPermission();
    if (!perm.granted) {
      errorMsg.value = '尚未授予相机权限，请允许后点击拍摄。';
      return;
    }
    const res = await PhoneNode.startCameraStream();
    if (res?.isStreaming && res.streamUrl) {
      liveStreamUrl.value = `${res.streamUrl}?t=${Date.now()}`;
      liveStreamActive.value = true;
    }
  } catch {
    liveStreamActive.value = false;
  }
}

async function stopViewfinder() {
  if (liveStreamActive.value || liveStreamUrl.value) {
    liveStreamActive.value = false;
    liveStreamUrl.value = '';
    try {
      await PhoneNode.stopCameraStream();
    } catch { /* ignore */ }
  }
}

function handleStreamError() {
  liveStreamActive.value = false;
}

function isOutsideRect(e: PointerEvent, el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

function onPointerDown(e: PointerEvent) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const el = dialogRef.value;
  pressedOutside = el ? isOutsideRect(e, el) : false;
}

function onPointerUp(e: PointerEvent) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const el = dialogRef.value;
  if (pressedOutside && el && isOutsideRect(e, el)) {
    requestMinimize();
  }
  pressedOutside = false;
}

function onNativeClose() {
  const el = dialogRef.value;
  if (el) el.returnValue = '';
  stopViewfinder();
  if (!isUnmounting) {
    dismissHumanTaskModal();
  }
}

function requestMinimize() {
  const el = dialogRef.value;
  if (el && el.open && typeof el.close === 'function') {
    el.close();
  } else {
    stopViewfinder();
    dismissHumanTaskModal();
  }
}

async function submitDecision(decision: 'confirm' | 'reject', attachCapture: boolean) {
  const task = activeTask.value;
  if (!task || isSubmitting.value) return;

  isSubmitting.value = true;
  errorMsg.value = '';
  try {
    if (swarmState.modeType === 'REAL' && (attachCapture || task.kind === 'capture')) {
      const perm = await PhoneNode.requestCameraPermission();
      if (!perm.granted) {
        errorMsg.value = '未授予手机相机权限，无法完成拍照回传';
        return;
      }
    }
    const res = await respondToHumanTask(task.executionId, decision, noteInput.value, attachCapture);
    if (!res.ok) {
      errorMsg.value = res.error || '回传失败，请检查相机或中枢连接';
      return;
    }
    noteInput.value = '';
    await stopViewfinder();
  } finally {
    isSubmitting.value = false;
  }
}

watch(
  activeTask,
  async task => {
    await nextTick();
    const el = dialogRef.value;
    if (!el) return;
    if (task) {
      noteInput.value = '';
      errorMsg.value = '';
      if (typeof el.showModal === 'function') {
        if (!el.open) el.showModal();
      } else {
        el.setAttribute('open', '');
      }
      await startViewfinderIfNeeded();
    } else {
      await stopViewfinder();
      if (el.open && typeof el.close === 'function') {
        el.close();
      } else {
        el.removeAttribute('open');
      }
    }
  },
  { immediate: true, flush: 'post' }
);

onBeforeUnmount(() => {
  isUnmounting = true;
  stopViewfinder();
  const el = dialogRef.value;
  if (el && el.open && typeof el.close === 'function') {
    el.close();
  }
});
</script>
