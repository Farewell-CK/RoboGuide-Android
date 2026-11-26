<template>
  <div class="p-4 space-y-3 pb-24 overflow-y-auto h-full select-none">
    <!-- Filter Pills -->
    <div v-if="swarmState.devices.length > 0" class="flex items-center space-x-1.5 overflow-x-auto no-scrollbar pb-1 text-xs">
      <button 
        v-for="cat in visibleCategories" 
        :key="cat.key"
        @click="selectedCategory = cat.key"
        :class="[
          'px-3 py-1.5 rounded-full font-medium transition whitespace-nowrap',
          selectedCategory === cat.key 
            ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30' 
            : 'bg-slate-900 border border-slate-800 text-slate-400 active:bg-slate-800'
        ]"
      >
        {{ formatCategoryPill(cat) }}
      </button>
    </div>

    <!-- Helpful Onboarding Card when Phone Node is Not Enabled Yet -->
    <div
      v-if="selectedCategory === 'human_terminal' && filteredDevices.length === 0"
      class="bg-slate-900/95 border border-sky-500/35 rounded-2xl p-4 space-y-2.5 shadow-lg"
    >
      <div class="text-sm font-bold text-white">📱 本机尚未接入为协同节点</div>
      <p class="text-xs text-slate-300 leading-relaxed">
        当前手机以操作员身份连接中枢（支持实时地图、查看状态与派发任务）；如需让手机作为协同节点接收现场拍照/核验任务，请先在配网设置中开启「手机协同节点 (gRPC :50051)」并导入节点证书。
      </p>
      <button
        type="button"
        @click="openPhoneNodeSettings"
        class="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-[0.99] text-white text-xs font-bold transition shadow"
      >
        ⚙️ 前往配网开启手机节点
      </button>
    </div>

    <!-- Device Cards Grid -->
    <div class="space-y-3">
      <div 
        v-for="dev in filteredDevices" 
        :key="dev.id"
        @click="$emit('select-device', dev.id)"
        class="bg-slate-900/95 border border-slate-800/90 rounded-2xl p-3.5 pl-4 transition relative overflow-hidden shadow-lg cursor-pointer active:border-blue-500/60"
      >
        <!-- Left color stripe by kind -->
        <div :class="['absolute left-0 top-0 bottom-0 w-1', getDeviceColor(dev.kind)]"></div>

        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center space-x-2.5 min-w-0">
            <span class="text-2xl flex-shrink-0">{{ getDeviceIcon(dev.kind) }}</span>
            <div class="min-w-0">
              <div class="flex items-center space-x-2">
                <h3 class="font-bold text-sm text-slate-100 truncate">{{ formatCardTitle(dev) }}</h3>
                <span v-if="dev.roleTag" class="text-[9.5px] bg-blue-500/15 text-blue-300 border border-blue-500/30 px-1.5 py-0.5 rounded-md font-mono flex-shrink-0">
                  {{ dev.roleTag }}
                </span>
              </div>
              <p v-if="formatNodeSubtitle(dev)" class="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                {{ formatNodeSubtitle(dev) }}
              </p>
            </div>
          </div>

          <!-- Status & Battery -->
          <div class="flex flex-col items-end space-y-1 flex-shrink-0">
            <span :class="['text-[10.5px] font-bold px-2.5 py-0.5 rounded-full border', getStatusBadge(dev.status)]">
              {{ formatDeviceStatusZh(dev.status) }}
            </span>
            <div v-if="dev.batteryPercent !== undefined" class="text-[11px] font-mono font-bold text-emerald-300">
              ⚡ {{ dev.batteryPercent }}%
            </div>
          </div>
        </div>

        <!-- Coordinates, Map & Posture Summary -->
        <div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 font-mono bg-slate-950/70 border border-slate-800/70 px-3 py-2 rounded-xl">
          <span v-if="dev.posture" class="text-sky-300 font-bold">姿态: {{ formatPostureZh(dev.posture).label }}</span>
          <span v-if="dev.mapId" class="text-indigo-300 truncate">地图: {{ dev.mapId }}</span>
          <span v-if="dev.pose && dev.pose.x !== undefined" class="text-slate-200">
            ({{ dev.pose.x.toFixed(2) }}, {{ dev.pose.y.toFixed(2) }}) · {{ ((dev.pose.theta * 180) / Math.PI).toFixed(0) }}°
          </span>
          <span v-else class="text-slate-400">
            {{
              isMobileRobotDevice(dev)
                ? '定位待上报'
                : dev.kind === 'human_terminal'
                  ? '协同终端（无需地图定位）'
                  : '中枢算力节点（无需定位）'
            }}
          </span>
          <span v-if="dev.capabilities.length > 0" class="text-[10px] text-slate-400 ml-auto">
            {{ dev.capabilities.filter(c => c.available).length }}/{{ dev.capabilities.length }} 项能力就绪
          </span>
        </div>

        <!-- Quick Action Toolbar -->
        <div class="mt-2.5 pt-2.5 border-t border-slate-800/80 flex items-center justify-end gap-2">
          <button 
            v-if="isMobileRobotDevice(dev) || hasFinitePose(dev)"
            @click.stop="toggleFollow(dev.id)"
            title="开启后，地图画面会自动居中跟随该设备位置，不控制狗的姿态或云台"
            :class="[
              'min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center space-x-1.5 active:scale-95',
              swarmState.followDeviceId === dev.id 
                ? 'bg-emerald-600 border-emerald-400 text-white' 
                : 'bg-slate-800 border-slate-700 active:bg-slate-700 text-slate-200'
            ]"
          >
            <span>🎯</span>
            <span>{{ swarmState.followDeviceId === dev.id ? '取消跟随' : '画面跟随' }}</span>
          </button>

          <button 
            v-if="deviceSupportsCameraView(dev)"
            @click.stop="openFpv(dev.id)"
            class="min-h-[40px] px-3 py-1.5 bg-slate-800 border border-slate-700 active:bg-slate-700 text-cyan-300 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 active:scale-95"
          >
            <span>📷</span>
            <span>{{ dev.kind === 'human_terminal' ? '本机相机' : '观测图像' }}</span>
          </button>

          <button 
            @click.stop="$emit('select-device', dev.id)"
            class="min-h-[40px] px-3.5 py-1.5 bg-blue-600 active:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow shadow-blue-500/20 flex items-center space-x-1.5 active:scale-95"
          >
            <span>📋</span>
            <span>详情</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import {
  swarmState,
  openFpvStream,
  isMobileRobotDevice,
  deviceSupportsCameraView,
  formatDeviceStatusZh,
  formatPostureZh,
  getDeviceKindEmoji
} from '../services/telemetryService';
import type { DeviceKind, DeviceTelemetry } from '../types/swarm';

