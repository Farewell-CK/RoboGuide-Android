<template>
  <div
    class="fixed inset-0 z-50 bg-black/95 backdrop-blur-xl flex flex-col justify-between p-3 pt-safe-top pb-safe-bottom animate-fade-in select-none"
  >
    <!-- Hidden File Input for Web / DEMO gallery fallback -->
    <input
      ref="fileInputRef"
      type="file"
      accept="image/*"
      class="hidden"
      @change="onWebFilePicked"
    />

    <!-- Top Header -->
    <div class="flex items-center justify-between bg-slate-900/90 border border-slate-700/80 px-3 py-2 rounded-xl gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <span class="text-sm flex-shrink-0" aria-hidden="true">📷</span>
        <span class="text-xs font-bold text-white tracking-wide truncate">
          拍摄或选择目标参考图
        </span>
        <span
          :class="[
            'text-[10px] font-mono px-1.5 py-0.5 rounded border whitespace-nowrap flex-shrink-0',
            previewAttachment
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
              : swarmState.modeType === 'DEMO'
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                : liveStreamActive
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                  : 'bg-sky-500/20 text-sky-300 border-sky-500/35'
          ]"
        >
          {{
            previewAttachment
              ? '预览确认'
              : swarmState.modeType === 'DEMO'
                ? 'DEMO 模式'
                : liveStreamActive
                  ? '● 实时取景'
                  : '相机准备'
          }}
        </span>
      </div>
      <button
        type="button"
        aria-label="关闭参考图采集"
        @click="handleClose"
        class="min-w-[44px] min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 flex items-center justify-center text-xs font-bold flex-shrink-0"
      >
        ✕
      </button>
    </div>

    <!-- Center Viewport: Confirmation Preview OR Live Viewfinder -->
    <div class="relative flex-1 my-3 bg-black rounded-2xl overflow-hidden border border-slate-800 flex items-center justify-center">
      <!-- State A: Confirmation Preview -->
      <template v-if="previewAttachment">
        <img
          v-if="previewAttachment.dataUri"
          :src="previewAttachment.dataUri"
          alt="已采集参考图预览"
          class="w-full h-full object-contain bg-black"
        />
        <div v-else class="text-center p-6 space-y-2">
          <div class="text-3xl">🖼️</div>
          <div class="text-xs font-bold text-slate-200">{{ previewAttachment.label }}</div>
        </div>

        <div class="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 bg-slate-950/85 backdrop-blur border border-slate-700/80 px-3 py-2 rounded-xl text-[11px]">
          <div class="min-w-0">
            <div class="font-bold text-white truncate">{{ previewAttachment.label }}</div>
            <div class="text-[10px] font-mono text-slate-400">
              {{ Math.max(1, Math.round((previewAttachment.sizeBytes || 0) / 1024)) }} KB · {{ previewAttachment.digest.slice(0, 18) }}…
            </div>
          </div>
          <span
            :class="[
              'text-[10px] font-mono px-2 py-0.5 rounded-full border whitespace-nowrap flex-shrink-0',
              previewAttachment.uploadedToCluster
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
            ]"
          >
            {{ previewAttachment.uploadedToCluster ? '✅ 已上传集群 :8090' : '📱 仅本机保存' }}
          </span>
        </div>
      </template>

      <!-- State B: Live Native Camera2 Viewfinder (REAL + Native Android) -->
      <template v-else-if="isNativeRealCamera">
        <img
          v-if="liveStreamActive && liveStreamUrl"
          :src="liveStreamUrl"
          alt="相机实时取景画面"
          class="w-full h-full object-contain bg-black"
          @error="handleStreamError"
        />

        <!-- Subtle Framing Reticle Overlay -->
        <div
          v-if="liveStreamActive && liveStreamUrl"
          class="absolute inset-0 pointer-events-none flex flex-col items-center justify-between p-3"
        >
          <div class="bg-slate-950/75 backdrop-blur border border-cyan-500/30 px-3 py-1 rounded-full text-[11px] text-cyan-200 font-medium shadow">
            对准目标物体后点击下方「拍照」，也可点击左下「相册」选图
          </div>
          <div class="w-48 h-48 relative opacity-75">
            <span class="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-cyan-400 rounded-tl"></span>
            <span class="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-cyan-400 rounded-tr"></span>
            <span class="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-cyan-400 rounded-bl"></span>
            <span class="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-cyan-400 rounded-br"></span>
          </div>
          <div></div>
        </div>

        <div v-else-if="isStartingCamera" class="text-center p-6 space-y-2.5 max-w-xs">
          <div class="text-3xl animate-pulse">📷</div>
          <div class="text-xs font-bold text-slate-100">正在启动后置相机实时取景…</div>
          <p class="text-[11px] text-slate-400">正在开启 3A 自动对焦与曝光预览</p>
        </div>

        <div v-else class="text-center p-6 space-y-3 max-w-xs">
          <div class="text-3xl">⚠️</div>
          <div class="text-xs font-bold text-amber-300">
            {{ cameraError || '未能启动实时相机取景' }}
          </div>
          <p class="text-[11px] text-slate-400 leading-relaxed">
            可重试开启相机，或直接点击下方「🖼️ 相册」从手机相册选择参考图。
          </p>
          <button
            type="button"
            @click="startViewfinder"
            class="min-h-[44px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold active:scale-95 transition"
          >
            🔄 重试打开相机
          </button>
        </div>

        <!-- Overlay error banner when camera stream is active (e.g. shutter or gallery import failed) -->
        <div
          v-if="cameraError && liveStreamActive && liveStreamUrl"
          class="absolute inset-x-3 bottom-3 bg-rose-950/90 border border-rose-500/60 px-3 py-2 rounded-xl text-[11px] text-rose-200 flex items-center justify-between gap-2 shadow-lg"
        >
          <span class="truncate">⚠️ {{ cameraError }}</span>
          <button
            type="button"
            aria-label="关闭错误提示"
            @click="cameraError = ''"
            class="text-rose-200 hover:text-white font-bold px-1.5 flex-shrink-0"
          >
            ✕
          </button>
        </div>
      </template>

      <!-- State C: DEMO / Web Preview Fallback -->
      <template v-else>
        <div class="text-center p-6 space-y-3 max-w-xs">
          <div class="w-20 h-20 mx-auto rounded-2xl bg-slate-900 border border-dashed border-cyan-500/50 flex items-center justify-center text-3xl">
            📸
          </div>
          <div class="text-xs font-bold text-slate-100">
            {{ swarmState.modeType === 'DEMO' ? 'DEMO 演示 / 网页取景模拟' : '浏览器预览模式' }}
          </div>
          <p class="text-[11px] text-slate-400 leading-relaxed">
            可点击下方「📸 拍照」生成演示参考图，或点击「🖼️ 相册」从本地文件选取真实图片作为参考图。
          </p>
          <div v-if="cameraError" class="text-[11px] text-amber-300 font-mono">
            {{ cameraError }}
          </div>
        </div>
      </template>
    </div>

    <!-- Bottom Action Bar -->
    <div class="bg-slate-900/95 border border-slate-700/80 p-3 rounded-2xl">
      <!-- Confirm / Retake Controls -->
      <div v-if="previewAttachment" class="flex items-center gap-2.5">
        <button
          type="button"
          @click="handleRetake"
          class="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-bold active:scale-95 transition"
        >
          🔄 重拍 / 重选
        </button>
        <button
          type="button"
          @click="handleConfirmAttachment"
          class="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-lg active:scale-95 transition"
        >
          ✅ 使用此图
        </button>
      </div>

      <!-- Viewfinder Controls: Gallery | Shutter | Cancel -->
      <div v-else class="flex items-center gap-2.5">
        <button
          type="button"
          :disabled="isCapturing || isPickingGallery"
          @click="handlePickFromGallery"
          class="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-bold active:scale-95 disabled:opacity-50 transition flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <span aria-hidden="true">🖼️</span>
          <span>{{ isPickingGallery ? '读取中…' : '相册' }}</span>
        </button>

        <button
          type="button"
          :disabled="isStartingCamera || isCapturing || isPickingGallery"
          @click="handleShutterCapture"
          class="flex-1 min-h-[52px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white text-sm font-bold shadow-lg shadow-blue-950/50 active:scale-95 disabled:opacity-50 transition flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <span aria-hidden="true">📸</span>
          <span>{{ isCapturing ? '采集中…' : '拍照' }}</span>
        </button>

        <button
          type="button"
          @click="handleClose"
          class="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-bold active:scale-95 transition whitespace-nowrap"
        >
          取消
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Capacitor } from '@capacitor/core';
import {
  swarmState,
  captureAndAttachReferencePhoto,
  pickReferencePhotoFromGallery,
  buildReferencePhotoFromLocalFile,
  type ReferencePhotoAttachment
} from '../services/telemetryService';
import { PhoneNode } from '../services/phoneNodePlugin';

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'confirmed', attachment: ReferencePhotoAttachment): void;
}>();

