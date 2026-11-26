<template>
  <dialog
    ref="dialogRef"
    closedby="any"
    aria-labelledby="device-detail-title"
    class="device-detail-dialog select-none"
    @close="handleNativeClose"
    @pointerdown="handlePointerDown"
    @pointerup="handlePointerUp"
  >
    <div
      v-if="device"
      class="bg-slate-900 border border-slate-700/90 rounded-t-2xl sm:rounded-2xl w-full max-h-[88dvh] overflow-y-auto flex flex-col shadow-2xl pb-safe-bottom"
    >
      <!-- Modal Header -->
      <div class="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 sticky top-0 bg-slate-900/95 backdrop-blur-md z-10">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="text-2xl flex-shrink-0" aria-hidden="true">{{ getDeviceIcon(device.kind) }}</span>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <h2 id="device-detail-title" class="font-bold text-sm text-slate-100 leading-snug">
                {{ device.name }}
              </h2>
              <span
                v-if="device.roleTag"
                class="text-[10px] bg-blue-500/20 text-blue-300 px-1.5 py-0.5 rounded border border-blue-500/30 font-mono"
              >
                {{ device.roleTag }}
              </span>
              <span
                :class="[
                  'text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full border',
                  statusBadgeClass(device.status)
                ]"
              >
                {{ formatDeviceStatusZh(device.status) }}
              </span>
            </div>
            <p class="text-[11px] font-mono text-slate-400 truncate mt-0.5">
              {{ device.id }}{{ (device.tailscaleIp || (device.ip && device.ip !== 'N/A')) ? ` · ${device.tailscaleIp || device.ip}` : '' }}
            </p>
          </div>
        </div>

        <button
          type="button"
          aria-label="关闭设备详情弹窗"
          @click="requestClose"
          class="min-w-[44px] min-h-[44px] -mr-1 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 flex items-center justify-center text-sm font-bold flex-shrink-0 transition"
        >
          ✕
        </button>
      </div>

      <!-- Modal Body -->
      <div class="p-4 space-y-4 text-xs">
        <!-- Live Video View Banner & FPV Launch -->
        <button
          v-if="deviceSupportsCameraView(device)"
          type="button"
          @click="openFpv(device.id)"
          class="relative w-full aspect-video bg-slate-950 rounded-xl overflow-hidden border border-slate-800 hover:border-sky-500/50 flex items-center justify-center cursor-pointer group shadow text-left transition"
        >
          <div class="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-[10px] font-mono text-emerald-400 flex items-center gap-1.5 border border-emerald-500/30">
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true"></span>
            <span>{{
              swarmState.modeType === 'DEMO'
                ? 'FPV CAM (DEMO Synthetic)'
                : isLocalPhone
                  ? '本机 Camera2 实时视口'
                  : '节点远端抓拍制品 (:8090 Artifact)'
            }}</span>
          </div>

          <div class="text-center group-hover:scale-105 transition px-4">
            <div class="text-3xl mb-1" aria-hidden="true">📹</div>
            <div class="font-bold text-xs text-blue-400">
              {{
                swarmState.modeType === 'DEMO'
                  ? '点击进入仿真 FPV 视锥与 HUD'
                  : isLocalPhone
                    ? '点击打开手机 Camera2 实时取景'
                    : '点击查看机器狗远端抓拍图像'
              }}
            </div>
            <div class="text-[10px] text-slate-500 font-mono mt-0.5">
              {{
                swarmState.modeType === 'DEMO'
                  ? 'Synthetic Demo Canvas'
                  : isLocalPhone
                    ? '支持本机 Camera2 抓拍与对账预览'
                    : '仅拉取中枢已发布的抓拍图像（非机载实时视频流）'
              }}
            </div>
          </div>
        </button>

        <!-- Primary Quick Actions (Map Focus & Chat Dispatch) -->
        <div
          v-if="isMobileRobotDevice(device) || hasFinitePose(device)"
          class="flex items-center gap-2"
        >
          <button
            v-if="isMobileRobotDevice(device) || hasFinitePose(device)"
            type="button"
            @click="focusOnMap(device.id)"
            title="开启后，地图画面会始终把该节点居中放在屏幕中心，不控制狗的朝向或云台"
            class="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 border border-slate-700 text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <span aria-hidden="true">🎯</span>
            <span>{{ swarmState.followDeviceId === device.id ? '正在画面居中跟随' : '地图画面跟随' }}</span>
          </button>
          <button
            v-if="isMobileRobotDevice(device)"
            type="button"
            @click="dispatchViaChat(device)"
            class="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 border border-blue-400/40 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-blue-950/50 transition"
          >
            <span aria-hidden="true">💬</span>
            <span>让它执行任务</span>
          </button>
        </div>

        <!-- Telemetry Details Grid (Real Posture, Map, Pose, Freshness, Battery, Link) -->
        <div class="grid grid-cols-2 gap-2">
          <div class="bg-slate-950/70 p-2.5 rounded-xl border border-slate-800/80">
            <span class="text-[10px] text-slate-500">电池与电压</span>
            <div v-if="device.batteryPercent !== undefined" class="font-mono font-bold text-sm mt-0.5" :class="batteryClass(device.batteryPercent)">
              {{ device.batteryPercent }}%
              <span v-if="device.batteryVoltage !== undefined" class="text-xs text-slate-400">
                ({{ device.batteryVoltage.toFixed(2) }}V)
              </span>
              <span v-if="device.batteryCharging" class="text-[10px] text-amber-300 ml-1">⚡充电</span>
            </div>
            <div v-else class="font-mono text-xs text-slate-500 mt-1">
              暂未上报
            </div>
          </div>

          <div class="bg-slate-950/70 p-2.5 rounded-xl border border-slate-800/80">
            <span class="text-[10px] text-slate-500">上报状态 / 姿态 (只读观测)</span>
            <div class="font-mono font-bold text-xs text-sky-300 mt-0.5 truncate">
              {{
                !device.posture && !isMobileRobotDevice(device)
                  ? (device.kind === 'human_terminal' ? '手持协同终端' : '固定算力服务')
                  : formatPosture(device.posture)
              }}
            </div>
            <div class="text-[10px] font-mono text-slate-400 truncate mt-0.5">
              模式: {{ device.currentMode || formatDeviceStatusZh(device.status) }}
            </div>
          </div>

          <div class="bg-slate-950/70 p-2.5 rounded-xl border border-slate-800/80">
            <span class="text-[10px] text-slate-500">共享地图绑定 (Map)</span>
            <div class="font-mono font-bold text-xs text-indigo-300 mt-0.5 truncate">
              {{ device.mapId || '未绑定 mapId' }}
            </div>
            <div class="text-[10px] font-mono text-slate-400 truncate mt-0.5">
              mapMode: {{ device.mapMode || (device.hasActiveMap ? 'active' : '未上报') }}
            </div>
          </div>

          <div class="bg-slate-950/70 p-2.5 rounded-xl border border-slate-800/80">
            <span class="text-[10px] text-slate-500">数据新鲜度 (Freshness)</span>
            <div class="font-mono font-bold text-xs text-emerald-300 mt-0.5">
              {{ formatFreshness(device) }}
            </div>
            <div class="text-[10px] font-mono text-slate-400 truncate mt-0.5">
              {{ device.receivedAtMs ? formatTime(device.receivedAtMs) : '无最近采样时间' }}
            </div>
          </div>
        </div>

        <!-- Pose & Wireless Link Card -->
        <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 space-y-1.5 font-mono text-[11px]">
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-400">空间坐标 (Pose):</span>
            <span v-if="hasFinitePose(device)" class="text-slate-100 font-bold text-right">
              ({{ device.pose!.x.toFixed(2) }}, {{ device.pose!.y.toFixed(2) }}) m · {{ formatYawDeg(device.pose!.theta) }} ({{ device.pose!.theta.toFixed(2) }} rad)
            </span>
            <span v-else class="text-slate-500">
              {{ isMobileRobotDevice(device) ? '未上报 (无定位坐标)' : '无需空间定位（固定算力/协同节点）' }}
            </span>
          </div>

          <div v-if="device.linearVelocity !== undefined || device.angularVelocity !== undefined" class="flex items-center justify-between gap-2">
            <span class="text-slate-400">瞬时速度:</span>
            <span class="text-slate-200">
              v={{ (device.linearVelocity ?? 0).toFixed(2) }} m/s · ω={{ (device.angularVelocity ?? 0).toFixed(2) }} rad/s
            </span>
          </div>

          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-400">温度与无线链路:</span>
            <span
              v-if="device.temperatureC !== undefined || device.connectivity || device.hardwareDetails?.temperature !== undefined"
              class="text-blue-300 text-right"
            >
              <template v-if="device.temperatureC !== undefined">{{ device.temperatureC.toFixed(1) }}°C</template>
              <template v-else-if="device.hardwareDetails?.temperature !== undefined">{{ device.hardwareDetails.temperature }}°C</template>
              <template v-if="device.connectivity">
                · {{ device.connectivity.transport.toUpperCase() }}
                <span v-if="device.connectivity.rssiDbm !== undefined">{{ device.connectivity.rssiDbm }}dBm</span>
                <span v-if="device.connectivity.linkSpeedMbps !== undefined">({{ device.connectivity.linkSpeedMbps }}Mbps)</span>
              </template>
            </span>
            <span v-else class="text-slate-500">未上报</span>
          </div>

          <p
            class="text-[10.5px] text-sky-200/85 pt-2 border-t border-slate-800/80 font-sans leading-relaxed"
          >
            🧭 分布式具身协同：手机端只读观测节点上报状态，底层步态与平衡由各节点自主完成。
          </p>
        </div>

        <!-- Capability Contract list -->
        <div>
          <h3 class="text-slate-400 font-bold mb-1.5 text-xs">📜 注册能力契约 (Capabilities)</h3>
          <div v-if="device.capabilities.length > 0" class="space-y-1.5">
            <div
              v-for="cap in device.capabilities"
              :key="cap.contract"
              class="flex items-center justify-between gap-2 bg-slate-950/80 px-3 py-2 rounded-xl font-mono text-[10.5px] border border-slate-800/70"
            >
              <div class="min-w-0">
                <div class="text-blue-300 font-semibold truncate">{{ cap.contract }}</div>
                <div class="text-slate-400 truncate">{{ cap.detail }}</div>
              </div>
              <span
                :class="[
                  'text-[9.5px] px-1.5 py-0.5 rounded border flex-shrink-0',
                  cap.available
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-800 text-slate-500 border-slate-700'
                ]"
              >
                {{ cap.available ? '就绪' : '不可用' }}
              </span>
            </div>
          </div>
          <div v-else class="text-[11px] font-mono text-slate-500 bg-slate-950/60 p-2.5 rounded-xl border border-slate-800/60">
            暂未上报能力契约
          </div>
        </div>
      </div>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  computeLiveObservationAgeMs,
  deviceSupportsCameraView,
  draftMissionWithPrefill,
  focusMapOnDevice,
  formatDeviceStatusZh,
  formatPostureZh,
  getDeviceKindEmoji,
  isMobileRobotDevice,
  openFpvStream,
  swarmState
} from '../services/telemetryService';
import { formatYawDeg } from '../services/mapUtils';
import type { DeviceTelemetry } from '../types/swarm';

