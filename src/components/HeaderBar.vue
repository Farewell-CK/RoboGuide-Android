<template>
  <header class="bg-slate-950/95 backdrop-blur-xl border-b border-slate-800/80 pt-safe-top px-3 pb-2.5 sticky top-0 z-30 select-none shadow-md">
    <div class="flex items-center justify-between gap-2">
      <!-- Left: App Identity & Hub Connection Status -->
      <button
        type="button"
        @click="swarmState.showEnvSettings = true"
        class="flex items-center space-x-2.5 min-w-0 flex-1 text-left rounded-xl py-1 pr-1.5 min-h-[44px] hover:bg-slate-900/60 active:opacity-80 transition"
        aria-label="RoboGuide 状态与中枢配网设置"
      >
        <div
          class="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-500 flex items-center justify-center shadow-md shadow-blue-500/25 flex-shrink-0"
        >
          <span class="text-sm" aria-hidden="true">🤖</span>
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center space-x-1.5">
            <h1 class="font-extrabold text-[15px] tracking-tight text-white whitespace-nowrap leading-tight">
              RoboGuide
            </h1>
            <span
              v-if="swarmState.modeType === 'DEMO'"
              class="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 flex-shrink-0 leading-none"
            >
              DEMO
            </span>
          </div>
          <div class="text-[11px] text-slate-300 font-mono flex items-center space-x-1.5 min-w-0 mt-0.5">
            <span
              :class="[
                'w-2 h-2 rounded-full flex-shrink-0',
                swarmState.modeType === 'DEMO'
                  ? 'bg-amber-400'
                  : (swarmState.controllerOnline ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400')
              ]"
              aria-hidden="true"
            ></span>
            <span class="truncate">{{ clientStatusText }}</span>
          </div>
        </div>
      </button>

      <!-- Right: Pending Human Task Bell (when active) + Action Buttons -->
      <div class="flex items-center space-x-1.5 flex-shrink-0">
        <!-- Minimized Human Task Notification -->
        <button
          v-if="swarmState.pendingHumanTasks.length > 0"
          type="button"
          @click="openHumanTaskModal()"
          class="bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-xs font-mono font-bold text-amber-200 flex items-center justify-center space-x-1 animate-pulse active:scale-95 transition whitespace-nowrap"
          aria-label="查看待处理人机协同任务"
        >
          <span aria-hidden="true">🔔</span>
          <span>{{ swarmState.pendingHumanTasks.length }}</span>
        </button>

        <!-- Online Nodes Drawer Trigger -->
        <button
          type="button"
          @click="$emit('toggle-devices')"
          class="bg-slate-900 hover:bg-slate-800 border border-slate-700/80 min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-xs font-mono flex items-center justify-center space-x-1 active:scale-95 transition whitespace-nowrap text-slate-100"
        >
          <span aria-hidden="true">🐕</span>
          <span class="font-bold">{{ deviceCountBadge }}</span>
          <span class="sr-only">{{ onlineDeviceCount }} 台在线设备（共 {{ swarmState.devices.length }} 台），点击查看设备列表</span>
        </button>

        <!-- Connection Settings Button -->
        <button
          type="button"
          @click="swarmState.showEnvSettings = true"
          class="bg-slate-900 hover:bg-slate-800 border border-slate-700/80 min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-sm font-bold text-slate-100 flex items-center justify-center active:scale-95 transition"
          aria-label="中枢配网与证书设置"
        >
          <span aria-hidden="true">⚙️</span>
        </button>

        <!-- Emergency Stop / Cancel All Button -->
        <button
          type="button"
          @click="$emit('trigger-estop')"
          class="bg-red-500/20 hover:bg-red-500/30 active:bg-red-600 border border-red-500/45 text-red-100 active:text-white min-h-[44px] px-3 rounded-xl text-xs font-bold transition flex items-center justify-center space-x-1.5 shadow-sm active:scale-95 whitespace-nowrap"
        >
          <span class="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" aria-hidden="true"></span>
          <span>急停</span>
          <span class="sr-only">，紧急停止与取消活跃任务</span>
        </button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { openHumanTaskModal, swarmState } from '../services/telemetryService';

defineEmits(['trigger-estop', 'toggle-devices']);

const endpointHost = computed(() => {
  try {
    const u = new URL(swarmState.controllerEndpoint);
    return u.hostname;
  } catch {
    return swarmState.controllerEndpoint.replace(/^https?:\/\//, '').split(':')[0] || '192.168.20.113';
  }
});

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

const clientStatusText = computed(() => {
  if (swarmState.modeType === 'DEMO') {
    return 'DEMO · 本地地图演示';
  }
  if (swarmState.controllerOnline) {
    return `已连 ${endpointHost.value}`;
  }
  return '未连中枢';
});
</script>