const fileInputRef = ref<HTMLInputElement | null>(null);
const liveStreamActive = ref(false);
const liveStreamUrl = ref('');
const isStartingCamera = ref(false);
const isCapturing = ref(false);
const isPickingGallery = ref(false);
const cameraError = ref('');
const previewAttachment = ref<ReferencePhotoAttachment | null>(null);
let isUnmounted = false;
let streamRetryTimer: number | null = null;

const isNativeRealCamera = computed(
  () => swarmState.modeType === 'REAL' && Capacitor.isNativePlatform()
);

function clearStreamRetryTimer() {
  if (streamRetryTimer !== null) {
    clearTimeout(streamRetryTimer);
    streamRetryTimer = null;
  }
}

async function stopViewfinder() {
  clearStreamRetryTimer();
  liveStreamActive.value = false;
  liveStreamUrl.value = '';
  if (Capacitor.isNativePlatform()) {
    try {
      await PhoneNode.stopCameraStream();
    } catch {
      /* ignore teardown errors */
    }
  }
}

async function startViewfinder() {
  if (!isNativeRealCamera.value || isUnmounted) return;
  isStartingCamera.value = true;
  cameraError.value = '';
  try {
    const perm = await PhoneNode.requestCameraPermission();
    if (isUnmounted) {
      await stopViewfinder();
      return;
    }
    if (!perm.granted) {
      cameraError.value = '未授予手机相机权限，无法开启取景';
      return;
    }
    const res = await PhoneNode.startCameraStream();
    if (isUnmounted) {
      await stopViewfinder();
      return;
    }
    if (res.isStreaming && res.streamUrl) {
      liveStreamUrl.value = `${res.streamUrl}?t=${Date.now()}`;
      liveStreamActive.value = true;
    } else {
      cameraError.value = '相机硬件正忙或未能开启预览流';
    }
  } catch (e: any) {
    if (!isUnmounted) {
      cameraError.value = e?.message || '开启相机实时取景失败';
    }
  } finally {
    if (!isUnmounted) {
      isStartingCamera.value = false;
    }
  }
}

