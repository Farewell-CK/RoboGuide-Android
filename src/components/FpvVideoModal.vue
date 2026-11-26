<template>
  <div class="fixed inset-0 z-50 bg-black/95 backdrop-blur-xl flex flex-col justify-between p-3 pt-safe-top pb-safe-bottom animate-fade-in select-none">
    <!-- Top Bar -->
    <div class="flex items-center justify-between bg-slate-900/90 border border-slate-700/80 px-3 py-2 rounded-xl">
      <div class="flex items-center space-x-2">
        <span class="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping"></span>
        <span class="text-xs font-bold text-white tracking-wide">
          {{ targetDevice ? targetDevice.name : '实时机载第一人称视锥 (FPV)' }}
        </span>
        <span class="text-[10px] font-mono px-1.5 py-0.5 rounded border whitespace-nowrap flex-shrink-0"
          :class="swarmState.modeType === 'DEMO'
            ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
            : isLocalPhoneTarget
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
              : 'bg-sky-500/20 text-sky-300 border-sky-500/30'"
        >
          {{
            swarmState.modeType === 'DEMO'
              ? 'DEMO SYNTHETIC'
              : isLocalPhoneTarget
                ? 'PHONE CAMERA2'
                : 'NODE ARTIFACT'
          }}
        </span>
      </div>
      <button 
        type="button"
        aria-label="关闭观测视口"
        @click="$emit('close')"
        class="min-w-[44px] min-h-[44px] rounded-xl bg-slate-800 active:bg-slate-700 text-slate-300 flex items-center justify-center text-xs font-bold"
      >
        ✕
      </button>
    </div>

    <!-- Center Video Viewport -->
    <div class="relative flex-1 my-3 bg-black rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center">
      <!-- DEMO Mode: Simulated Camera Canvas -->
      <template v-if="swarmState.modeType === 'DEMO'">
        <canvas ref="fpvCanvas" class="w-full h-full block object-cover"></canvas>
      </template>

      <!-- REAL Mode + Local Phone Node: Live Camera2 MJPEG Stream or Latest Local Capture -->
      <template v-else-if="isLocalPhoneTarget">
        <img 
          v-if="liveStreamActive && liveStreamUrl" 
          :src="liveStreamUrl" 
          alt="Phone Camera2 Live Stream" 
          class="w-full h-full object-cover bg-black"
          @error="handleStreamError"
        />
        <img 
          v-else-if="realSnapshotUri" 
          :src="realSnapshotUri" 
          alt="Phone Camera Snapshot" 
          class="w-full h-full object-contain bg-black"
        />
        <div v-else class="text-center p-6 space-y-2 max-w-xs">
          <div class="text-3xl animate-pulse">📱</div>
          <div class="text-xs font-bold text-slate-200">
            正在启动手机本机 Camera2 实时预览...
          </div>
          <p class="text-[11px] text-slate-400 leading-relaxed">
            当前正在查看本机节点（非机器狗），将调用后置主摄提供实时取景与抓拍存证。
          </p>
        </div>
      </template>

      <!-- REAL Mode + Remote Robot Dog: Only Remote Artifact Captures (NEVER Phone Camera) -->
      <template v-else>
        <img
          v-if="remoteCaptureUri"
          :src="remoteCaptureUri"
          alt="Robot Remote Capture Artifact"
          class="w-full h-full object-contain bg-black"
        />
        <div v-else class="text-center p-6 space-y-2.5 max-w-sm">
          <div class="text-3xl">{{ isLoadingRemote ? '⏳' : '🛰️' }}</div>
          <div class="text-xs font-bold text-slate-100">
            {{
              isLoadingRemote
                ? `正在从集群 :8090 拉取 ${targetDevice?.id || '节点'} 最近抓拍图像...`
                : `${targetDevice?.name || '该机器狗'} 暂无可显示的远端实时视频流`
            }}
          </div>
          <p class="text-[11px] text-slate-400 leading-relaxed">
            {{
              remoteError ||
              'RoboGuide 集群当前仅通过 :8090 Artifact 回传节点抓拍图片（非机载实时视频流）；如需拍摄现场照片，请在对话指挥中下发拍照观测任务。'
            }}
          </p>
        </div>
      </template>

      <!-- HUD Overlay -->
      <div class="absolute inset-0 pointer-events-none p-3 flex flex-col justify-between">
        <div class="flex items-center justify-between text-[11px] font-mono text-cyan-400 bg-slate-950/70 backdrop-blur px-2.5 py-1 rounded-lg border border-cyan-500/30">
          <div class="flex items-center space-x-3">
            <span :class="(swarmState.modeType === 'REAL' && isLocalPhoneTarget && liveStreamActive) ? 'text-emerald-400 font-bold' : ''">
              {{
                swarmState.modeType === 'DEMO'
                  ? 'SIM: FPV'
                  : isLocalPhoneTarget
                    ? (liveStreamActive ? '● PHONE LIVE' : 'PHONE CAM')
                    : (remoteCaptureUri ? 'REMOTE SNAPSHOT' : 'NO STREAM')
              }}
            </span>
            <span v-if="swarmState.modeType === 'DEMO' || isLocalPhoneTarget">RES: 1280x720</span>
            <span v-else>{{ targetDevice?.id || 'node' }}</span>
          </div>
          <div class="flex items-center space-x-2">
            <span>BAT: {{ targetDevice?.batteryPercent !== undefined ? `${targetDevice.batteryPercent}%` : '未上报' }}</span>
          </div>
        </div>

        <div v-if="realSnapshotMeta" class="self-center bg-slate-950/80 border border-slate-700/80 px-3 py-1 rounded-full text-[10px] font-mono text-slate-300 max-w-full truncate">
          {{ realSnapshotMeta }}
        </div>
      </div>
    </div>

    <!-- Bottom Controls -->
    <div class="bg-slate-900/90 border border-slate-700/80 p-3 rounded-xl flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div class="text-xs text-slate-400 truncate">
        <span class="font-bold text-white">数据源:</span>
        <span class="font-mono text-blue-400 ml-1">
          {{
            swarmState.modeType === 'DEMO'
              ? 'Isaac Sim Synthetic'
              : isLocalPhoneTarget
                ? '手机本机 Camera2'
                : '集群 :8090 Artifact 抓拍制品'
          }}
        </span>
      </div>

      <div class="flex items-center justify-end space-x-2 flex-shrink-0">
        <template v-if="swarmState.modeType === 'DEMO'">
          <button 
            type="button"
            @click="toggleNightVision"
            :class="[
              'min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition',
              nightVision ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' : 'bg-slate-800 text-slate-300 border-slate-700'
            ]"
          >
            <span aria-hidden="true">👁️</span> 夜视增强
          </button>
          <button 
            type="button"
            @click="$emit('open-detail', targetDevice?.id)"
            class="min-h-[44px] px-3 py-2 bg-blue-600 active:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-blue-500/20"
          >
            <span aria-hidden="true">📋</span> 节点状态与任务
          </button>
        </template>
        <template v-else-if="isLocalPhoneTarget">
          <button 
            type="button"
            @click="triggerRealCapture"
            :disabled="isCapturingReal"
            class="min-h-[44px] px-3 py-2 bg-emerald-600 active:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition shadow-lg flex items-center space-x-1.5"
          >
            <span aria-hidden="true">📸</span>
            <span>{{ isCapturingReal ? '抓拍中...' : '瞬时高清抓拍存证' }}</span>
          </button>
        </template>
        <template v-else>
          <button
            type="button"
            @click="loadRemoteNodeCapture"
            :disabled="isLoadingRemote"
            class="min-h-[44px] px-3 py-2 bg-slate-800 active:bg-slate-700 border border-slate-700 disabled:opacity-50 text-cyan-300 rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
          >
            <span aria-hidden="true">🔄</span>
            <span>{{ isLoadingRemote ? '拉取中...' : '刷新远端抓拍' }}</span>
          </button>
          <button 
            type="button"
            @click="$emit('open-detail', targetDevice?.id)"
            class="min-h-[44px] px-3 py-2 bg-blue-600 active:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-blue-500/20"
          >
            <span aria-hidden="true">📋</span> 节点状态与任务
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue';
import {
  swarmState,
  fetchLatestNodeCapture,
  refreshJournalRecords
} from '../services/telemetryService';
import { PhoneNode } from '../services/phoneNodePlugin';

