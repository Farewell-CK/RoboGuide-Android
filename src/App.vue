<template>
  <div class="flex flex-col h-dvh w-screen bg-[#080c14] overflow-hidden font-sans text-slate-100">
    <!-- Top Header Bar -->
    <HeaderBar
      @trigger-estop="triggerEmergencyStop"
      @toggle-devices="swarmState.showDeviceDrawer = !swarmState.showDeviceDrawer"
    />

    <!-- Main 2-Tab Mobile Workspace (v-show preserves map camera & chat scroll state) -->
    <main class="flex-1 min-h-0 relative overflow-hidden">
      <!-- Tab 1: Shared Live Map -->
      <div
        v-show="swarmState.activeTab === 'map'"
        class="w-full h-full"
        :aria-hidden="swarmState.activeTab !== 'map'"
      >
        <SpatialCanvas
          @open-device="openDeviceDetail"
          @navigate-to-chat="setActiveTab('chat')"
        />
      </div>

      <!-- Tab 2: Conversational Mission Commander -->
      <div
        v-show="swarmState.activeTab === 'chat'"
        class="w-full h-full"
        :aria-hidden="swarmState.activeTab !== 'chat'"
      >
        <MissionCommander @select-device="openDeviceDetail" />
      </div>
    </main>

    <!-- Bottom 2-Tab Navigation Bar -->
    <nav
      aria-label="主工作区切换"
      class="rg-bottom-nav bg-slate-950/95 backdrop-blur-xl border-t border-slate-800/90 px-3 pt-1.5 pb-safe-bottom flex-shrink-0 z-30 select-none shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
    >
      <div class="grid grid-cols-2 gap-2 max-w-lg mx-auto">
        <button
          type="button"
          :aria-current="swarmState.activeTab === 'map' ? 'page' : undefined"
          @click="setActiveTab('map')"
          :class="[
            'min-h-[46px] px-3 py-1.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition active:scale-[0.98]',
            swarmState.activeTab === 'map'
              ? 'bg-blue-600/25 border-blue-400/60 text-white shadow-md shadow-blue-950/50'
              : 'bg-slate-900/70 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          ]"
        >
          <span class="text-base leading-none" aria-hidden="true">🗺️</span>
          <span>实时地图</span>
          <span
            v-if="swarmState.devices.length > 0"
            :class="[
              'text-[10px] font-mono px-1.5 py-0.5 rounded-full border leading-none',
              swarmState.activeTab === 'map'
                ? 'bg-blue-500/25 border-blue-400/40 text-blue-100'
                : 'bg-slate-800 border-slate-700 text-slate-300'
            ]"
          >
            {{ deviceCountBadge }}
          </span>
        </button>

        <button
          type="button"
          :aria-current="swarmState.activeTab === 'chat' ? 'page' : undefined"
          @click="setActiveTab('chat')"
          :class="[
            'min-h-[46px] px-3 py-1.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition active:scale-[0.98]',
            swarmState.activeTab === 'chat'
              ? 'bg-indigo-600/25 border-indigo-400/60 text-white shadow-md shadow-indigo-950/50'
              : 'bg-slate-900/70 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          ]"
        >
          <span class="text-base leading-none" aria-hidden="true">💬</span>
          <span>对话指挥</span>
          <span
            v-if="pendingDraftCount > 0"
            class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/50 text-amber-200 leading-none"
          >
            {{ pendingDraftCount }}
          </span>
        </button>
      </div>
    </nav>

    <!-- Native Top-Layer Device & Topology Drawer -->
    <dialog
      ref="drawerDialogRef"
      closedby="any"
      aria-labelledby="device-drawer-title"
      class="rg-dialog m-auto mb-0 sm:m-auto w-full max-w-lg h-[82dvh] rounded-t-2xl sm:rounded-2xl bg-slate-950 border-t sm:border border-slate-800 overflow-hidden shadow-2xl text-slate-100 animate-slide-up"
      @close="onDrawerNativeClose"
      @pointerdown="onDrawerPointerDown"
      @pointerup="onDrawerPointerUp"
    >
      <div class="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-900/90 flex-shrink-0">
        <div class="flex items-center space-x-2.5 min-w-0">
          <span class="text-base flex-shrink-0" aria-hidden="true">🐕</span>
          <div class="min-w-0">
            <h2 id="device-drawer-title" class="text-xs font-bold text-white truncate">
              在线节点与实时状态
            </h2>
            <p class="text-[10.5px] text-slate-400 font-mono truncate">
              点击设备卡片查看节点上报状态、位置与能力契约（只读观测）
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭设备抽屉"
          @click="closeDeviceDrawer"
          class="w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white flex items-center justify-center text-sm flex-shrink-0 transition"
        >
          ✕
        </button>
      </div>
      <div class="flex-1 min-h-0 overflow-y-auto">
        <DeviceMesh @select-device="openDeviceDetail" />
      </div>
    </dialog>

    <!-- Environment & PKI Settings Modal -->
    <EnvSettingsModal
      v-if="swarmState.showEnvSettings"
      @close="swarmState.showEnvSettings = false"
    />

    <!-- FPV Live Video Modal -->
    <FpvVideoModal
      v-if="swarmState.showFpvModal"
      :device-id="swarmState.fpvDeviceId"
      @close="closeFpvModal"
      @open-detail="openDeviceDetailFromFpv"
    />

    <!-- Fullscreen Emergency Stop & Active Mission Cancellation Modal -->
    <EStopModal />

    <!-- Global Human-in-the-Loop Collaborative Task Modal -->
    <HumanTaskModal />

    <!-- Device Details Modal -->
    <DeviceDetailModal
      :device-id="selectedDeviceId"
      @close="selectedDeviceId = null"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import HeaderBar from './components/HeaderBar.vue';
