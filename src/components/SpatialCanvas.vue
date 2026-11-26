<template>
  <div ref="containerRef" class="relative w-full h-full bg-[#070b12] overflow-hidden select-none">
    <!-- High-DPI Interactive Map Canvas -->
    <canvas
      ref="canvasRef"
      class="w-full h-full block touch-none cursor-grab active:cursor-grabbing"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerCancel"
      @wheel.prevent="onWheel"
    ></canvas>

    <!-- Top Compact Overlay HUD -->
    <div class="absolute top-2.5 left-2.5 right-16 z-20 flex flex-col gap-1.5 pointer-events-none">
      <!-- Row 1: Map ID, Mode Badge & Quick Demo Switch -->
      <div class="flex flex-wrap items-center gap-1.5 pointer-events-auto">
        <div
          class="bg-slate-900/90 backdrop-blur-md border border-slate-700/80 px-2.5 py-1.5 rounded-xl text-[11px] flex items-center gap-1.5 shadow-lg min-w-0 max-w-full"
        >
          <span
            :class="[
              'w-2 h-2 rounded-full flex-shrink-0',
              swarmState.sharedMap.localizationVerified
                ? 'bg-emerald-400 animate-pulse'
                : 'bg-amber-400'
            ]"
            aria-hidden="true"
          ></span>
          <span class="text-slate-400 flex-shrink-0" aria-hidden="true">🗺️</span>
          <span class="font-mono font-bold text-slate-100 truncate">
            {{ swarmState.sharedMap.mapId || '未绑定地图' }}
          </span>
          <span class="text-slate-600 flex-shrink-0">|</span>
          <span
            v-if="swarmState.modeType === 'DEMO'"
            class="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40 font-mono text-[10px] font-bold flex-shrink-0"
          >
            DEMO 演示
          </span>
          <span
            v-else
            :class="[
              'px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold border flex-shrink-0',
              swarmState.controllerOnline
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                : 'bg-slate-800 text-slate-300 border-slate-600/80'
            ]"
          >
            {{ swarmState.controllerOnline ? 'REAL 实机' : 'REAL 离线' }}
          </span>
          <span
            v-if="swarmState.sceneRegions.length > 0"
            class="text-[10px] font-mono text-slate-400 hidden sm:inline flex-shrink-0"
          >
            · {{ swarmState.sceneRegions.length }} 区域
          </span>
          <span
            v-if="swarmState.modeType === 'REAL' && swarmState.clusterMapSync.status === 'loaded'"
            class="text-[10px] font-mono text-sky-300/90 flex-shrink-0"
          >
            · {{
              swarmState.clusterMapSync.matchReason === 'local_cache'
                ? '本地底图'
                : swarmState.clusterMapSync.matchReason === 'preview'
                  ? '集群预览'
                  : '集群底图'
            }}
          </span>
        </div>

        <!-- One-tap Offline Map Demo Switch when REAL offline & empty -->
        <button
          v-if="showOfflineDemoSwitch"
          type="button"
          @click="activateOfflineDemo"
          class="min-h-[36px] px-3 py-1.5 rounded-xl bg-blue-600/95 hover:bg-blue-500 active:scale-95 text-white border border-blue-400/50 text-[11px] font-bold shadow-lg shadow-blue-950/50 transition flex items-center gap-1 whitespace-nowrap"
        >
          <span aria-hidden="true">👁️</span>
          <span>切换离线地图演示</span>
        </button>

        <!-- Exit Demo Shortcut (compact inline pill) -->
        <button
          v-else-if="swarmState.modeType === 'DEMO'"
          type="button"
          @click="exitOfflineDemoMode('real_swarm')"
          class="min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-900/90 hover:bg-slate-800 active:scale-95 text-slate-200 border border-slate-700/80 text-[10.5px] font-bold shadow transition flex items-center gap-1 whitespace-nowrap"
          title="切回实机集群模式"
        >
          <span>切回实机</span>
        </button>
      </div>

      <!-- Row 1b: Dynamic Cluster Map Sync Status (loading / mismatch / preview exit) -->
      <div
        v-if="swarmState.modeType === 'REAL' && clusterBannerInfo"
        class="self-start pointer-events-auto bg-slate-900/90 backdrop-blur-md border border-amber-500/40 px-2.5 py-1 rounded-xl text-[10.5px] flex items-center gap-2 shadow-md max-w-full"
      >
        <span class="text-amber-300 truncate">{{ clusterBannerInfo.text }}</span>
        <button
          v-if="clusterBannerInfo.actionLabel"
          type="button"
          @click="clusterBannerInfo.onAction"
          class="px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-bold text-[10px] whitespace-nowrap active:scale-95"
        >
          {{ clusterBannerInfo.actionLabel }}
        </button>
      </div>

      <!-- Row 2: Device Legend Chips (only mobile robots or localized nodes) -->
      <div
        v-if="mapLegendDevices.length > 0"
        class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pointer-events-auto pb-0.5"
      >
        <button
          v-for="d in mapLegendDevices"
          :key="d.id"
          type="button"
          @click="jumpToDevice(d.id)"
          :class="[
            'min-h-[36px] px-2.5 py-1 rounded-xl border text-[11px] font-mono flex items-center gap-1.5 transition active:scale-95 flex-shrink-0 shadow-md backdrop-blur-md',
            swarmState.selectedDeviceId === d.id || swarmState.followDeviceId === d.id
              ? 'bg-sky-500/25 border-sky-400 text-white ring-1 ring-sky-400/40'
              : 'bg-slate-900/88 border-slate-700/80 text-slate-200 hover:border-slate-500'
          ]"
        >
          <span
            class="w-2 h-2 rounded-full flex-shrink-0"
            :style="{ backgroundColor: getDeviceAccent(d) }"
            aria-hidden="true"
          ></span>
          <span class="font-bold">{{ shortDeviceLabel(d) }}</span>
          <span v-if="d.batteryPercent !== undefined" class="text-emerald-300 text-[10px]">
            ⚡{{ d.batteryPercent }}%
          </span>
          <span v-if="d.posture" class="text-slate-300 text-[10px]">
            {{ getPostureBadge(d.posture).icon }}
          </span>
          <span v-if="!hasFinitePose(d)" class="text-amber-300/90 text-[9.5px]">
            (待定位)
          </span>
        </button>
      </div>

      <!-- Row 3 (Optional): Active Target Goal Compact Bar -->
      <div
        v-if="swarmState.activeGoal && !selectedDevice && !selectedRegion"
        class="self-start pointer-events-auto bg-blue-950/90 backdrop-blur-md border border-blue-500/50 px-2.5 py-1.5 rounded-xl text-[11px] flex items-center gap-2 shadow-lg max-w-full"
      >
        <span aria-hidden="true">🚩</span>
        <span class="font-bold text-white truncate max-w-[140px]">
          {{ swarmState.activeGoal.label || '目标点' }}
        </span>
        <span class="font-mono text-[10px] text-blue-200 flex-shrink-0">
          ({{ swarmState.activeGoal.x.toFixed(2) }}, {{ swarmState.activeGoal.y.toFixed(2) }})
        </span>
        <button
          type="button"
          @click="sendGoalToChat"
          class="min-h-[30px] px-2 py-0.5 rounded-lg bg-blue-600 text-white font-bold text-[10.5px] active:scale-95 flex-shrink-0"
        >
          💬 派任务
        </button>
        <button
          type="button"
          aria-label="清除目标点"
          @click="clearTargetGoal"
          class="min-w-[30px] min-h-[30px] rounded-lg bg-slate-800/90 text-slate-300 font-bold text-xs flex items-center justify-center active:scale-95 flex-shrink-0"
        >
          ✕
        </button>
      </div>
    </div>

    <!-- Right Floating Quick Map Controls (44px+ accessible touch targets) -->
    <div class="absolute right-2.5 top-2.5 z-20 flex flex-col gap-2">
      <button
        type="button"
        aria-label="放大地图"
        title="放大"
        @click="zoomBy(1.28)"
        class="w-11 h-11 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-700/90 text-slate-100 text-lg font-bold flex items-center justify-center active:bg-blue-600 active:scale-95 transition shadow-lg"
      >
        +
      </button>
      <button
        type="button"
        aria-label="缩小地图"
        title="缩小"
        @click="zoomBy(0.78)"
        class="w-11 h-11 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-700/90 text-slate-100 text-lg font-bold flex items-center justify-center active:bg-blue-600 active:scale-95 transition shadow-lg"
      >
        −
      </button>
      <button
        type="button"
        aria-label="全景适配地图"
        title="全景适配"
        @click="fitMapToViewport(true)"
        class="w-11 h-11 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-700/90 text-slate-100 text-[10px] font-bold flex flex-col items-center justify-center leading-tight active:bg-blue-600 active:scale-95 transition shadow-lg"
      >
        <span class="text-sm leading-none" aria-hidden="true">📐</span>
        <span class="mt-0.5 text-[9px] text-slate-300">全景</span>
      </button>
      <button
        type="button"
        aria-label="在地图上居中跟随机器人"
        title="开启后地图画布将自动居中跟随机器人位置（仅跟随画面，不控制云台或姿态）"
        @click="toggleFollowCam"
        :class="[
          'w-11 h-11 rounded-xl border text-[10px] font-bold flex flex-col items-center justify-center leading-tight active:scale-95 transition shadow-lg backdrop-blur-md',
          swarmState.followDeviceId
            ? 'bg-emerald-600 border-emerald-400 text-white shadow-emerald-950/60'
            : 'bg-slate-900/90 border-slate-700/90 text-slate-200 active:bg-blue-600'
        ]"
      >
        <span class="text-sm leading-none" aria-hidden="true">🎯</span>
        <span class="mt-0.5 text-[9px]">{{ swarmState.followDeviceId ? '居中中' : '跟随' }}</span>
      </button>
    </div>

    <!-- Empty / REAL Offline Helpful Onboarding Card (clears right-edge floating controls) -->
    <div
      v-if="showEmptyRealCard && !selectedDevice && !selectedRegion"
      class="absolute left-3 right-16 top-1/2 -translate-y-1/2 z-20 max-w-xs mx-auto pointer-events-auto"
    >
      <div class="bg-slate-900/90 backdrop-blur-xl border border-slate-700/90 rounded-2xl p-4 shadow-2xl text-center space-y-3">
        <div class="text-2xl" aria-hidden="true">🗺️</div>
        <div class="space-y-1">
          <h3 class="text-sm font-bold text-white">
            {{ swarmState.controllerOnline ? '已连接中枢，等待实机上报共享地图' : '尚未接入 ThinkPad RoboGuide 中枢' }}
          </h3>
          <p class="text-[11px] text-slate-400 leading-relaxed">
            {{
              swarmState.controllerOnline
                ? '一旦 dog1 / dog2 上报 scene-targets 区域与物理位姿，将在此实时绘出共享空间位置。'
                : '无需连线即可先开启「1101_visual_dog2」双狗离线地图演示，或点击配网连接实机。'
            }}
          </p>
        </div>
        <div class="flex flex-col sm:flex-row gap-2 pt-1">
          <button
            type="button"
            @click="activateOfflineDemo"
            class="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white text-xs font-bold shadow-lg shadow-blue-500/25 transition flex items-center justify-center gap-1.5"
          >
            <span aria-hidden="true">👁️</span>
            <span>切换离线地图演示</span>
          </button>
          <button
            type="button"
            @click="swarmState.showEnvSettings = true"
            class="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 text-xs font-bold transition flex items-center justify-center gap-1.5"
          >
            <span aria-hidden="true">⚙️</span>
            <span>去配网</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Floating Bottom Robot Quick Card -->
    <div
      v-if="selectedDevice"
      class="absolute bottom-2.5 left-2.5 right-2.5 z-30 max-w-md mx-auto animate-slide-up"
    >
      <div class="bg-slate-900/95 backdrop-blur-xl border border-sky-500/40 rounded-2xl p-3.5 shadow-2xl space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <div
              class="w-9 h-9 rounded-xl flex items-center justify-center text-lg border flex-shrink-0"
              :style="{
                backgroundColor: `${getDeviceAccent(selectedDevice)}22`,
                borderColor: `${getDeviceAccent(selectedDevice)}66`
              }"
              aria-hidden="true"
            >
              {{ getDeviceKindEmoji(selectedDevice.kind) }}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <h3 class="font-bold text-sm text-white truncate">{{ selectedDevice.id }}</h3>
                <span
                  :class="[
                    'text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full border',
                    statusBadgeClass(selectedDevice.status)
                  ]"
                >
                  {{ formatDeviceStatusZh(selectedDevice.status) }}
                </span>
                <span
                  v-if="swarmState.modeType === 'DEMO'"
                  class="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30"
                >
                  DEMO
                </span>
              </div>
              <div class="text-[11px] text-slate-400 font-mono truncate">
                🗺️ {{ selectedDevice.mapId || swarmState.sharedMap.mapId || '未绑定地图' }}
                <span v-if="selectedDevice.mapMode"> · {{ selectedDevice.mapMode }}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="关闭设备卡片"
            @click="clearSelection"
            class="min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl bg-slate-800/80 text-slate-300 hover:text-white active:scale-95 flex items-center justify-center text-sm font-bold flex-shrink-0"
          >
            ✕
          </button>
        </div>

        <!-- Robot Metrics Row -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-mono">
          <div class="bg-slate-950/75 border border-slate-800 rounded-xl px-2.5 py-1.5">
            <div class="text-[9.5px] text-slate-500">电量</div>
            <div class="font-bold" :class="batteryTextClass(selectedDevice.batteryPercent)">
              {{ selectedDevice.batteryPercent !== undefined ? `⚡ ${selectedDevice.batteryPercent}%` : '未上报' }}
            </div>
          </div>

          <div class="bg-slate-950/75 border border-slate-800 rounded-xl px-2.5 py-1.5">
            <div class="text-[9.5px] text-slate-500">姿态</div>
            <div class="font-bold text-sky-300 truncate">
              {{
                !selectedDevice.posture && !isMobileRobotDevice(selectedDevice)
                  ? (selectedDevice.kind === 'human_terminal' ? '手持协同终端' : '固定算力服务')
                  : getPostureBadge(selectedDevice.posture).label
              }}
            </div>
          </div>

          <div class="bg-slate-950/75 border border-slate-800 rounded-xl px-2.5 py-1.5">
            <div class="text-[9.5px] text-slate-500">坐标 (x, y, yaw)</div>
            <div class="font-bold text-slate-200 truncate">
              {{
                hasFinitePose(selectedDevice)
                  ? `${selectedDevice.pose!.x.toFixed(2)}, ${selectedDevice.pose!.y.toFixed(2)}, ${formatYawDeg(selectedDevice.pose!.theta)}`
                  : (isMobileRobotDevice(selectedDevice) ? '待上报坐标' : '无需地图定位')
              }}
            </div>
          </div>

          <div class="bg-slate-950/75 border border-slate-800 rounded-xl px-2.5 py-1.5">
            <div class="text-[9.5px] text-slate-500">新鲜度</div>
            <div class="font-bold text-emerald-300 truncate">
              {{ formatFreshness(selectedDevice) }}
            </div>
          </div>
        </div>

        <!-- Robot Actions -->
        <div class="flex items-center gap-2">
          <button
            v-if="isMobileRobotDevice(selectedDevice) || hasFinitePose(selectedDevice)"
            type="button"
            @click="toggleFollowDevice(selectedDevice.id)"
            :class="[
              'flex-1 min-h-[44px] px-2 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition',
              swarmState.followDeviceId === selectedDevice.id
                ? 'bg-emerald-600 border-emerald-400 text-white'
                : 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
            ]"
          >
            <span aria-hidden="true">🎯</span>
            <span>{{ swarmState.followDeviceId === selectedDevice.id ? '居中跟随中' : '画面跟随' }}</span>
          </button>

          <button
            type="button"
            @click="openDeviceDetails(selectedDevice.id)"
            class="flex-1 min-h-[44px] px-2 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition"
          >
            <span aria-hidden="true">📋</span>
            <span>详细状态</span>
          </button>

          <button
            v-if="isMobileRobotDevice(selectedDevice)"
            type="button"
            @click="commandDeviceToGo(selectedDevice)"
            class="flex-1 min-h-[44px] px-2 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 border border-blue-400/40 text-white text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition shadow-md shadow-blue-950/50"
          >
            <span aria-hidden="true">💬</span>
            <span>让它去某地</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Floating Bottom Region Quick Card -->
    <div
      v-else-if="selectedRegion"
      class="absolute bottom-2.5 left-2.5 right-2.5 z-30 max-w-md mx-auto animate-slide-up"
    >
      <div class="bg-slate-900/95 backdrop-blur-xl border border-amber-400/40 rounded-2xl p-3.5 shadow-2xl space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 space-y-1">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-base" aria-hidden="true">📍</span>
              <h3 class="font-bold text-sm text-white">{{ selectedRegion.name }}</h3>
              <span
                v-if="selectedRegion.kind"
                class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700"
              >
                {{ selectedRegion.kind }}
              </span>
            </div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] font-mono text-slate-400">
              <span>ID: {{ selectedRegion.annotationId }}</span>
              <span>🗺️ {{ selectedRegion.mapId || swarmState.sharedMap.mapId || 'map' }}</span>
              <span>
                中心: ({{ selectedRegion.center.x.toFixed(2) }}, {{ selectedRegion.center.y.toFixed(2) }})
              </span>
            </div>
          </div>

          <button
            type="button"
            aria-label="关闭区域卡片"
            @click="clearSelection"
            class="min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl bg-slate-800/80 text-slate-300 hover:text-white active:scale-95 flex items-center justify-center text-sm font-bold flex-shrink-0"
          >
            ✕
          </button>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            @click="dispatchDogToRegion('dog1', selectedRegion)"
            class="min-h-[44px] px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 border border-sky-400/40 text-white text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95 transition shadow-md"
          >
            <span aria-hidden="true">🧭</span>
            <span>让狗1前往此处</span>
          </button>
          <button
            type="button"
            @click="dispatchDogToRegion('dog2', selectedRegion)"
            class="min-h-[44px] px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 border border-violet-400/40 text-white text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95 transition shadow-md"
          >
            <span aria-hidden="true">🧭</span>
            <span>让狗2前往此处</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Compact Tap Hint when map has data & nothing selected -->
    <div
      v-else-if="!showEmptyRealCard"
      class="absolute bottom-2.5 left-3 right-3 flex justify-center pointer-events-none z-10"
    >
      <div class="bg-slate-950/75 backdrop-blur-md border border-slate-800/80 px-3 py-1 rounded-full text-[10px] font-mono text-slate-400 shadow">
        单指拖动 · 双指缩放 · 点击机器狗或地点区域查看操作
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import {
  clearTargetGoal,
  computeLiveObservationAgeMs,
  draftMissionWithPrefill,
  enableOfflineDemoMode,
  exitOfflineDemoMode,
  formatDeviceStatusZh,
  formatPostureZh,
  getDeviceKindEmoji,
  isMobileRobotDevice,
  selectPreviewClusterMap,
  selectRegion,
  setTargetGoal,
  swarmState
} from '../services/telemetryService';
import {
  advancePoseGlide,
  computeFitTransform,
  computeMapBounds,
  findRegionAtPoint,
  formatYawDeg,
  screenToWorld,
  worldToScreen,
  type PoseGlideState
} from '../services/mapUtils';
import {
  computeFloorplanExtent,
  floorplanFromLiveMapData,
  inferRegionKind,
  parsePgmRaster,
  type ClusterOccupancyFloorplan,
  type FloorplanBounds
} from '../services/clusterMapUtils';
import { getBundledFloorplanForMapId } from '../services/bundledFloorplanData';
import type { DeviceTelemetry, MapTransform, SceneTargetRegion } from '../types/swarm';