const props = defineProps<{ deviceId: string | null }>();
const emit = defineEmits<{ (e: 'close'): void }>();

const dialogRef = ref<HTMLDialogElement | null>(null);
const nowTickMs = ref(Date.now());
let clockTimer: number | null = null;
let pressedOutside = false;

const device = computed(() => {
  return swarmState.devices.find(d => d.id === props.deviceId) || null;
});

const isLocalPhone = computed(() => {
  const dev = device.value;
  if (!dev) return false;
  return dev.kind === 'human_terminal' || (Boolean(swarmState.phoneNodeId) && dev.id === swarmState.phoneNodeId);
});

function isPointerOutsideDialog(e: PointerEvent, dialog: HTMLDialogElement): boolean {
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

function handlePointerDown(e: PointerEvent) {
  const dialog = dialogRef.value;
  if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
  pressedOutside = isPointerOutsideDialog(e, dialog);
}

function handlePointerUp(e: PointerEvent) {
  const dialog = dialogRef.value;
  if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
  if (pressedOutside && isPointerOutsideDialog(e, dialog)) {
    dialog.close();
  }
  pressedOutside = false;
}

function handleNativeClose() {
  const dialog = dialogRef.value;
  if (dialog) {
    dialog.returnValue = '';
  }
  if (props.deviceId !== null) {
    emit('close');
  }
}

function requestClose() {
  const dialog = dialogRef.value;
  if (dialog && dialog.open) {
    dialog.close();
  } else {
    emit('close');
  }
}

watch(
  () => Boolean(device.value),
  shouldOpen => {
    const dialog = dialogRef.value;
    if (!dialog) return;
    if (shouldOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  },
  { immediate: true, flush: 'post' }
);

function openFpv(id: string) {
  requestClose();
  openFpvStream(id);
}

function focusOnMap(id: string) {
  requestClose();
  focusMapOnDevice(id);
}

function dispatchViaChat(dev: DeviceTelemetry) {
  requestClose();
  const shortLabel = dev.id.includes('dog1')
    ? '狗1'
    : dev.id.includes('dog2')
      ? '狗2'
      : dev.id;
  draftMissionWithPrefill(`让${shortLabel}前往 `, {
    mode: 'plan',
    switchToChat: true,
    targetDeviceId: dev.id
  });
}

function hasFinitePose(d: DeviceTelemetry): boolean {
  return Boolean(
    d.pose &&
      typeof d.pose.x === 'number' &&
      Number.isFinite(d.pose.x) &&
      typeof d.pose.y === 'number' &&
      Number.isFinite(d.pose.y)
  );
}

function formatPosture(posture?: string): string {
  return formatPostureZh(posture).label;
}

function formatFreshness(d: DeviceTelemetry): string {
  const ageMs = computeLiveObservationAgeMs(d, nowTickMs.value, swarmState.modeType === 'DEMO');
  if (ageMs === undefined || !Number.isFinite(ageMs)) return '暂无最新心跳';
  if (ageMs < 1000) return `${Math.max(0.1, ageMs / 1000).toFixed(1)}s 前`;
  const sec = Math.round(ageMs / 1000);
  if (sec < 60) return `${sec}s 前`;
  return `${Math.floor(sec / 60)}m${sec % 60}s 前`;
}

function formatTime(tsMs: number): string {
  try {
    return new Date(tsMs).toLocaleTimeString('zh-CN', { hour12: false });
  } catch {
    return '';
  }
}

function statusBadgeClass(status: string): string {
  if (status === 'ONLINE') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
  if (status === 'BUSY') return 'bg-sky-500/15 text-sky-300 border-sky-500/40';
  if (status === 'ESTOP') return 'bg-red-500/20 text-red-300 border-red-500/50';
  return 'bg-slate-800 text-slate-400 border-slate-700';
}

function batteryClass(pct: number): string {
  if (pct <= 20) return 'text-rose-400';
  if (pct <= 38) return 'text-amber-300';
  return 'text-emerald-400';
}

const getDeviceIcon = getDeviceKindEmoji;

onMounted(() => {
  clockTimer = window.setInterval(() => {
    nowTickMs.value = Date.now();
  }, 1000);
});

onUnmounted(() => {
  if (clockTimer !== null) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
});
</script>

<style scoped>
.device-detail-dialog {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  max-width: min(100vw, 28rem);
  width: 100%;
  max-height: 88dvh;
  margin: auto auto 0 auto;
  overscroll-behavior: contain;
}

@media (min-width: 640px) {
  .device-detail-dialog {
    margin: auto;
  }
}

.device-detail-dialog[open] {
  display: flex;
  flex-direction: column;
}

.device-detail-dialog::backdrop {
  background: rgba(0, 0, 0, 0.78);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  overflow: hidden;
  overscroll-behavior: contain;
}
</style>