import SpatialCanvas from './components/SpatialCanvas.vue';
import DeviceMesh from './components/DeviceMesh.vue';
import MissionCommander from './components/MissionCommander.vue';
import EnvSettingsModal from './components/EnvSettingsModal.vue';
import FpvVideoModal from './components/FpvVideoModal.vue';
import EStopModal from './components/EStopModal.vue';
import HumanTaskModal from './components/HumanTaskModal.vue';
import DeviceDetailModal from './components/DeviceDetailModal.vue';
import {
  swarmState,
  startTelemetryPolling,
  triggerEmergencyStop,
  closeFpvModal,
  setActiveTab
} from './services/telemetryService';

const selectedDeviceId = ref<string | null>(null);
const drawerDialogRef = ref<HTMLDialogElement | null>(null);
let drawerPressedOutside = false;

const STALE_PENDING_MS = 12 * 60 * 60 * 1000;

const onlineDeviceCount = computed(() =>
  swarmState.devices.filter(d => d.status !== 'OFFLINE').length
);

const deviceCountBadge = computed(() => {
  const total = swarmState.devices.length;
  if (total === 0 || onlineDeviceCount.value === total) {
    return String(onlineDeviceCount.value);
  }
  return `${onlineDeviceCount.value}/${total}`;
});

const pendingDraftCount = computed(() => {
  const now = Date.now();
  return swarmState.missionRequests.filter(r => {
    if (!['NeedsClarification', 'AwaitingExecution', 'AwaitingApproval', 'Drafted'].includes(r.lifecycle)) {
      return false;
    }
    const ts = r.updated_at_ms || r.created_at_ms || 0;
    return ts <= 0 || now - ts <= STALE_PENDING_MS;
  }).length;
});

function isOutsideRect(e: PointerEvent, el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

function onDrawerPointerDown(e: PointerEvent) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const el = drawerDialogRef.value;
  drawerPressedOutside = el ? isOutsideRect(e, el) : false;
}

function onDrawerPointerUp(e: PointerEvent) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const el = drawerDialogRef.value;
  if (drawerPressedOutside && el && isOutsideRect(e, el)) {
    closeDeviceDrawer();
  }
  drawerPressedOutside = false;
}

function onDrawerNativeClose() {
  const el = drawerDialogRef.value;
  if (el) el.returnValue = '';
  swarmState.showDeviceDrawer = false;
}

function closeDeviceDrawer() {
  const el = drawerDialogRef.value;
  if (el && el.open && typeof el.close === 'function') {
    el.close();
  } else {
    swarmState.showDeviceDrawer = false;
  }
}

watch(
  () => swarmState.showDeviceDrawer,
  (shouldOpen) => {
    const el = drawerDialogRef.value;
    if (!el) return;
    if (shouldOpen) {
      if (typeof el.showModal === 'function') {
        if (!el.open) el.showModal();
      } else {
        el.setAttribute('open', '');
      }
    } else if (el.open) {
      if (typeof el.close === 'function') {
        el.close();
      } else {
        el.removeAttribute('open');
      }
    }
  },
  { immediate: true, flush: 'post' }
);

function openDeviceDetail(id: string) {
  closeDeviceDrawer();
  selectedDeviceId.value = id;
}

function openDeviceDetailFromFpv(id: string) {
  closeFpvModal();
  selectedDeviceId.value = id;
}

function handleHardwareEstop() {
  triggerEmergencyStop();
}

onMounted(() => {
  startTelemetryPolling();
  window.addEventListener('hardware-estop', handleHardwareEstop);
});

onUnmounted(() => {
  window.removeEventListener('hardware-estop', handleHardwareEstop);
});
</script>