const emit = defineEmits<{
  (e: 'open-device', deviceId: string): void;
  (e: 'select-device', deviceId: string): void;
  (e: 'navigate-to-chat'): void;
}>();

const containerRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);

// Logical CSS pixel viewport dimensions & DPR
const viewWidth = ref(0);
const viewHeight = ref(0);
let currentDpr = 1;

// Camera transform in logical CSS pixels
const view = reactive<MapTransform>({
  scale: 34,
  offsetX: 0,
  offsetY: 0
});

// Optional smooth pan target (used when tapping a region/device chip)
let panTarget: { offsetX: number; offsetY: number } | null = null;
let hasInitializedView = false;
let lastAutoFitSignature = '';
let animFrameId: number | null = null;
let pulseTimer = 0;
let resizeObserver: ResizeObserver | null = null;

// Visual-only pose interpolation at display refresh rate (never alters raw d.pose values)
const poseGlides = new Map<string, PoseGlideState>();
let lastRenderTimestampMs = 0;

function updateRenderedPoses(nowMs: number) {
  const activeIds = new Set<string>();
  const defaultDurationMs = swarmState.modeType === 'DEMO' ? 280 : 950;
  for (const d of positionedDevices.value) {
    activeIds.add(d.id);
    const next = advancePoseGlide(poseGlides.get(d.id), d.pose!, nowMs, { defaultDurationMs });
    poseGlides.set(d.id, next);
  }
  for (const id of poseGlides.keys()) {
    if (!activeIds.has(id)) {
      poseGlides.delete(id);
    }
  }
}