const props = defineProps<{
  deviceId: string | null;
}>();

defineEmits(['close', 'open-detail']);

const fpvCanvas = ref<HTMLCanvasElement | null>(null);
const nightVision = ref(false);
const realSnapshotUri = ref<string | null>(null);
const realSnapshotDigest = ref<string>('');
const realSnapshotMeta = ref<string>('');
const remoteCaptureUri = ref<string | null>(null);
const remoteError = ref<string>('');
const isLoadingRemote = ref(false);
const isCapturingReal = ref(false);
const liveStreamActive = ref(false);
const liveStreamUrl = ref<string>('');
let animId: number | null = null;
let t = 0;

const targetDevice = computed(() => {
  return swarmState.devices.find(d => d.id === props.deviceId) || swarmState.devices[0];
});

const isLocalPhoneTarget = computed(() => {
  const dev = targetDevice.value;
  if (!dev) return false;
  return dev.kind === 'human_terminal' || (Boolean(swarmState.phoneNodeId) && dev.id === swarmState.phoneNodeId);
});

async function loadRemoteNodeCapture() {
  const dev = targetDevice.value;
  if (!dev || isLocalPhoneTarget.value) return;
  isLoadingRemote.value = true;
  remoteError.value = '';
  try {
    const res = await fetchLatestNodeCapture(dev.id);
    if (res.ok && res.dataUri) {
      remoteCaptureUri.value = res.dataUri;
      realSnapshotDigest.value = res.digest || '';
      const tag = res.memoryId ? `记忆 ${res.memoryId}` : (res.source || 'artifact');
      const kb = res.sizeBytes ? ` (${Math.round(res.sizeBytes / 1024)} KB)` : '';
      realSnapshotMeta.value = `${dev.id} · ${tag}${kb}`;
    } else {
      remoteCaptureUri.value = null;
      remoteError.value = res.error || '';
      realSnapshotMeta.value = `${dev.id} 暂无远端抓拍图`;
    }
  } finally {
    isLoadingRemote.value = false;
  }
}