function handleStreamError() {
  if (!isUnmounted && liveStreamActive.value && liveStreamUrl.value && !previewAttachment.value) {
    clearStreamRetryTimer();
    const base = liveStreamUrl.value.split('?')[0];
    streamRetryTimer = window.setTimeout(() => {
      streamRetryTimer = null;
      if (!isUnmounted && liveStreamActive.value && !previewAttachment.value) {
        liveStreamUrl.value = `${base}?t=${Date.now()}`;
      }
    }, 450);
  }
}

async function handleShutterCapture() {
  if (isStartingCamera.value || isCapturing.value || isPickingGallery.value || isUnmounted) return;
  isCapturing.value = true;
  cameraError.value = '';
  try {
    const res = await captureAndAttachReferencePhoto('目标参考图', { attachImmediately: false });
    if (isUnmounted) {
      await stopViewfinder();
      return;
    }
    if (!res.ok || !res.attachment) {
      cameraError.value = res.error || '拍照采集失败，请重试或从相册选图';
      return;
    }
    await stopViewfinder();
    if (!isUnmounted) {
      previewAttachment.value = res.attachment;
    }
  } finally {
    if (!isUnmounted) {
      isCapturing.value = false;
    }
  }
}

async function handlePickFromGallery() {
  if (isCapturing.value || isPickingGallery.value || isUnmounted) return;
  cameraError.value = '';
  if (!Capacitor.isNativePlatform()) {
    fileInputRef.value?.click();
    return;
  }
  isPickingGallery.value = true;
  try {
    await stopViewfinder();
    const res = await pickReferencePhotoFromGallery('相册参考图', { attachImmediately: false });
    if (isUnmounted) return;
    if (res.cancelled) {
      if (isNativeRealCamera.value && !isUnmounted) {
        await startViewfinder();
      }
      return;
    }
    if (!res.ok || !res.attachment) {
      cameraError.value = res.error || '从相册导入图片失败';
      if (isNativeRealCamera.value && !isUnmounted) {
        await startViewfinder();
      }
      return;
    }
    previewAttachment.value = res.attachment;
  } finally {
    if (!isUnmounted) {
      isPickingGallery.value = false;
    }
  }
}

async function onWebFilePicked(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input?.files?.[0];
  if (!file) return;
  isPickingGallery.value = true;
  try {
    const res = await buildReferencePhotoFromLocalFile(file, '相册参考图');
    if (res.ok && res.attachment) {
      previewAttachment.value = res.attachment;
    } else {
      cameraError.value = res.error || '读取所选图片失败';
    }
  } finally {
    isPickingGallery.value = false;
    if (input) input.value = '';
  }
}

async function handleRetake() {
  previewAttachment.value = null;
  cameraError.value = '';
  if (isNativeRealCamera.value) {
    await startViewfinder();
  }
}

async function handleConfirmAttachment() {
  if (!previewAttachment.value) return;
  const chosen = previewAttachment.value;
  await stopViewfinder();
  emit('confirmed', chosen);
}

async function handleClose() {
  isUnmounted = true;
  await stopViewfinder();
  emit('close');
}

onMounted(() => {
  if (isNativeRealCamera.value) {
    void startViewfinder();
  }
});

onUnmounted(() => {
  isUnmounted = true;
  void stopViewfinder();
});
</script>