function getRenderedPose(d: DeviceTelemetry): { x: number; y: number; theta: number } {
  return poseGlides.get(d.id)?.current || d.pose!;
}

// Reactive clock ticker so freshness ("0.2s 前" / "5s 前") updates cleanly
const nowTickMs = ref(Date.now());
let clockTimer: number | null = null;

// Gesture tracking via Pointer Events
const activePointers = new Map<number, { x: number; y: number }>();
let dragStartScreen = { x: 0, y: 0 };
let lastSingleScreen = { x: 0, y: 0 };
let maxDragDist = 0;
let wasMultiTouch = false;
let prevPinchDist = 0;
let prevPinchMid = { x: 0, y: 0 };

const MIN_SCALE = 3;
const MAX_SCALE = 140;

const positionedDevices = computed(() =>
  swarmState.devices.filter(d => hasFinitePose(d))
);

const mapLegendDevices = computed(() =>
  swarmState.devices.filter(d => isMobileRobotDevice(d) || hasFinitePose(d))
);

const selectedDevice = computed(() =>
  swarmState.selectedDeviceId
    ? swarmState.devices.find(d => d.id === swarmState.selectedDeviceId) || null
    : null
);

const selectedRegion = computed(() =>
  swarmState.selectedRegionId
    ? swarmState.sceneRegions.find(r => r.annotationId === swarmState.selectedRegionId) || null
    : null
);

const showEmptyRealCard = computed(
  () =>
    swarmState.modeType === 'REAL' &&
    !activeFloorplan.value &&
    swarmState.clusterMapSync.status !== 'loading' &&
    swarmState.sceneRegions.length === 0 &&
    positionedDevices.value.length === 0
);

const showOfflineDemoSwitch = computed(
  () =>
    swarmState.modeType === 'REAL' &&
    !swarmState.controllerOnline &&
    swarmState.sceneRegions.length === 0 &&
    swarmState.devices.length === 0
);

function hasFinitePose(d: DeviceTelemetry): boolean {
  return Boolean(
    d.pose &&
      typeof d.pose.x === 'number' &&
      Number.isFinite(d.pose.x) &&
      typeof d.pose.y === 'number' &&
      Number.isFinite(d.pose.y)
  );
}

function shortDeviceLabel(d: DeviceTelemetry): string {
  if (d.id.includes('dog1')) return 'dog1';
  if (d.id.includes('dog2')) return 'dog2';
  if (d.kind === 'human_terminal') return '手机终端';
  return d.id.replace(/^lite3-/, '');
}

function getDeviceAccent(d: DeviceTelemetry): string {
  if (d.id.includes('dog1')) return '#38bdf8';
  if (d.id.includes('dog2')) return '#c084fc';
  switch (d.kind) {
    case 'legged_dog':
      return '#22d3ee';
    case 'wheeled_agv':
      return '#a855f7';
    case 'human_terminal':
      return '#10b981';
    case 'fixed_camera':
      return '#f59e0b';
    default:
      return '#60a5fa';
  }
}

const getPostureBadge = formatPostureZh;

function statusBadgeClass(status: string): string {
  if (status === 'ONLINE') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
  if (status === 'BUSY') return 'bg-sky-500/15 text-sky-300 border-sky-500/40';
  if (status === 'ESTOP') return 'bg-red-500/20 text-red-300 border-red-500/50';
  return 'bg-slate-800 text-slate-400 border-slate-700';
}

function batteryTextClass(pct?: number): string {
  if (pct === undefined) return 'text-slate-500';
  if (pct <= 20) return 'text-rose-400';
  if (pct <= 38) return 'text-amber-300';
  return 'text-emerald-400';
}

function formatFreshness(d: DeviceTelemetry): string {
  const ageMs = computeLiveObservationAgeMs(d, nowTickMs.value, swarmState.modeType === 'DEMO');
  if (ageMs === undefined || !Number.isFinite(ageMs)) return '暂无心跳';
  if (ageMs < 1000) return `${Math.max(0.1, ageMs / 1000).toFixed(1)}s 前`;
  const sec = Math.round(ageMs / 1000);
  if (sec < 60) return `${sec}s 前`;
  const min = Math.floor(sec / 60);
  return `${min}m${sec % 60}s 前`;
}

// Region styling palette
interface RegionStyle {
  fill: string;
  fillSelected: string;
  stroke: string;
  text: string;
}

const REGION_PALETTES: Record<string, RegionStyle> = {
  staging: {
    fill: 'rgba(16, 185, 129, 0.22)',
    fillSelected: 'rgba(16, 185, 129, 0.38)',
    stroke: '#34d399',
    text: '#6ee7b7'
  },
  entrance: {
    fill: 'rgba(56, 189, 248, 0.22)',
    fillSelected: 'rgba(56, 189, 248, 0.38)',
    stroke: '#38bdf8',
    text: '#7dd3fc'
  },
  pantry: {
    fill: 'rgba(245, 158, 11, 0.22)',
    fillSelected: 'rgba(245, 158, 11, 0.38)',
    stroke: '#fbbf24',
    text: '#fde68a'
  },
  restroom: {
    fill: 'rgba(20, 184, 166, 0.22)',
    fillSelected: 'rgba(20, 184, 166, 0.38)',
    stroke: '#2dd4bf',
    text: '#99f6e4'
  },
  elevator: {
    fill: 'rgba(167, 139, 250, 0.24)',
    fillSelected: 'rgba(167, 139, 250, 0.40)',
    stroke: '#a78bfa',
    text: '#ddd6fe'
  },
  office: {
    fill: 'rgba(251, 113, 133, 0.21)',
    fillSelected: 'rgba(251, 113, 133, 0.36)',
    stroke: '#fb7185',
    text: '#fecdd3'
  }
};

