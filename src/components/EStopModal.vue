<template>
  <dialog
    v-if="swarmState.eStopTriggered"
    ref="dialogRef"
    closedby="any"
    aria-labelledby="estop-dialog-title"
    class="rg-dialog rg-dialog-estop m-auto w-[calc(100%-2rem)] max-w-sm max-h-[90dvh] rounded-2xl bg-slate-950/95 border border-red-500/50 shadow-2xl overflow-y-auto text-slate-100 select-none animate-fade-in"
    @close="onNativeClose"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
  >
    <div class="relative p-5 flex flex-col items-center text-center">
      <!-- Top-right Close Button -->
      <button
        type="button"
        aria-label="关闭急停弹窗"
        @click="dismissAlert"
        class="absolute top-3 right-3 w-11 h-11 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center text-sm font-bold active:scale-95 transition"
      >
        ✕
      </button>

      <!-- Warning Icon -->
      <div class="w-16 h-16 rounded-full bg-red-600/25 border-2 border-red-500 flex items-center justify-center mb-3 mt-1">
        <span class="text-3xl" aria-hidden="true">🛑</span>
      </div>

      <!-- Mode conditional display -->
      <template v-if="swarmState.modeType === 'DEMO'">
        <span class="text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/35 px-2.5 py-0.5 rounded-full uppercase mb-2">
          DEMO SIMULATION 任务安全中断演练
        </span>
        <h2 id="estop-dialog-title" class="text-lg font-black text-white tracking-wide">
          仿真任务急停安全演练
        </h2>
        <p class="text-xs text-red-200 mt-2 max-w-xs font-mono leading-relaxed">
          [离线演示] 已暂停演示中的高层导航任务推进。点击下方按钮或按 Esc 即可恢复演示（底层运动平衡由节点自主管理）。
        </p>

        <button
          type="button"
          autofocus
          @click="dismissAlert"
          class="mt-5 w-full min-h-[44px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 border-2 border-emerald-500/60 text-emerald-200 font-bold rounded-xl shadow-xl active:bg-emerald-600 active:text-white transition text-xs"
        >
          恢复仿真演示 (DEMO RESET)
        </button>
      </template>

      <template v-else>
        <span class="text-[10px] font-mono font-bold bg-red-500/20 text-red-300 border border-red-500/35 px-2.5 py-0.5 rounded-full uppercase mb-2">
          REAL MODE 高层任务中断与安全警示
        </span>
        <h2 id="estop-dialog-title" class="text-lg font-black text-white tracking-wide">
          高层任务中断与硬件安全警示
        </h2>
        <div class="bg-black/60 border border-red-500/40 rounded-xl p-3.5 mt-3 w-full text-left space-y-2 text-xs font-mono text-red-100">
          <p class="text-amber-300 font-bold">
            ⚠️ 注意：手机端未接通硬件级 E-Stop 继电器，且不直接操控单机电机、步态或底层姿态。
          </p>
          <p class="text-slate-200 text-[11px] leading-relaxed">
            本面板仅向 RoboGuide Controller 发送高层 Mission 取消请求并提示现场安全风险，不能单方面宣称已刹停真机。
            如现场发生危险，请立即按下机器狗本体物理急停按钮或机载遥控器安全开关！
          </p>
          <p class="text-slate-400 text-[10.5px]">
            安全占用解除权归属 RoboGuide 后端对账仲裁，手机端不具备直接解除权限。
          </p>
        </div>

        <div v-if="cancelSummary" class="mt-3 w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-emerald-300 text-left">
          {{ cancelSummary }}
        </div>

        <div class="mt-4 flex flex-col gap-2 w-full">
          <button
            type="button"
            @click="cancelAllActiveMissions"
            :disabled="isCancellingAll"
            class="w-full min-h-[44px] py-2.5 px-4 bg-red-600 hover:bg-red-500 active:bg-red-700 disabled:opacity-50 border border-red-400 text-white font-bold rounded-xl text-xs shadow-lg transition"
          >
            {{ isCancellingAll ? '正在取消集群任务...' : '⚡ 立即取消集群活跃 Mission' }}
          </button>

          <button
            type="button"
            autofocus
            @click="dismissAlert"
            class="w-full min-h-[44px] py-2.5 px-4 bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-bold rounded-xl text-xs active:bg-slate-700 transition"
          >
            关闭警示弹窗 (Dismiss)
          </button>
        </div>
      </template>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { swarmState, resetEmergencyStop, cancelMission, refreshTrackedMissions, isTerminalLifecycle } from '../services/telemetryService';

const dialogRef = ref<HTMLDialogElement | null>(null);
const isCancellingAll = ref(false);
const cancelSummary = ref<string>('');
let pressedOutside = false;
let isUnmounting = false;

function openDialog() {
  const el = dialogRef.value;
  if (!el) return;
  if (typeof el.showModal === 'function') {
    if (!el.open) el.showModal();
  } else {
    el.setAttribute('open', '');
  }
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
    dismissAlert();
  }
  pressedOutside = false;
}

function onNativeClose() {
  const el = dialogRef.value;
  if (el) el.returnValue = '';
  if (!isUnmounting) {
    cancelSummary.value = '';
    resetEmergencyStop();
  }
}

function dismissAlert() {
  const el = dialogRef.value;
  if (el && el.open && typeof el.close === 'function') {
    el.close();
  } else {
    cancelSummary.value = '';
    resetEmergencyStop();
  }
}

watch(
  () => swarmState.eStopTriggered,
  async (triggered) => {
    if (triggered) {
      await nextTick();
      openDialog();
    }
  }
);

onMounted(() => {
  if (swarmState.eStopTriggered) {
    openDialog();
  }
});

onBeforeUnmount(() => {
  isUnmounting = true;
  const el = dialogRef.value;
  if (el && el.open && typeof el.close === 'function') {
    el.close();
  }
});

async function cancelAllActiveMissions() {
  isCancellingAll.value = true;
  cancelSummary.value = '';
  try {
    await refreshTrackedMissions();
    const active = swarmState.trackedMissions.filter(m => !isTerminalLifecycle(m.lifecycle));
    if (active.length === 0) {
      cancelSummary.value = '当前 Controller 无处于活跃状态的 Mission。';
      return;
    }
    let okCount = 0;
    for (const m of active) {
      const res = await cancelMission(m.id);
      if (res.ok) okCount++;
    }
    cancelSummary.value = `已向 Controller 发送 ${okCount}/${active.length} 个活跃 Mission 的取消指令。`;
  } catch (e: any) {
    cancelSummary.value = `取消异常: ${e?.message || e}`;
  } finally {
    isCancellingAll.value = false;
  }
}
</script>