function handleStreamError() {
  console.warn('Live stream connection retry');
  // If MJPEG socket drops, wait briefly and retry
  if (liveStreamActive.value && liveStreamUrl.value) {
    const base = liveStreamUrl.value.split('?')[0];
    setTimeout(() => {
      liveStreamUrl.value = `${base}?t=${Date.now()}`;
    }, 500);
  }
}

async function startLiveCameraStream() {
  if (!isLocalPhoneTarget.value) return;
  try {
    const res = await PhoneNode.startCameraStream();
    if (res.isStreaming && res.streamUrl) {
      liveStreamUrl.value = `${res.streamUrl}?t=${Date.now()}`;
      liveStreamActive.value = true;
      realSnapshotMeta.value = '实时 Camera2 预览流已连接 (3A 连续测光与对焦)';
    } else {
      await loadLatestArtifactPreview();
    }
  } catch (e) {
    console.warn('Failed to start camera stream:', e);
    await loadLatestArtifactPreview();
  }
}

async function stopLiveCameraStream() {
  liveStreamActive.value = false;
  liveStreamUrl.value = '';
  try {
    await PhoneNode.stopCameraStream();
  } catch (e) {
    console.warn('Failed to stop camera stream:', e);
  }
}

async function loadLatestArtifactPreview() {
  await refreshJournalRecords();
  const latestWithFile = swarmState.journalRecords.find(r => r.artifact_path);
  if (latestWithFile && latestWithFile.artifact_path) {
    try {
      const res = await PhoneNode.readArtifactPreview({ path: latestWithFile.artifact_path });
      if (res.dataBase64) {
        realSnapshotUri.value = `data:${res.mimeType || 'image/jpeg'};base64,${res.dataBase64}`;
        realSnapshotDigest.value = latestWithFile.artifact_digest || '';
        realSnapshotMeta.value = `最新产物: ${latestWithFile.execution_id} (${res.sizeBytes || 0} bytes)`;
      }
    } catch {
      // Artifact file not found locally
    }
  }
}