const FALLBACK_PALETTES: RegionStyle[] = [
  REGION_PALETTES.entrance,
  REGION_PALETTES.staging,
  REGION_PALETTES.pantry,
  REGION_PALETTES.elevator,
  REGION_PALETTES.restroom,
  REGION_PALETTES.office
];

function getRegionStyle(reg: SceneTargetRegion, idx: number): RegionStyle {
  const inferred = inferRegionKind(reg.kind, reg.name);
  if (inferred && REGION_PALETTES[inferred]) {
    return REGION_PALETTES[inferred];
  }
  return FALLBACK_PALETTES[idx % FALLBACK_PALETTES.length];
}

interface CachedFloorplanTexture {
  key: string;
  canvas: HTMLCanvasElement;
  widthPx: number;
  heightPx: number;
  exploredBounds: FloorplanBounds | null;
}

const floorplanTextureCache = new Map<string, CachedFloorplanTexture | 'loading' | 'failed'>();
const floorplanTextureTick = ref(0);

const activeFloorplan = computed<ClusterOccupancyFloorplan | null>(() => {
  if (swarmState.modeType === 'REAL' && swarmState.clusterFloorplan) {
    return swarmState.clusterFloorplan;
  }
  if (swarmState.modeType === 'DEMO') {
    const demoFloorplan = getBundledFloorplanForMapId(swarmState.sharedMap.mapId || '1101_visual_dog2');
    if (demoFloorplan) return demoFloorplan;
  }
  return floorplanFromLiveMapData(swarmState.sharedMap.mapId, swarmState.mapData);
});

const clusterBannerInfo = computed(() => {
  const sync = swarmState.clusterMapSync;
  if (sync.status === 'loading' && sync.loadedMapId) {
    return {
      text: `⏳ 正在从集群自动加载地图「${sync.loadedMapId}」...`,
      actionLabel: '',
      onAction: () => {}
    };
  }
  if (sync.status === 'mismatch' && sync.requestedMapId) {
    return {
      text: `节点地图「${sync.requestedMapId}」暂未发布至集群 :8090`,
      actionLabel: '',
      onAction: () => {}
    };
  }
  if (sync.matchReason === 'preview' && sync.loadedMapId) {
    return {
      text: `正在预览集群底图「${sync.loadedMapId}」(非当前节点坐标系)`,
      actionLabel: '退出预览',
      onAction: () => selectPreviewClusterMap(null)
    };
  }
  return null;
});

function buildBlueprintTextureFromImageData(
  imgData: ImageData,
  spec: ClusterOccupancyFloorplan
): CachedFloorplanTexture | null {
  if (typeof document === 'undefined') return null;
  const { width, height, data } = imgData;
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const octx = off.getContext('2d');
  if (!octx) return null;

  // Detect classic ROS occupancy grayscale (`L`: black=0 occupied, gray=205 unknown, white=254 free)
  let looksGrayscaleOpaque = true;
  const sampleStride = Math.max(4, Math.floor((width * height) / 800) * 4);
  for (let i = 0; i < data.length; i += sampleStride) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a < 245 || Math.abs(r - g) > 8 || Math.abs(g - b) > 8) {
      looksGrayscaleOpaque = false;
      break;
    }
  }

  let minPx = width;
  let maxPx = -1;
  let minPy = height;
  let maxPy = -1;
  let totalOcc = 0;

  // Column/row occupied-cell histograms to trim <0.4% lidar specks & stray rays when auto-fitting
  const colOccCounts = new Uint32Array(width);
  const rowOccCounts = new Uint32Array(height);

  if (looksGrayscaleOpaque) {
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const idx = (py * width + px) * 4;
        const v = data[idx];
        // ROS map_server unknown (~205) -> transparent canvas void
        if (v >= 188 && v <= 220) {
          data[idx + 3] = 0;
          continue;
        }
        if (px < minPx) minPx = px;
        if (px > maxPx) maxPx = px;
        if (py < minPy) minPy = py;
        if (py > maxPy) maxPy = py;

        if (v <= 85) {
          colOccCounts[px]++;
          rowOccCounts[py]++;
          totalOcc++;

          // Occupied wall / desk / obstacle -> crisp luminous CAD ice-blue
          data[idx] = 196;
          data[idx + 1] = 214;
          data[idx + 2] = 236;
          data[idx + 3] = 248;
        } else if (v >= 225) {
          // Free walkable space -> dark sapphire floor tint
          data[idx] = 22;
          data[idx + 1] = 37;
          data[idx + 2] = 58;
          data[idx + 3] = 220;
        } else {
          // Soft wall boundary anti-alias
          const t = Math.max(0, Math.min(1, (188 - v) / 103));
          data[idx] = Math.round(22 + (196 - 22) * t);
          data[idx + 1] = Math.round(37 + (214 - 37) * t);
          data[idx + 2] = Math.round(58 + (236 - 58) * t);
          data[idx + 3] = Math.round(210 + 38 * t);
        }
      }
    }
    octx.putImageData(imgData, 0, 0);
  } else {
    octx.putImageData(imgData, 0, 0);
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        if (data[(py * width + px) * 4 + 3] > 20) {
          if (px < minPx) minPx = px;
          if (px > maxPx) maxPx = px;
          if (py < minPy) minPy = py;
          if (py > maxPy) maxPy = py;
        }
      }
    }
  }

  let useMinPx = minPx;
  let useMaxPx = maxPx;
  let useMinPy = minPy;
  let useMaxPy = maxPy;

  if (totalOcc >= 64) {
    const trimCount = Math.floor(totalOcc * 0.004);
    let acc = 0;
    for (let x = 0; x < width; x++) {
      acc += colOccCounts[x];
      if (acc > trimCount) {
        useMinPx = x;
        break;
      }
    }
    acc = 0;
    for (let x = width - 1; x >= 0; x--) {
      acc += colOccCounts[x];
      if (acc > trimCount) {
        useMaxPx = x;
        break;
      }
    }
    acc = 0;
    for (let y = 0; y < height; y++) {
      acc += rowOccCounts[y];
      if (acc > trimCount) {
        useMinPy = y;
        break;
      }
    }
    acc = 0;
    for (let y = height - 1; y >= 0; y--) {
      acc += rowOccCounts[y];
      if (acc > trimCount) {
        useMaxPy = y;
        break;
      }
    }
  }

  let exploredBounds: FloorplanBounds | null = null;
  if (useMaxPx >= useMinPx && useMaxPy >= useMinPy) {
    exploredBounds = {
      minX: spec.originX + useMinPx * spec.resolution,
      maxX: spec.originX + (useMaxPx + 1) * spec.resolution,
      minY: spec.originY + (height - 1 - useMaxPy) * spec.resolution,
      maxY: spec.originY + (height - useMinPy) * spec.resolution
    };
  }

  return {
    key: `${spec.contentDigest}:${spec.mapId}`,
    canvas: off,
    widthPx: width,
    heightPx: height,
    exploredBounds
  };
}