defineEmits(['select-device']);

const selectedCategory = ref<string>('all');

const categories = [
  { key: 'all', label: '全部节点' },
  { key: 'legged_dog', label: '🐕 机器狗' },
  { key: 'fixed_camera', label: '🖥️ 算力/融合' },
  { key: 'human_terminal', label: '📱 手机节点' },
];

function toggleFollow(id: string) {
  if (swarmState.followDeviceId === id) {
    swarmState.followDeviceId = null;
  } else {
    swarmState.followDeviceId = id;
    swarmState.selectedDeviceId = id;
  }
}

function openFpv(id: string) {
  openFpvStream(id);
}

function getCategoryCount(key: string) {
  if (key === 'all') return swarmState.devices.length;
  return swarmState.devices.filter(d => d.kind === key).length;
}

const visibleCategories = computed(() =>
  categories.filter(cat => cat.key !== 'fixed_camera' || getCategoryCount('fixed_camera') > 0)
);

function formatCategoryPill(cat: { key: string; label: string }) {
  const count = getCategoryCount(cat.key);
  if (cat.key === 'human_terminal' && count === 0) {
    return `${cat.label} (未接入)`;
  }
  return `${cat.label} (${count})`;
}

function openPhoneNodeSettings() {
  swarmState.showDeviceDrawer = false;
  swarmState.showEnvSettings = true;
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

function formatCardTitle(dev: DeviceTelemetry): string {
  if (dev.kind === 'human_terminal') return '手机协同节点';
  return dev.name;
}

function formatNodeSubtitle(dev: DeviceTelemetry): string {
  const parts: string[] = [];
  if (formatCardTitle(dev) !== dev.id) parts.push(dev.id);
  const ep = dev.tailscaleIp || dev.ip || '';
  if (ep && ep !== 'N/A') parts.push(ep);
  return parts.join(' · ');
}

const filteredDevices = computed(() => {
  if (selectedCategory.value === 'all') {
    return swarmState.devices;
  }
  return swarmState.devices.filter(d => d.kind === selectedCategory.value);
});

function getDeviceIcon(kind: DeviceKind) {
  return getDeviceKindEmoji(kind);
}

function getDeviceColor(kind: DeviceKind) {
  switch (kind) {
    case 'legged_dog': return 'bg-cyan-500';
    case 'wheeled_agv': return 'bg-purple-500';
    case 'manipulator': return 'bg-amber-500';
    case 'fixed_camera': return 'bg-blue-500';
    case 'human_terminal': return 'bg-emerald-500';
    default: return 'bg-slate-500';
  }
}

function getStatusBadge(status: string) {
  switch (status) {
    case 'ONLINE': return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
    case 'BUSY': return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
    case 'IDLE': return 'bg-amber-500/20 text-amber-400 border-amber-500/30';
    case 'ESTOP': return 'bg-red-500/20 text-red-400 border-red-500/30';
    case 'OFFLINE': default: return 'bg-slate-800 text-slate-500 border-slate-700';
  }
}
</script>