async function triggerRealCapture() {
  isCapturingReal.value = true;
  try {
    const res = await PhoneNode.manualCapture({ condition: 'fpv-live-optical-check' });
    if (res.success && res.filePath) {
      const preview = await PhoneNode.readArtifactPreview({ path: res.filePath });
      if (preview.dataBase64) {
        realSnapshotUri.value = `data:${preview.mimeType || 'image/jpeg'};base64,${preview.dataBase64}`;
        realSnapshotDigest.value = res.digest || '';
        realSnapshotMeta.value = `实拍帧 @ ${new Date().toLocaleTimeString()} (${res.sizeBytes || 0} bytes)`;
      }
      await refreshJournalRecords();
    } else if (!res.success) {
      alert('真机抓拍失败: ' + res.error);
    }
  } catch (e: any) {
    alert('真机抓拍异常: ' + e?.message);
  } finally {
    isCapturingReal.value = false;
  }
}

function toggleNightVision() {
  nightVision.value = !nightVision.value;
}

function renderFpv() {
  const canvas = fpvCanvas.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  t += 0.04;

  // Background synthetic warehouse camera view
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  if (nightVision.value) {
    grad.addColorStop(0, '#021a08');
    grad.addColorStop(0.5, '#042e10');
    grad.addColorStop(1, '#021808');
  } else {
    grad.addColorStop(0, '#0c1524');
    grad.addColorStop(0.5, '#1e293b');
    grad.addColorStop(1, '#0f172a');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Perspective floor grid lines (moving with robot velocity)
  ctx.save();
  ctx.strokeStyle = nightVision.value ? 'rgba(34, 197, 94, 0.25)' : 'rgba(56, 189, 248, 0.2)';
  ctx.lineWidth = 1.5;

  const horizon = canvas.height * 0.45;
  const speed = targetDevice.value?.linearVelocity || 0.1;
  const offset = (t * speed * 80) % 40;

  // Horizontal floor lines
  for (let y = horizon; y < canvas.height; y += 25) {
    const curY = y + offset;
    if (curY > horizon && curY < canvas.height) {
      ctx.beginPath();
      ctx.moveTo(0, curY);
      ctx.lineTo(canvas.width, curY);
      ctx.stroke();
    }
  }

  // Vanishing lines to horizon
  const centerX = canvas.width / 2;
  for (let x = -canvas.width; x <= canvas.width * 2; x += 60) {
    ctx.beginPath();
    ctx.moveTo(centerX, horizon);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }

  // Draw simulated obstacle / pallet in view
  const boxX = centerX + Math.sin(t * 0.5) * 80;
  const boxY = horizon + 40;
  const boxW = 70;
  const boxH = 50;

  ctx.fillStyle = nightVision.value ? 'rgba(34, 197, 94, 0.3)' : 'rgba(234, 179, 8, 0.25)';
  ctx.fillRect(boxX - boxW / 2, boxY, boxW, boxH);
  ctx.strokeStyle = nightVision.value ? '#22c55e' : '#eab308';
  ctx.strokeRect(boxX - boxW / 2, boxY, boxW, boxH);

  // Detection Bounding Box Tag
  ctx.fillStyle = nightVision.value ? '#22c55e' : '#eab308';
  ctx.font = 'bold 9px monospace';
  ctx.fillText('DETECT: PALLET_RACK (0.94)', boxX - boxW / 2, boxY - 4);

  ctx.restore();

  animId = requestAnimationFrame(renderFpv);
}

onMounted(() => {
  if (swarmState.modeType === 'DEMO') {
    if (fpvCanvas.value) {
      fpvCanvas.value.width = fpvCanvas.value.clientWidth || 400;
      fpvCanvas.value.height = fpvCanvas.value.clientHeight || 260;
    }
    renderFpv();
  } else if (isLocalPhoneTarget.value) {
    startLiveCameraStream();
  } else {
    loadRemoteNodeCapture();
  }
});

onUnmounted(() => {
  if (animId) cancelAnimationFrame(animId);
  if (swarmState.modeType !== 'DEMO' && isLocalPhoneTarget.value) {
    stopLiveCameraStream();
  }
});
</script>