function getOrLoadFloorplanTexture(spec: ClusterOccupancyFloorplan | null): CachedFloorplanTexture | null {
  if (!spec || typeof document === 'undefined') return null;
  const cacheKey = `${spec.contentDigest}:${spec.mapId}:${spec.revisionId}`;
  const cached = floorplanTextureCache.get(cacheKey);
  if (cached === 'loading' || cached === 'failed') return null;
  if (cached) return cached;

  // Synchronous decode path for PGM or JSON occupancy grids
  if (spec.pgmBase64) {
    try {
      const bin = atob(spec.pgmBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const pgm = parsePgmRaster(bytes);
      if (pgm) {
        const tmp = document.createElement('canvas');
        tmp.width = pgm.width;
        tmp.height = pgm.height;
        const tctx = tmp.getContext('2d');
        if (tctx) {
          const id = tctx.createImageData(pgm.width, pgm.height);
          for (let i = 0; i < pgm.pixels.length; i++) {
            const p = pgm.pixels[i];
            const o = i * 4;
            id.data[o] = p;
            id.data[o + 1] = p;
            id.data[o + 2] = p;
            id.data[o + 3] = 255;
          }
          const tex = buildBlueprintTextureFromImageData(id, spec);
          if (tex) {
            floorplanTextureCache.set(cacheKey, tex);
            floorplanTextureTick.value++;
            return tex;
          }
        }
      }
    } catch {
      floorplanTextureCache.set(cacheKey, 'failed');
      return null;
    }
  }

  if (spec.gridCells && spec.widthPx && spec.heightPx) {
    const tmp = document.createElement('canvas');
    tmp.width = spec.widthPx;
    tmp.height = spec.heightPx;
    const tctx = tmp.getContext('2d');
    if (tctx) {
      const id = tctx.createImageData(spec.widthPx, spec.heightPx);
      for (let row = 0; row < spec.heightPx; row++) {
        // ROS nav_msgs/OccupancyGrid row 0 is bottom -> flip to canvas top-down row
        const srcRow = spec.heightPx - 1 - row;
        for (let col = 0; col < spec.widthPx; col++) {
          const val = spec.gridCells[srcRow * spec.widthPx + col] ?? -1;
          const lum = val < 0 ? 205 : Math.round((1 - Math.min(100, val) / 100) * 254);
          const o = (row * spec.widthPx + col) * 4;
          id.data[o] = lum;
          id.data[o + 1] = lum;
          id.data[o + 2] = lum;
          id.data[o + 3] = 255;
        }
      }
      const tex = buildBlueprintTextureFromImageData(id, spec);
      if (tex) {
        floorplanTextureCache.set(cacheKey, tex);
        floorplanTextureTick.value++;
        return tex;
      }
    }
  }

  if (spec.pngDataUrl && typeof Image !== 'undefined') {
    floorplanTextureCache.set(cacheKey, 'loading');
    const img = new Image();
    img.onload = () => {
      try {
        const tmp = document.createElement('canvas');
        tmp.width = img.naturalWidth;
        tmp.height = img.naturalHeight;
        const tctx = tmp.getContext('2d');
        if (!tctx) {
          floorplanTextureCache.set(cacheKey, 'failed');
          return;
        }
        tctx.drawImage(img, 0, 0);
        const imgData = tctx.getImageData(0, 0, tmp.width, tmp.height);
        const tex = buildBlueprintTextureFromImageData(imgData, spec);
        if (tex) {
          floorplanTextureCache.set(cacheKey, tex);
          floorplanTextureTick.value++;
        } else {
          floorplanTextureCache.set(cacheKey, 'failed');
        }
      } catch {
        floorplanTextureCache.set(cacheKey, 'failed');
      }
    };
    img.onerror = () => {
      floorplanTextureCache.set(cacheKey, 'failed');
    };
    img.src = spec.pngDataUrl;
  }

  return null;
}

// ---------------- VIEWPORT & AUTO-FIT ----------------

function getFitInsets() {
  return {
    top: swarmState.devices.length > 0 ? 104 : 68,
    right: 64,
    bottom: selectedDevice.value || selectedRegion.value ? 196 : 44,
    left: 24
  };
}

function fitMapToViewport(clearFollow = false) {
  if (viewWidth.value <= 0 || viewHeight.value <= 0) return;
  if (clearFollow) {
    swarmState.followDeviceId = null;
  }
  panTarget = null;

  const extraPoints: Array<[number, number] | { x: number; y: number }> = [];
  const fp = activeFloorplan.value;
  const tex = getOrLoadFloorplanTexture(fp);
  if (swarmState.sceneRegions.length === 0) {
    const fpBounds = tex?.exploredBounds ?? (fp ? computeFloorplanExtent(fp) : null);
    if (fpBounds) {
      extraPoints.push([fpBounds.minX, fpBounds.minY], [fpBounds.maxX, fpBounds.maxY]);
    }
  }
  if (swarmState.modeType === 'DEMO' && swarmState.sharedMap.corridors && !tex) {
    for (const seg of swarmState.sharedMap.corridors) {
      for (const pt of seg.points) extraPoints.push(pt);
    }
  }
  if (swarmState.activeGoal) {
    extraPoints.push({ x: swarmState.activeGoal.x, y: swarmState.activeGoal.y });
  }

  const bounds = computeMapBounds(swarmState.sceneRegions, swarmState.devices, { extraPoints });
  const fit = computeFitTransform(bounds, viewWidth.value, viewHeight.value, getFitInsets(), {
    min: MIN_SCALE,
    max: 110
  });
  view.scale = fit.scale;
  view.offsetX = fit.offsetX;
  view.offsetY = fit.offsetY;
  hasInitializedView = true;
}

function panToWorldPoint(wx: number, wy: number) {
  if (viewWidth.value <= 0 || viewHeight.value <= 0) return;
  const bottomReserve = selectedDevice.value || selectedRegion.value ? 120 : 0;
  const targetScreenY = Math.max(96, (viewHeight.value - bottomReserve) / 2);
  panTarget = {
    offsetX: viewWidth.value / 2 - wx * view.scale,
    offsetY: targetScreenY + wy * view.scale
  };
}

function zoomAroundPoint(factor: number, cx: number, cy: number) {
  const worldBefore = screenToWorld(cx, cy, view);
  const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, view.scale * factor));
  view.scale = nextScale;
  view.offsetX = cx - worldBefore.x * nextScale;
  view.offsetY = cy + worldBefore.y * nextScale;
  panTarget = null;
}

function zoomBy(factor: number) {
  if (viewWidth.value <= 0 || viewHeight.value <= 0) return;
  zoomAroundPoint(factor, viewWidth.value / 2, viewHeight.value / 2);
}

function toggleFollowCam() {
  panTarget = null;
  if (swarmState.followDeviceId) {
    swarmState.followDeviceId = null;
    return;
  }
  const target =
    (swarmState.selectedDeviceId &&
      swarmState.devices.find(d => d.id === swarmState.selectedDeviceId && hasFinitePose(d))) ||
    positionedDevices.value.find(d => d.kind === 'legged_dog') ||
    positionedDevices.value[0];

  if (target) {
    swarmState.followDeviceId = target.id;
    swarmState.selectedDeviceId = target.id;
    selectRegion(null);
  }
}

function toggleFollowDevice(deviceId: string) {
  panTarget = null;
  if (swarmState.followDeviceId === deviceId) {
    swarmState.followDeviceId = null;
  } else {
    swarmState.followDeviceId = deviceId;
  }
}

function jumpToDevice(deviceId: string) {
  const dev = swarmState.devices.find(d => d.id === deviceId);
  if (!dev) return;
  swarmState.selectedDeviceId = dev.id;
  selectRegion(null);
  if (hasFinitePose(dev)) {
    swarmState.followDeviceId = dev.id;
    panToWorldPoint(dev.pose!.x, dev.pose!.y);
  } else {
    swarmState.followDeviceId = null;
  }
}

function clearSelection() {
  swarmState.selectedDeviceId = null;
  selectRegion(null);
}

function openDeviceDetails(deviceId: string) {
  emit('open-device', deviceId);
  emit('select-device', deviceId);
}

function commandDeviceToGo(dev: DeviceTelemetry) {
  const label = shortDeviceLabel(dev);
  draftMissionWithPrefill(`让 ${label} 前往 `, {
    mode: 'plan',
    switchToChat: true,
    targetDeviceId: dev.id
  });
  emit('navigate-to-chat');
}

function dispatchDogToRegion(slot: 'dog1' | 'dog2', region: SceneTargetRegion) {
  const dogs = swarmState.devices.filter(d => d.kind === 'legged_dog');
  const matchedDog =
    dogs.find(d => d.id.toLowerCase().includes(slot)) ||
    (slot === 'dog1' ? dogs[0] : dogs[1]) ||
    null;
  const resolvedId = matchedDog?.id || (slot === 'dog1' ? 'lite3-dog1' : 'lite3-dog2');
  const cnDog = slot === 'dog1' ? '狗1' : '狗2';
  draftMissionWithPrefill(`让${cnDog}前往${region.name}`, {
    mode: 'plan',
    switchToChat: true,
    targetRegionName: region.name,
    targetDeviceId: resolvedId
  });
  emit('navigate-to-chat');
}

function sendGoalToChat() {
  const g = swarmState.activeGoal;
  if (!g) return;
  draftMissionWithPrefill(
    `让狗1前往坐标 (${g.x.toFixed(2)}, ${g.y.toFixed(2)})`,
    {
      mode: 'plan',
      switchToChat: true,
      targetDeviceId: g.assignedDeviceId || 'lite3-dog1'
    }
  );
  emit('navigate-to-chat');
}

function activateOfflineDemo() {
  enableOfflineDemoMode();
  nextTick(() => fitMapToViewport(true));
}

// ---------------- POINTER & TOUCH GESTURES ----------------

function getCanvasPoint(clientX: number, clientY: number): { x: number; y: number } | null {
  const canvas = canvasRef.value;
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  return {
    x: clientX - rect.left,
    y: clientY - rect.top
  };
}

function onPointerDown(e: PointerEvent) {
  const canvas = canvasRef.value;
  const pt = getCanvasPoint(e.clientX, e.clientY);
  if (!canvas || !pt) return;

  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // Ignore synthetic pointer events without active capture
  }

  activePointers.set(e.pointerId, pt);

  if (activePointers.size === 1) {
    dragStartScreen = { ...pt };
    lastSingleScreen = { ...pt };
    maxDragDist = 0;
    wasMultiTouch = false;
  } else if (activePointers.size === 2) {
    wasMultiTouch = true;
    panTarget = null;
    const pts = Array.from(activePointers.values());
    prevPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    prevPinchMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
  }
}

function onPointerMove(e: PointerEvent) {
  if (!activePointers.has(e.pointerId)) return;
  const pt = getCanvasPoint(e.clientX, e.clientY);
  if (!pt) return;
  activePointers.set(e.pointerId, pt);

  if (activePointers.size === 1 && !wasMultiTouch) {
    const distFromStart = Math.hypot(pt.x - dragStartScreen.x, pt.y - dragStartScreen.y);
    maxDragDist = Math.max(maxDragDist, distFromStart);

    if (maxDragDist > 6) {
      swarmState.followDeviceId = null;
      panTarget = null;
      view.offsetX += pt.x - lastSingleScreen.x;
      view.offsetY += pt.y - lastSingleScreen.y;
    }
    lastSingleScreen = { ...pt };
  } else if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    const newDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const newMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };

    // Pan along midpoint delta
    view.offsetX += newMid.x - prevPinchMid.x;
    view.offsetY += newMid.y - prevPinchMid.y;

    // Zoom around midpoint
    if (prevPinchDist > 6 && newDist > 6) {
      zoomAroundPoint(newDist / prevPinchDist, newMid.x, newMid.y);
    }

    prevPinchDist = newDist;
    prevPinchMid = newMid;
  }
}

function finishPointer(e: PointerEvent, allowTap: boolean) {
  const pt = getCanvasPoint(e.clientX, e.clientY) || activePointers.get(e.pointerId);
  const wasSingleTap = allowTap && activePointers.size === 1 && !wasMultiTouch && maxDragDist <= 8;

  activePointers.delete(e.pointerId);
  if (activePointers.size === 0) {
    wasMultiTouch = false;
    prevPinchDist = 0;
  } else if (activePointers.size === 1) {
    const remaining = Array.from(activePointers.values())[0];
    lastSingleScreen = { ...remaining };
  }

  if (wasSingleTap && pt) {
    handleCanvasTap(pt.x, pt.y);
  }
}

function onPointerUp(e: PointerEvent) {
  finishPointer(e, true);
}

function onPointerCancel(e: PointerEvent) {
  finishPointer(e, false);
}

function onWheel(e: WheelEvent) {
  const pt = getCanvasPoint(e.clientX, e.clientY);
  if (!pt) return;
  const factor = e.deltaY < 0 ? 1.14 : 0.88;
  zoomAroundPoint(factor, pt.x, pt.y);
}

function handleCanvasTap(sx: number, sy: number) {
  // 1. Hit-test positioned devices (closest within 32 logical px)
  let bestDevice: DeviceTelemetry | null = null;
  let bestDist = 32;
  for (const d of positionedDevices.value) {
    const rp = getRenderedPose(d);
    const s = worldToScreen(rp.x, rp.y, view);
    const dist = Math.hypot(sx - s.x, sy - s.y);
    if (dist <= bestDist) {
      bestDist = dist;
      bestDevice = d;
    }
  }

  if (bestDevice) {
    swarmState.selectedDeviceId = bestDevice.id;
    selectRegion(null);
    return;
  }

  // 2. Hit-test named regions in world coordinates
  const world = screenToWorld(sx, sy, view);
  const hitRegion = findRegionAtPoint(world.x, world.y, swarmState.sceneRegions, 0.75);
  if (hitRegion) {
    swarmState.selectedDeviceId = null;
    swarmState.followDeviceId = null;
    selectRegion(hitRegion.annotationId);
    return;
  }

  // 3. Tap on empty space: dismiss open quick card first, otherwise place target pin
  if (swarmState.selectedDeviceId || swarmState.selectedRegionId) {
    clearSelection();
    return;
  }

  if (swarmState.sceneRegions.length > 0 || positionedDevices.value.length > 0) {
    const defaultDog =
      swarmState.devices.find(d => d.kind === 'legged_dog')?.id || undefined;
    setTargetGoal(world.x, world.y, '地图指点坐标', defaultDog);
  }
}

// ---------------- CANVAS RENDERING ENGINE ----------------

function render() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = viewWidth.value;
  const h = viewHeight.value;
  if (w > 0 && h > 0) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dtSec = lastRenderTimestampMs > 0
      ? Math.min(0.1, Math.max(0.001, (nowMs - lastRenderTimestampMs) / 1000))
      : 0.016;
    lastRenderTimestampMs = nowMs;
    pulseTimer += dtSec * 2.7;
    updateRenderedPoses(nowMs);

    // Follow-cam interpolation
    if (swarmState.followDeviceId) {
      const target = swarmState.devices.find(d => d.id === swarmState.followDeviceId);
      if (target && hasFinitePose(target)) {
        const rp = getRenderedPose(target);
        const bottomOffset = selectedDevice.value ? 72 : 0;
        const desiredX = w / 2 - rp.x * view.scale;
        const desiredY = (h - bottomOffset) / 2 + rp.y * view.scale;
        const followAlpha = 1 - Math.exp(-dtSec * 6.0);
        view.offsetX += (desiredX - view.offsetX) * followAlpha;
        view.offsetY += (desiredY - view.offsetY) * followAlpha;
      }
    } else if (panTarget) {
      view.offsetX += (panTarget.offsetX - view.offsetX) * 0.18;
      view.offsetY += (panTarget.offsetY - view.offsetY) * 0.18;
      if (
        Math.abs(panTarget.offsetX - view.offsetX) < 0.4 &&
        Math.abs(panTarget.offsetY - view.offsetY) < 0.4
      ) {
        view.offsetX = panTarget.offsetX;
        view.offsetY = panTarget.offsetY;
        panTarget = null;
      }
    }

    ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, w, h);

    const hasFloorplan = drawOccupancyFloorplan(ctx);
    drawMetricGridAndAxes(ctx, w, h, hasFloorplan);
    drawCorridorsAndWaypoints(ctx, hasFloorplan);
    drawSceneRegions(ctx);
    drawDeviceTrails(ctx);
    drawTargetGoal(ctx);
    drawPositionedDevices(ctx);
  }

  animFrameId = requestAnimationFrame(render);
}

function drawOccupancyFloorplan(ctx: CanvasRenderingContext2D): boolean {
  const spec = activeFloorplan.value;
  const tex = getOrLoadFloorplanTexture(spec);
  if (!spec || !tex) return false;

  const widthM = tex.widthPx * spec.resolution;
  const heightM = tex.heightPx * spec.resolution;
  const origScreen = worldToScreen(spec.originX, spec.originY, view);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(origScreen.x, origScreen.y);
  if (spec.yawRad) {
    ctx.rotate(-spec.yawRad);
  }
  ctx.drawImage(tex.canvas, 0, -heightM * view.scale, widthM * view.scale, heightM * view.scale);
  ctx.restore();
  return true;
}

function drawMetricGridAndAxes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  hasFloorplan: boolean
) {
  const worldLeft = -view.offsetX / view.scale;
  const worldRight = (w - view.offsetX) / view.scale;
  const worldTop = view.offsetY / view.scale;
  const worldBottom = (view.offsetY - h) / view.scale;

  // Sub-grid (0.5m) when zoomed in comfortably
  if (view.scale >= 30) {
    ctx.strokeStyle = hasFloorplan ? 'rgba(148, 163, 184, 0.08)' : 'rgba(22, 33, 54, 0.55)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    const minSubX = Math.floor(worldLeft * 2) / 2;
    for (let wx = minSubX; wx <= worldRight; wx += 0.5) {
      if (Math.abs(wx - Math.round(wx)) < 0.01) continue;
      const sx = view.offsetX + wx * view.scale;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    const minSubY = Math.floor(worldBottom * 2) / 2;
    for (let wy = minSubY; wy <= worldTop; wy += 0.5) {
      if (Math.abs(wy - Math.round(wy)) < 0.01) continue;
      const sy = view.offsetY - wy * view.scale;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();
  }

  // Major architectural grid (1m or 2m when zoomed far out)
  const majorStep = view.scale < 15 ? 2 : 1;
  ctx.strokeStyle = hasFloorplan ? 'rgba(148, 163, 184, 0.14)' : 'rgba(30, 44, 70, 0.75)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const minGridX = Math.floor(worldLeft / majorStep) * majorStep;
  for (let wx = minGridX; wx <= worldRight; wx += majorStep) {
    const sx = view.offsetX + wx * view.scale;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
  }
  const minGridY = Math.floor(worldBottom / majorStep) * majorStep;
  for (let wy = minGridY; wy <= worldTop; wy += majorStep) {
    const sy = view.offsetY - wy * view.scale;
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
  }
  ctx.stroke();

  // Origin axes & subtle crosshairs
  const origin = worldToScreen(0, 0, view);
  ctx.save();
  ctx.strokeStyle = hasFloorplan ? 'rgba(56, 189, 248, 0.30)' : 'rgba(56, 189, 248, 0.20)';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  if (origin.y >= 0 && origin.y <= h) {
    ctx.moveTo(0, origin.y);
    ctx.lineTo(w, origin.y);
  }
  if (origin.x >= 0 && origin.x <= w) {
    ctx.moveTo(origin.x, 0);
    ctx.lineTo(origin.x, h);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Origin reticle
  if (origin.x >= -20 && origin.x <= w + 20 && origin.y >= -20 && origin.y <= h + 20) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('(0,0)', origin.x + 9, origin.y - 6);
  }

  // Subtle meter scale labels every 5m along origin axes
  const labelStep = view.scale < 20 ? 5 : 5;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.58)';
  ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  const startLabelX = Math.floor(worldLeft / labelStep) * labelStep;
  for (let wx = startLabelX; wx <= worldRight; wx += labelStep) {
    if (wx === 0) continue;
    const sx = view.offsetX + wx * view.scale;
    const labelY = Math.min(h - 14, Math.max(115, origin.y + 13));
    ctx.fillText(`${wx}m`, sx + 3, labelY);
  }
  ctx.restore();
}

function drawCorridorsAndWaypoints(ctx: CanvasRenderingContext2D, hasFloorplan: boolean) {
  if (swarmState.modeType !== 'DEMO') return;
  const corridors = swarmState.sharedMap.corridors;
  const waypoints = swarmState.sharedMap.waypoints;
  if (!corridors && !waypoints) return;

  ctx.save();
  if (corridors) {
    for (const seg of corridors) {
      if (seg.points.length < 2) continue;
      // When the authentic occupancy raster is loaded, skip synthetic corridor wall box
      if (hasFloorplan && seg.kind === 'corridor') continue;
      ctx.beginPath();
      const first = worldToScreen(seg.points[0][0], seg.points[0][1], view);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < seg.points.length; i++) {
        const p = worldToScreen(seg.points[i][0], seg.points[i][1], view);
        ctx.lineTo(p.x, p.y);
      }
      if (seg.closed) ctx.closePath();

      if (seg.kind === 'corridor') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.58)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  if (waypoints && view.scale >= 20) {
    for (const wp of waypoints) {
      const s = worldToScreen(wp.x, wp.y, view);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function boxesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function drawSceneRegions(ctx: CanvasRenderingContext2D) {
  const regions = swarmState.sceneRegions;
  if (!regions || regions.length === 0) return;

  ctx.save();
  // Pass 1: Draw all polygon fills & outlines first
  for (let i = 0; i < regions.length; i++) {
    const reg = regions[i];
    const palette = getRegionStyle(reg, i);
    const isSelected = swarmState.selectedRegionId === reg.annotationId;

    if (reg.points && reg.points.length >= 3) {
      ctx.beginPath();
      const p0 = worldToScreen(reg.points[0][0], reg.points[0][1], view);
      ctx.moveTo(p0.x, p0.y);
      for (let k = 1; k < reg.points.length; k++) {
        const pk = worldToScreen(reg.points[k][0], reg.points[k][1], view);
        ctx.lineTo(pk.x, pk.y);
      }
      ctx.closePath();

      ctx.fillStyle = isSelected ? palette.fillSelected : palette.fill;
      ctx.fill();

      if (isSelected) {
        ctx.save();
        ctx.shadowColor = palette.stroke;
        ctx.shadowBlur = 14 + Math.sin(pulseTimer * 3) * 4;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.restore();
      }

      ctx.strokeStyle = isSelected ? '#ffffff' : palette.stroke;
      ctx.lineWidth = isSelected ? 2 : 1.5;
      ctx.globalAlpha = reg.stale ? 0.45 : isSelected ? 0.95 : 0.72;
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (isSelected) {
        for (const [vx, vy] of reg.points) {
          const vp = worldToScreen(vx, vy, view);
          ctx.beginPath();
          ctx.arc(vp.x, vp.y, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      }
    } else {
      // Point-only fallback region
      const c = worldToScreen(reg.center.x, reg.center.y, view);
      ctx.beginPath();
      ctx.arc(c.x, c.y, isSelected ? 18 : 14, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? palette.fillSelected : palette.fill;
      ctx.fill();
      ctx.strokeStyle = isSelected ? '#ffffff' : palette.stroke;
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      ctx.stroke();
    }
  }

  // Pass 2: Draw collision-free Chinese region label pills (avoiding polygon occlusion & robot icons/pills)
  const deviceBoxes = positionedDevices.value.map(d => {
    const rp = getRenderedPose(d);
    const ds = worldToScreen(rp.x, rp.y, view);
    return { x: ds.x - 48, y: ds.y - 26, w: 96, h: 72 };
  });
  const placedRegionPills: Array<{ x: number; y: number; w: number; h: number }> = [];
  const compactFont = viewWidth.value < 440 && view.scale < 26;
  const fontSize = compactFont ? 10 : 11;
  const pillH = compactFont ? 18 : 20;
  const padX = compactFont ? 10 : 12;

  ctx.font = `bold ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`;

  for (let i = 0; i < regions.length; i++) {
    const reg = regions[i];
    const palette = getRegionStyle(reg, i);
    const isSelected = swarmState.selectedRegionId === reg.annotationId;
    const centerScreen = worldToScreen(reg.center.x, reg.center.y, view);
    const labelText = reg.stale ? `${reg.name} (过期)` : reg.name;
    const textWidth = ctx.measureText(labelText).width;
    const pillW = textWidth + padX;

    let polyScreenH = 0;
    if (reg.points && reg.points.length >= 3) {
      let minPy = Infinity;
      let maxPy = -Infinity;
      for (const [vx, vy] of reg.points) {
        const py = worldToScreen(vx, vy, view).y;
        if (py < minPy) minPy = py;
        if (py > maxPy) maxPy = py;
      }
      polyScreenH = Math.max(0, maxPy - minPy);
    }

    const minX = 8;
    const maxX = Math.max(8, viewWidth.value - pillW - 62);
    const pillX = Math.max(minX, Math.min(maxX, centerScreen.x - pillW / 2));

    const basePillY = centerScreen.y - pillH / 2;
    const minY = 96;
    const maxY = Math.max(minY, viewHeight.value - pillH - 10);
    // Keep compact target polygons unobstructed when zoomed out by anchoring pill outside polygon height first
    const outsideGap = Math.round(polyScreenH / 2 + pillH / 2 + 5);
    const yOffsets =
      polyScreenH > 0 && polyScreenH < pillH + 14
        ? [outsideGap, -outsideGap, outsideGap + 22, -(outsideGap + 22), outsideGap + 44, -(outsideGap + 44), 0]
        : [0, -24, 24, -46, 46, -68, 68];

    let chosenY = Math.max(minY, Math.min(maxY, basePillY + yOffsets[0]));
    for (const dy of yOffsets) {
      const candY = Math.max(minY, Math.min(maxY, basePillY + dy));
      const candBox = { x: pillX, y: candY, w: pillW, h: pillH };
      const hitsRegion = placedRegionPills.some(p => boxesOverlap(candBox, p));
      const hitsDevice = deviceBoxes.some(db => boxesOverlap(candBox, db));
      if (!hitsRegion && !hitsDevice) {
        chosenY = candY;
        break;
      }
      if (!hitsRegion && chosenY === Math.max(minY, Math.min(maxY, basePillY + yOffsets[0]))) {
        chosenY = candY;
      }
    }

    placedRegionPills.push({ x: pillX - 2, y: chosenY - 2, w: pillW + 4, h: pillH + 4 });

    // Subtle leader anchor when nudged away from centroid
    const pillCenterY = chosenY + pillH / 2;
    const pillCenterX = pillX + pillW / 2;
    if (Math.hypot(pillCenterX - centerScreen.x, pillCenterY - centerScreen.y) > 12) {
      ctx.beginPath();
      ctx.moveTo(centerScreen.x, centerScreen.y);
      ctx.lineTo(pillCenterX, pillCenterY);
      ctx.strokeStyle = `${palette.stroke}77`;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(centerScreen.x, centerScreen.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = palette.stroke;
      ctx.fill();
    }

    drawRoundedRectPath(ctx, pillX, chosenY, pillW, pillH, 6);
    ctx.fillStyle = isSelected ? 'rgba(15, 23, 42, 0.95)' : 'rgba(7, 11, 18, 0.86)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#ffffff' : `${palette.stroke}99`;
    ctx.lineWidth = isSelected ? 1.4 : 1;
    ctx.stroke();

    ctx.fillStyle = isSelected ? '#ffffff' : palette.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, pillCenterX, pillCenterY + 0.5);
  }
  ctx.restore();
}

function drawDeviceTrails(ctx: CanvasRenderingContext2D) {
  ctx.save();
  for (const d of positionedDevices.value) {
    if (!d.trajectory || d.trajectory.length === 0) continue;
    const accent = getDeviceAccent(d);

    ctx.beginPath();
    const first = worldToScreen(d.trajectory[0].x, d.trajectory[0].y, view);
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < d.trajectory.length; i++) {
      const pt = worldToScreen(d.trajectory[i].x, d.trajectory[i].y, view);
      ctx.lineTo(pt.x, pt.y);
    }
    const rp = getRenderedPose(d);
    const curr = worldToScreen(rp.x, rp.y, view);
    ctx.lineTo(curr.x, curr.y);

    ctx.strokeStyle = `${accent}88`;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Breadcrumb dots
    for (let i = 0; i < d.trajectory.length; i++) {
      const pt = worldToScreen(d.trajectory[i].x, d.trajectory[i].y, view);
      const alpha = 0.2 + (0.45 * (i + 1)) / d.trajectory.length;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.globalAlpha = alpha;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawTargetGoal(ctx: CanvasRenderingContext2D) {
  const g = swarmState.activeGoal;
  if (!g) return;
  const s = worldToScreen(g.x, g.y, view);

  ctx.save();

  // Connecting dashed line from assigned or selected dog
  const targetDev =
    (g.assignedDeviceId && positionedDevices.value.find(d => d.id === g.assignedDeviceId)) ||
    (swarmState.selectedDeviceId &&
      positionedDevices.value.find(d => d.id === swarmState.selectedDeviceId));

  if (targetDev && targetDev.pose) {
    const rp = getRenderedPose(targetDev);
    const ds = worldToScreen(rp.x, rp.y, view);
    ctx.beginPath();
    ctx.moveTo(ds.x, ds.y);
    ctx.lineTo(s.x, s.y);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Animated pulse beacon
  const pulseR = 14 + Math.sin(pulseTimer * 3) * 5;
  ctx.beginPath();
  ctx.arc(s.x, s.y, pulseR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#38bdf8';
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const label = `🚩 ${g.label || '目标点'}`;
  ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const tw = ctx.measureText(label).width;
  const pillW = tw + 12;
  const pillH = 20;
  const rightCandidate = s.x + 10;
  const pillX =
    rightCandidate + pillW <= viewWidth.value - 8
      ? rightCandidate
      : Math.max(8, s.x - 10 - pillW);
  const pillY = Math.max(60, Math.min(viewHeight.value - pillH - 8, s.y - 22));

  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 6);
  ctx.fillStyle = 'rgba(12, 74, 110, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, pillX + 6, pillY + pillH / 2 + 0.5);

  ctx.restore();
}

function drawPositionedDevices(ctx: CanvasRenderingContext2D) {
  const devs = positionedDevices.value;
  if (devs.length === 0) return;

  const placedPills: Array<{ x: number; y: number; w: number; h: number }> = [];

  for (const d of devs) {
    const pose = getRenderedPose(d);
    const s = worldToScreen(pose.x, pose.y, view);
    const isSelected = d.id === swarmState.selectedDeviceId;
    const isFollowed = d.id === swarmState.followDeviceId;
    const accent = getDeviceAccent(d);
    const statusColor =
      d.status === 'ONLINE'
        ? '#10b981'
        : d.status === 'BUSY'
          ? '#38bdf8'
          : d.status === 'ESTOP'
            ? '#ef4444'
            : '#64748b';

    ctx.save();
    ctx.translate(s.x, s.y);

    // Selection or Follow highlight ring
    if (isSelected || isFollowed) {
      const r = 24 + Math.sin(pulseTimer * 4) * 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = isFollowed ? '#10b981' : '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Glowing status ring
    ctx.save();
    ctx.shadowColor = statusColor;
    ctx.shadowBlur = d.status === 'ONLINE' || d.status === 'BUSY' ? 14 : 4;
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.strokeStyle = statusColor;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.restore();

    // Rotate to heading yaw (world +Y is up -> canvas -theta)
    ctx.rotate(-pose.theta);

    // Directional heading wedge / sensor cone
    const coneGrad = ctx.createRadialGradient(4, 0, 2, 10, 0, 42);
    coneGrad.addColorStop(0, `${accent}55`);
    coneGrad.addColorStop(1, `${accent}00`);
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 42, -0.44, 0.44);
    ctx.closePath();
    ctx.fill();

    if (d.kind === 'legged_dog') {
      // Quadruped paws
      ctx.fillStyle = accent;
      ctx.fillRect(6, -11, 5, 3.5);
      ctx.fillRect(6, 7.5, 5, 3.5);
      ctx.fillRect(-11, -11, 5, 3.5);
      ctx.fillRect(-11, 7.5, 5, 3.5);

      // Robot chassis rounded box
      drawRoundedRectPath(ctx, -12, -7.5, 24, 15, 5);
      ctx.fillStyle = d.status === 'ESTOP' ? '#dc2626' : '#0f172a';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Glowing directional arrow / chevron
      ctx.beginPath();
      ctx.moveTo(4, -4.5);
      ctx.lineTo(13, 0);
      ctx.lineTo(4, 4.5);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else if (d.kind === 'wheeled_agv') {
      drawRoundedRectPath(ctx, -14, -10, 28, 20, 4);
      ctx.fillStyle = '#1e1b4b';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(5, -5);
      ctx.lineTo(15, 0);
      ctx.lineTo(5, 5);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(6, -4);
      ctx.lineTo(14, 0);
      ctx.lineTo(6, 4);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    ctx.restore();

    // Crisp device label pill (`dog1 ⚡58% 🏃`)
    const shortName = shortDeviceLabel(d);
    const batStr = d.batteryPercent !== undefined ? ` ⚡${d.batteryPercent}%` : '';
    const postBadge = d.posture ? ` ${getPostureBadge(d.posture).icon}` : '';
    const pillText = `${shortName}${batStr}${postBadge}`;

    ctx.save();
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    const textW = ctx.measureText(pillText).width;
    const pillW = textW + 14;
    const pillH = 22;
    const minPillX = 8;
    const maxPillX = Math.max(minPillX, viewWidth.value - 62 - pillW);
    const pillX = Math.max(minPillX, Math.min(maxPillX, s.x - pillW / 2));

    const minPillY = 104;
    const maxPillY = Math.max(minPillY, viewHeight.value - pillH - 10);
    const yCandidates = [
      s.y + 22,
      s.y - 22 - pillH,
      s.y + 46,
      s.y - 46 - pillH,
    ].map(y => Math.max(minPillY, Math.min(maxPillY, y)));

    let pillY = yCandidates[0];
    for (const candY of yCandidates) {
      const hits = placedPills.some(
        prev =>
          pillX < prev.x + prev.w + 4 &&
          pillX + pillW + 4 > prev.x &&
          candY < prev.y + prev.h + 4 &&
          candY + pillH + 4 > prev.y
      );
      if (!hits) {
        pillY = candY;
        break;
      }
    }
    placedPills.push({ x: pillX, y: pillY, w: pillW, h: pillH });

    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 7);
    ctx.fillStyle = isSelected ? 'rgba(14, 116, 144, 0.94)' : 'rgba(9, 14, 24, 0.90)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#ffffff' : accent;
    ctx.lineWidth = isSelected ? 1.6 : 1.2;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
    ctx.restore();
  }
}

// ---------------- LIFECYCLE & WATCHERS ----------------

function updateCanvasMetrics() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (w <= 0 || h <= 0) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 3.5);
  const targetW = Math.round(w * dpr);
  const targetH = Math.round(h * dpr);

  viewWidth.value = w;
  viewHeight.value = h;
  currentDpr = dpr;

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  if (!hasInitializedView) {
    fitMapToViewport(false);
  }
}

watch(
  () => swarmState.modeType,
  () => {
    poseGlides.clear();
  }
);

// Auto-fit when mode, mapId, cluster floorplan, or first data changes
watch(
  () => [
    swarmState.modeType,
    swarmState.sharedMap.mapId,
    swarmState.sceneRegions.length > 0,
    positionedDevices.value.length > 0,
    activeFloorplan.value?.contentDigest || '',
    floorplanTextureTick.value
  ],
  ([mode, mapId, hasReg, hasDev, digest, texTick]) => {
    const sig = `${mode}:${mapId}:${hasReg}:${hasDev}:${digest}:${texTick}`;
    if (sig !== lastAutoFitSignature) {
      lastAutoFitSignature = sig;
      nextTick(() => {
        updateCanvasMetrics();
        fitMapToViewport(false);
      });
    }
  }
);

// When returning to Map tab (e.g. from Chat via focusMapOnRegion / focusMapOnDevice)
watch(
  () => swarmState.activeTab,
  tab => {
    if (tab === 'map') {
      nextTick(() => {
        updateCanvasMetrics();
        if (swarmState.selectedRegionId && !swarmState.followDeviceId) {
          const reg = swarmState.sceneRegions.find(
            r => r.annotationId === swarmState.selectedRegionId
          );
          if (reg) panToWorldPoint(reg.center.x, reg.center.y);
        }
      });
    }
  }
);

// When selectedRegionId changes programmatically while on Map tab (e.g. focusMapOnRegion)
watch(
  () => swarmState.selectedRegionId,
  newId => {
    if (newId && swarmState.activeTab === 'map' && !swarmState.followDeviceId) {
      const reg = swarmState.sceneRegions.find(r => r.annotationId === newId);
      if (reg) {
        nextTick(() => panToWorldPoint(reg.center.x, reg.center.y));
      }
    }
  }
);

onMounted(() => {
  updateCanvasMetrics();

  if (typeof ResizeObserver !== 'undefined' && containerRef.value) {
    resizeObserver = new ResizeObserver(() => {
      updateCanvasMetrics();
    });
    resizeObserver.observe(containerRef.value);
  }
  window.addEventListener('resize', updateCanvasMetrics);

  clockTimer = window.setInterval(() => {
    nowTickMs.value = Date.now();
  }, 1000);

  animFrameId = requestAnimationFrame(render);
});

onUnmounted(() => {
  window.removeEventListener('resize', updateCanvasMetrics);
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  if (clockTimer !== null) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
  if (animFrameId !== null) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
});
</script>
