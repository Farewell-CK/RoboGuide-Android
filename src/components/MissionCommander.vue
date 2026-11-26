<template>
  <div class="flex flex-col h-full w-full overflow-hidden select-none bg-[#080c14]">

    <!-- 1. Top Live Dual-Dog Status Strip / Offline Onboarding Banner -->
    <div class="px-3 pt-2.5 pb-2 bg-slate-950/85 border-b border-slate-800/80 space-y-2 flex-shrink-0">
      <!-- Offline Onboarding Card (REAL & offline) -->
      <div
        v-if="swarmState.modeType === 'REAL' && !swarmState.controllerOnline"
        class="p-3 rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950/35 border border-amber-500/35 space-y-2.5 shadow-md"
      >
        <div class="flex items-start space-x-2.5">
          <span class="text-base mt-0.5 flex-shrink-0" aria-hidden="true">📡</span>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-bold text-amber-300">
              尚未接通 ThinkPad 中枢 ({{ endpointHost }})
            </div>
            <p class="text-[11px] text-slate-300 mt-0.5 leading-snug">
              没有连上现场电脑？可先开启本地离线演示，体验狗1与狗2共享地图位置、状态问答与任务草案流程。
            </p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            @click="enableOfflineDemoMode()"
            class="flex-1 min-w-[200px] min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs active:scale-[0.99] transition shadow"
          >
            👁️ 开启本地离线演示（体验双狗共享地图与对话）
          </button>
          <button
            type="button"
            @click="swarmState.showEnvSettings = true"
            class="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs active:scale-95 transition whitespace-nowrap"
          >
            ⚙️ 配网
          </button>
        </div>
      </div>

      <!-- Online / DEMO Dogs Horizontal Strip -->
      <div v-else class="space-y-1.5">
        <div
          v-if="swarmState.modeType === 'DEMO'"
          class="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px]"
        >
          <span class="text-amber-200 font-mono truncate">
            🧪 演示 · {{ swarmState.sharedMap.mapId }}
          </span>
          <div class="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              @click="triggerDemoHumanTask('assist')"
              class="compact-chip px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-200 font-bold text-[10.5px] active:scale-95"
            >
              🤝 模拟协同
            </button>
            <button
              type="button"
              @click="setActiveTab('map')"
              class="compact-chip px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-200 font-bold text-[10.5px] active:scale-95"
            >
              🗺️ 看地图
            </button>
            <button
              type="button"
              @click="swarmState.showEnvSettings = true"
              class="compact-chip px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 font-bold text-[10.5px] active:scale-95"
            >
              ⚙️ 连真机
            </button>
          </div>
        </div>

        <div class="flex items-stretch gap-2 overflow-x-auto no-scrollbar">
          <div
            v-for="dev in swarmState.devices"
            :key="dev.id"
            @click="$emit('select-device', dev.id)"
            :class="[
              'flex-1 min-w-[168px] p-2.5 rounded-xl bg-slate-900/95 border cursor-pointer transition flex flex-col justify-between gap-1.5',
              dev.slotLock ? 'border-amber-500/60 shadow-[0_0_0_1px_rgba(245,158,11,0.2)]' : 'border-slate-800 hover:border-slate-700'
            ]"
          >
            <div class="flex items-center justify-between gap-1.5">
              <div class="flex items-center space-x-1.5 min-w-0">
                <span class="text-sm flex-shrink-0" aria-hidden="true">{{ getDeviceKindEmoji(dev.kind) }}</span>
                <span class="font-bold text-xs text-white truncate">{{ dev.id }}</span>
              </div>
              <span
                :class="[
                  'text-[9.5px] font-mono px-1.5 py-0.5 rounded-full border flex-shrink-0 leading-none',
                  dev.status === 'ONLINE' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' :
                  dev.status === 'BUSY' ? 'bg-sky-500/15 text-sky-300 border-sky-500/35' :
                  dev.status === 'ESTOP' ? 'bg-red-500/20 text-red-300 border-red-500/40' :
                  'bg-slate-800 text-slate-300 border-slate-700'
                ]"
              >
                {{ formatDeviceStatusZh(dev.status) }}
              </span>
            </div>

            <div class="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-200">
              <span v-if="dev.batteryPercent !== undefined" class="text-emerald-400 font-bold">
                ⚡{{ dev.batteryPercent }}%
              </span>
              <span v-else-if="dev.kind === 'fixed_camera'" class="text-blue-300 text-[10.5px]">算力融合节点</span>
              <span v-else class="text-slate-400">电量未知</span>

              <span v-if="dev.posture" class="text-sky-300">
                姿态: {{ formatPostureZh(dev.posture).label }}
              </span>
              <span v-if="dev.pose" class="text-slate-300 text-[10px]">
                ({{ dev.pose.x.toFixed(1) }}, {{ dev.pose.y.toFixed(1) }})
              </span>
            </div>

            <div
              v-if="dev.slotLock"
              @click.stop
              class="rounded-lg bg-amber-950/65 border border-amber-500/45 px-2 py-1.5 space-y-1.5 text-[10.5px]"
            >
              <div class="flex items-center justify-between gap-1 text-amber-200 font-bold leading-snug">
                <span class="min-w-0 break-words">
                  <span aria-hidden="true">🔒</span> 槽位被占 ({{ dev.slotLock.lifecycle }})
                </span>
              </div>
              <div class="text-[10px] font-mono text-amber-100/85 break-all leading-tight">
                {{ dev.slotLock.resourceIds.join(', ') }} · {{ dev.slotLock.missionId.length > 20 ? `${dev.slotLock.missionId.slice(0, 20)}…` : dev.slotLock.missionId }}
              </div>
              <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                <template v-if="confirmReleaseSlotDeviceId === dev.id">
                  <button
                    type="button"
                    :disabled="releasingSlotDeviceId === dev.id"
                    :aria-label="`确认释放槽位 ${dev.id}`"
                    @click.stop="handleReleaseDeviceSlot(dev.id, dev.slotLock.missionId)"
                    class="flex-1 min-h-[44px] px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white font-bold text-[11px] active:scale-95"
                  >
                    {{ releasingSlotDeviceId === dev.id ? '释放中…' : '确认释放' }}
                  </button>
                  <button
                    type="button"
                    :aria-label="`取消释放槽位 ${dev.id}`"
                    @click.stop="confirmReleaseSlotDeviceId = null"
                    class="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                  >
                    取消
                  </button>
                </template>
                <button
                  v-else
                  type="button"
                  :disabled="releasingSlotDeviceId === dev.id"
                  :aria-label="`释放槽位 ${dev.id}`"
                  @click.stop="confirmReleaseSlotDeviceId = dev.id"
                  class="w-full min-h-[44px] px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-100 font-bold text-[11px] active:scale-95"
                >
                  <span aria-hidden="true">🧹</span> 释放槽位
                </button>
              </div>
            </div>

            <div class="flex items-center justify-between gap-1 pt-1 border-t border-slate-800/80 text-[10px] font-mono text-slate-400">
              <span class="truncate">{{ formatFreshness(computeLiveObservationAgeMs(dev, Date.now(), swarmState.modeType === 'DEMO'), dev.status) }}</span>
              <div class="flex items-center gap-1 flex-shrink-0">
                <button
                  v-if="isMobileRobotDevice(dev) || Boolean(dev.pose)"
                  type="button"
                  @click.stop="focusMapOnDevice(dev.id)"
                  class="compact-chip text-sky-300 bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 rounded font-bold active:scale-95"
                >
                  📍 地图定位
                </button>
                <button
                  v-if="dev.latestCaptureDigest"
                  type="button"
                  @click.stop="viewRemoteDogPhoto(dev.latestCaptureDigest, dev.id)"
                  class="compact-chip text-cyan-300 bg-cyan-500/15 border border-cyan-500/30 px-1.5 py-0.5 rounded font-bold active:scale-95"
                >
                  🖼️ 实拍
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 2. Middle Scrollable Stream: Chat Q&A, Draft Approvals, Active Missions & Artifacts -->
    <div ref="streamContainerRef" class="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4 scroll-smooth">

      <!-- Calm In-Flight Indicator vs. Pending Command Reconciliation Fence Banner (/observe) -->
      <div
        v-if="swarmState.pendingCommand && swarmState.pendingCommand.status === 'in_flight'"
        class="p-3 rounded-2xl bg-sky-950/55 border border-sky-500/40 text-xs animate-fade-in flex items-center gap-2.5"
      >
        <span class="w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse flex-shrink-0" aria-hidden="true"></span>
        <div class="min-w-0 flex-1">
          <div class="font-bold text-sky-200 truncate">
            ⏳ 正在等待中枢响应：{{ swarmState.pendingCommand.description }}
          </div>
          <p class="text-[11px] text-sky-100/80 mt-0.5">
            规划与授权通常需要数秒，请勿重复点击
          </p>
        </div>
      </div>

      <div
        v-else-if="swarmState.pendingCommand && swarmState.pendingCommand.status === 'pending'"
        class="p-3.5 rounded-2xl bg-amber-950/60 border border-amber-500/50 space-y-2.5 text-xs animate-fade-in"
      >
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="font-bold text-amber-300">⚠️ 上一条命令响应未确认（已开启防重发围栏）</div>
            <p class="text-[11px] text-amber-100/90 mt-0.5 font-mono break-all">
              {{ swarmState.pendingCommand.description }} · Key: {{ swarmState.pendingCommand.idempotencyKey.slice(0, 18) }}…
            </p>
            <p v-if="swarmState.pendingCommand.errorDetail" class="text-[10.5px] text-amber-200/80 mt-0.5 font-mono break-all">
              网络状态: {{ swarmState.pendingCommand.errorDetail }}
            </p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            @click="handleObservePending(false)"
            class="flex-1 min-h-[44px] py-2 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs active:scale-95"
          >
            🔍 对账查询 (/observe)
          </button>
          <button
            type="button"
            @click="handleObservePending(true)"
            class="flex-1 min-h-[44px] py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-200 font-bold text-xs active:scale-95"
          >
            🛠 恢复对账 (/reconcile)
          </button>
          <button
            type="button"
            @click="clearPendingCommandFence"
            class="min-h-[44px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 text-xs font-bold"
          >
            解除
          </button>
        </div>
      </div>

      <!-- Inline Photo Artifact Preview Card -->
      <div v-if="previewImageUri" class="bg-slate-900/95 border border-cyan-500/40 rounded-2xl p-3.5 shadow-xl space-y-2.5 animate-fade-in">
        <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
          <span class="text-xs font-bold text-cyan-300 flex items-center space-x-1.5 min-w-0">
            <span aria-hidden="true">🖼️</span>
            <span class="truncate">{{ previewImageTitle }}</span>
          </span>
          <button
            type="button"
            aria-label="关闭图像预览"
            @click="previewImageUri = null"
            class="w-11 h-11 rounded-xl bg-slate-800 text-slate-200 hover:text-white flex items-center justify-center text-xs flex-shrink-0"
          >
            ✕
          </button>
        </div>
        <img :src="previewImageUri" alt="实拍证据图像" class="w-full max-h-72 object-contain rounded-xl bg-black border border-slate-800 shadow" />
        <div class="text-[11px] font-mono text-slate-300 break-all bg-slate-950 p-2.5 rounded-xl border border-slate-800/80">
          <div>来源/摘要: {{ previewImagePath }}</div>
          <div v-if="previewImageBytes" class="text-emerald-400 mt-0.5">大小: {{ previewImageBytes }} 字节</div>
        </div>
      </div>

      <!-- Submission / Action Feedback Banner -->
      <div
        v-if="submissionFeedback"
        :role="submissionFeedback.success ? 'status' : 'alert'"
        :aria-live="submissionFeedback.success ? 'polite' : 'assertive'"
        class="p-3 rounded-2xl bg-slate-900/95 border border-slate-700/80 text-xs flex items-start justify-between gap-2 shadow animate-fade-in"
      >
        <div class="flex items-start space-x-2.5 min-w-0">
          <span class="text-base flex-shrink-0 mt-0.5" aria-hidden="true">{{ submissionFeedback.success ? '✅' : '⚠️' }}</span>
          <div class="min-w-0">
            <div :class="[submissionFeedback.success ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold']">
              {{ submissionFeedback.title || (submissionFeedback.success ? '操作已反馈' : '请求未完成') }}
            </div>
            <p class="text-slate-200 mt-0.5 break-words text-xs leading-relaxed">
              {{ submissionFeedback.message }}
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭操作提示"
          @click="submissionFeedback = null"
          class="w-11 h-11 -mr-1 -mt-1 rounded-xl text-slate-400 hover:text-white flex items-center justify-center text-xs flex-shrink-0"
        >
          ✕
        </button>
      </div>

      <!-- Warm & Inviting Empty State -->
      <div
        v-if="showWelcomeEmptyState"
        class="rounded-2xl bg-gradient-to-br from-slate-900/95 via-slate-900/90 to-indigo-950/35 border border-slate-800 p-4 space-y-3.5 shadow-lg animate-fade-in"
      >
        <div class="flex items-start space-x-3">
          <div class="w-10 h-10 rounded-2xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-xl flex-shrink-0">
            <span aria-hidden="true">🤖</span>
          </div>
          <div class="min-w-0">
            <h2 class="text-sm font-bold text-white">你好，欢迎使用 RoboGuide 对话指挥台</h2>
            <p class="text-xs text-slate-300 mt-1 leading-relaxed">
              你可以像聊天一样查询狗1、狗2的上报状态与空间位置，或用自然语言生成可预检、可审批的高层移动任务草案（底层步态与平衡由节点自主完成）。
            </p>
          </div>
        </div>

        <div class="space-y-2 pt-1">
          <div class="text-[11px] font-semibold text-slate-400">试试直接点下面一句话开始：</div>
          <button
            type="button"
            @click="triggerQuickQuestion('现在两只狗的电量、上报姿态和所在位置怎么样？')"
            class="w-full min-h-[44px] text-left px-3.5 py-2.5 rounded-xl bg-slate-950/85 hover:bg-slate-800/80 border border-sky-500/30 text-xs text-sky-100 flex items-center justify-between gap-2 active:scale-[0.99] transition"
          >
            <span>💬 “现在两只狗的电量、上报姿态和所在位置怎么样？”</span>
            <span class="text-sky-400 font-bold flex-shrink-0">提问 →</span>
          </button>
          <button
            type="button"
            @click="triggerQuickQuestion('当前地图有哪些可用的场景目标地点？')"
            class="w-full min-h-[44px] text-left px-3.5 py-2.5 rounded-xl bg-slate-950/85 hover:bg-slate-800/80 border border-indigo-500/30 text-xs text-indigo-100 flex items-center justify-between gap-2 active:scale-[0.99] transition"
          >
            <span>🗺️ “当前共享地图有哪些地点可以去？”</span>
            <span class="text-indigo-400 font-bold flex-shrink-0">查询 →</span>
          </button>
          <button
            type="button"
            @click="triggerStarterMission('让狗1前往茶水间门口查看情况')"
            class="w-full min-h-[44px] text-left px-3.5 py-2.5 rounded-xl bg-slate-950/85 hover:bg-slate-800/80 border border-emerald-500/30 text-xs text-emerald-100 flex items-center justify-between gap-2 active:scale-[0.99] transition"
          >
            <span>🚀 “让狗1前往茶水间门口查看情况”</span>
            <span class="text-emerald-400 font-bold flex-shrink-0">{{ swarmState.modeType === 'DEMO' ? '生成草案 →' : '填入 →' }}</span>
          </button>
        </div>
      </div>

      <!-- A. Grounded Conversation Stream (User Bubble + Assistant Card) -->
      <section v-if="swarmState.chatAnswers.length > 0" aria-label="对话问答记录" class="space-y-3.5">
        <div
          v-for="ans in swarmState.chatAnswers"
          :key="ans.id"
          class="space-y-2 animate-fade-in"
        >
          <!-- Right-aligned User Prompt Bubble -->
          <div class="flex justify-end">
            <div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-gradient-to-br from-blue-600 to-indigo-600 px-3.5 py-2.5 text-[13px] text-white shadow-md leading-relaxed break-words select-text">
              {{ ans.question }}
            </div>
          </div>

          <!-- Left-aligned Assistant Reply Card -->
          <div class="max-w-[95%] bg-slate-900/95 border border-sky-500/30 rounded-2xl rounded-tl-sm p-3.5 shadow-lg space-y-2.5 select-text">
            <div class="flex items-start justify-between gap-2 border-b border-slate-800/80 pb-2">
              <div class="flex items-center space-x-2 min-w-0">
                <span class="text-sm flex-shrink-0" aria-hidden="true">🤖</span>
                <h3 class="text-[13px] font-bold text-white leading-snug break-words">{{ ans.answerTitle }}</h3>
              </div>
              <button
                type="button"
                @click="removeAnswer(ans.id)"
                class="w-11 h-11 -my-2 -mr-2 rounded-xl text-slate-400 hover:text-white flex items-center justify-center text-xs flex-shrink-0"
                aria-label="移除此条问答"
              >
                ✕
              </button>
            </div>

            <ul class="space-y-1.5 text-[13px] text-slate-100 leading-relaxed">
              <li v-for="(line, idx) in ans.answerLines" :key="idx" class="break-words">{{ line }}</li>
            </ul>

            <div class="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/70">
              <span class="text-[10.5px] font-mono text-slate-400 truncate">{{ ans.evidenceMeta }}</span>
              <button
                v-if="inferTargetFromAnswer(ans)"
                type="button"
                @click="jumpToMapTarget(inferTargetFromAnswer(ans)!)"
                class="compact-chip px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-[11px] font-bold whitespace-nowrap active:scale-95 transition flex-shrink-0"
              >
                📍 地图上查看
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- B. Pending Interactive Tasks: Clarifications & Authorizations -->
      <section v-if="swarmState.missionRequests.length > 0" ref="draftSectionRef" aria-label="待确认任务" class="bg-slate-900/90 border border-indigo-500/35 rounded-2xl p-3.5 shadow-lg space-y-3">
        <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <div class="flex items-center space-x-2 min-w-0">
            <span class="text-sm flex-shrink-0" aria-hidden="true">🧠</span>
            <h2 class="text-xs font-bold text-indigo-200 truncate">
              {{
                activeMissionRequests.length > 0
                  ? `待确认任务 (${activeMissionRequests.length})`
                  : `任务指令记录 (历史 ${historicalMissionRequests.length})`
              }}
            </h2>
          </div>
          <div class="flex items-center gap-1.5 flex-shrink-0">
            <template v-if="activeMissionRequests.length > 0">
              <template v-if="confirmClearActiveDrafts">
                <button
                  type="button"
                  :disabled="isClearingActiveDrafts"
                  @click="clearAllActiveDrafts"
                  class="compact-chip text-[11px] font-bold text-white px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 active:scale-95 disabled:opacity-50"
                >
                  {{ isClearingActiveDrafts ? '清空中…' : '确认清空' }}
                </button>
                <button
                  type="button"
                  :disabled="isClearingActiveDrafts"
                  @click="confirmClearActiveDrafts = false"
                  class="compact-chip text-[11px] font-bold text-slate-200 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700"
                >
                  取消
                </button>
              </template>
              <button
                v-else
                type="button"
                @click="confirmClearActiveDrafts = true"
                class="compact-chip text-[11px] font-bold text-rose-300 hover:text-rose-200 px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 active:scale-95"
              >
                🧹 清空
              </button>
            </template>
            <button
              type="button"
              @click="refreshMissionRequests"
              class="compact-chip text-[11px] font-mono text-blue-300 hover:text-blue-200 px-2.5 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/25 active:scale-95 flex-shrink-0"
            >
              刷新 ⟳
            </button>
          </div>
        </div>

        <div
          v-if="activeMissionRequests.length === 0 && !showHistoricalDrafts"
          class="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-950/75 border border-slate-800 text-xs text-slate-400"
        >
          <span>📜 历史任务指令 ({{ historicalMissionRequests.length }})</span>
          <button
            type="button"
            @click="showHistoricalDrafts = true"
            class="compact-chip px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold active:scale-95"
          >
            查看历史指令 ({{ historicalMissionRequests.length }})
          </button>
        </div>

        <div
          v-for="r in displayedMissionRequests"
          :key="r.request_id"
          class="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800 text-xs space-y-3"
        >
          <!-- Draft Header + Status Pill -->
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0 flex-1">
              <p class="text-[13px] text-white font-bold leading-snug break-words line-clamp-3 select-text">
                {{ r.assessment?.objective || firstUserPrompt(r) || r.request_id }}
              </p>
              <p class="text-[10.5px] font-mono text-slate-400 mt-1">
                第 {{ r.draft_revision }} 版 · {{ r.request_id.slice(0, 18) }}
                <template v-if="formatMissionStartTime(r.created_at_ms || r.updated_at_ms)">
                  · 🕒 {{ formatMissionStartTime(r.created_at_ms || r.updated_at_ms) }}
                </template>
              </p>
            </div>
            <span :class="['text-[10.5px] font-bold px-2.5 py-1 rounded-full border flex-shrink-0', lifecycleClass(r.lifecycle)]">
              {{ lifecycleLabel(r.lifecycle) }}
            </span>
          </div>

          <!-- Jump to Map Action when referencing a region or robot -->
          <div v-if="inferTargetFromRequest(r)" class="flex items-center justify-between gap-2 bg-slate-900/70 border border-slate-800 rounded-xl px-2.5 py-1.5">
            <span class="text-[11px] text-slate-300 truncate">
              关联地图目标：<strong class="text-sky-300">{{ inferTargetFromRequest(r)!.label }}</strong>
            </span>
            <button
              type="button"
              @click="jumpToMapTarget(inferTargetFromRequest(r)!)"
              class="compact-chip px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-[11px] font-bold whitespace-nowrap active:scale-95 transition flex-shrink-0"
            >
              📍 地图上查看
            </button>
          </div>

          <!-- Conversation History Inside Draft (when clarified) -->
          <div v-if="r.dialogue?.length > 1" class="space-y-1.5 bg-slate-900/50 border border-slate-800/70 rounded-xl p-2.5">
            <div class="text-[10.5px] font-bold text-slate-400">对话脉络</div>
            <div
              v-for="turn in r.dialogue"
              :key="turn.turn_id"
              :class="turn.speaker === 'User' ? 'flex justify-end' : 'flex justify-start'"
            >
              <div
                :class="[
                  'max-w-[90%] px-2.5 py-1.5 rounded-xl text-[11.5px] leading-relaxed break-words',
                  turn.speaker === 'User'
                    ? 'bg-blue-600/35 border border-blue-500/40 text-blue-100 rounded-tr-sm'
                    : 'bg-slate-800/90 border border-slate-700 text-slate-200 rounded-tl-sm'
                ]"
              >
                {{ turn.content }}
              </div>
            </div>
          </div>

          <!-- Readable Planned Task List -->
          <div v-if="r.plan?.tasks?.length" class="bg-slate-900/80 border border-slate-800/90 rounded-xl p-2.5 space-y-2">
            <div class="text-[11px] text-slate-300 font-bold flex items-center justify-between">
              <span>📋 规划步骤 ({{ r.plan.tasks.length }} 项)</span>
              <span v-if="r.plan.map_id" class="font-mono text-[10px] text-indigo-300">地图 {{ r.plan.map_id }}</span>
            </div>
            <div
              v-for="(t, idx) in r.plan.tasks"
              :key="t.id || idx"
              class="flex items-start gap-2 bg-slate-950/70 border border-slate-800/80 rounded-lg p-2"
            >
              <span class="w-5 h-5 rounded-full bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 font-mono text-[10px] font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
                {{ idx + 1 }}
              </span>
              <div class="min-w-0 flex-1 space-y-0.5">
                <div class="text-xs text-slate-100 font-medium break-words">
                  {{ t.description || t.roles?.[0]?.execution?.capability_contract?.name || '执行步骤' }}
                </div>
                <div v-if="t.roles?.[0]?.node_id || t.target_region" class="flex flex-wrap gap-1.5 text-[10px] font-mono text-slate-400">
                  <span v-if="t.roles?.[0]?.node_id" class="text-cyan-300">🐕 {{ t.roles[0].node_id }}</span>
                  <span v-if="t.target_region" class="text-emerald-300">📍 {{ t.target_region }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Clarification Question & IME-Safe Reply Input -->
          <div v-if="r.lifecycle === 'NeedsClarification'" class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 space-y-2.5">
            <p class="text-amber-200 text-xs font-semibold leading-relaxed">❓ 待补充说明：{{ lastQuestion(r) }}</p>

            <!-- Quick clarification chips in DEMO mode -->
            <div v-if="swarmState.modeType === 'DEMO'" class="flex flex-wrap gap-1.5">
              <button
                v-for="chip in quickClarificationChips(r)"
                :key="chip"
                type="button"
                @click="sendQuickReply(r, chip)"
                class="compact-chip px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 text-[11px] font-bold active:scale-95"
              >
                {{ chip }}
              </button>
            </div>

            <div class="flex gap-2">
              <label :for="`clarify-input-${r.request_id}`" class="sr-only">回复澄清说明</label>
              <input
                :id="`clarify-input-${r.request_id}`"
                v-model="replyDrafts[r.request_id]"
                type="text"
                placeholder="输入补充事实或选择目标…"
                @keydown="onReplyKeydown($event, r)"
                class="flex-1 min-w-0 min-h-[44px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                :disabled="busyRequestId === r.request_id || !(replyDrafts[r.request_id] || '').trim()"
                @click="sendReply(r)"
                class="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs active:scale-95 disabled:opacity-50"
              >
                回复
              </button>
            </div>
          </div>

          <!-- Issues & Approval Reasons -->
          <div v-if="r.issues?.length" class="text-rose-200 text-[11px] bg-rose-950/45 border border-rose-800/50 p-2.5 rounded-xl break-words">
            ⚠ 审查发现问题：{{ r.issues.join('；') }}
          </div>
          <div v-if="r.approval_reasons?.length" class="text-indigo-200 text-[11px]">
            🔒 安全提示：{{ formatApprovalReason(r.approval_reasons) }}
          </div>

          <!-- Preflight /check Result Banner -->
          <div
            v-if="r.preflightCheck"
            :class="[
              'p-2.5 rounded-xl text-[11px] font-mono border',
              r.preflightCheck.planValid && r.preflightCheck.supportOk
                ? 'bg-emerald-950/45 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-950/45 border-amber-500/40 text-amber-200'
            ]"
          >
            🔍 预检结果 (rev {{ r.preflightCheck.draftRevision }}): {{ r.preflightCheck.summary }}
          </div>

          <!-- Action Buttons: /check, /execute, /approve -->
          <div
            v-if="['AwaitingExecution', 'Drafted', 'AwaitingApproval'].includes(r.lifecycle)"
            class="space-y-1.5 pt-1"
          >
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                :disabled="busyRequestId === r.request_id"
                @click="handleCheckDraft(r)"
                class="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-cyan-300 font-bold text-xs active:scale-95 disabled:opacity-50"
              >
                🔍 预检
              </button>
              <button
                v-if="r.lifecycle === 'AwaitingExecution' || r.lifecycle === 'Drafted'"
                type="button"
                :disabled="busyRequestId === r.request_id"
                @click="grantExecute(r)"
                class="flex-1 min-h-[44px] py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-500 text-white font-bold text-xs active:scale-95 disabled:opacity-50"
              >
                ✅ 授权执行
              </button>
              <button
                v-if="r.lifecycle === 'AwaitingApproval'"
                type="button"
                :disabled="busyRequestId === r.request_id"
                @click="grantApprove(r)"
                class="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 border border-indigo-400/45 text-white font-bold text-xs active:scale-95 disabled:opacity-50"
              >
                🛡 风险审批并下发
              </button>
            </div>
            <p
              v-if="(r.lifecycle === 'AwaitingExecution' || r.lifecycle === 'Drafted') && r.approval_required"
              class="text-[11px] text-amber-300/90 leading-snug"
            >
              授权后需再确认一次风险审批（{{ formatApprovalReason(r.approval_reasons) }}）
            </p>
          </div>

          <!-- Two-Step Request Cancellation (/cancel request + confirm) -->
          <div v-if="!['Accepted','Cancelled','Failed'].includes(r.lifecycle)" class="pt-1 flex flex-wrap items-center justify-end gap-2">
            <template v-if="confirmCancelRequestId === r.request_id">
              <span class="text-[11px] text-rose-300 font-mono">确认放弃该待确认任务？</span>
              <button
                type="button"
                @click="confirmCancelRequest(r)"
                class="min-h-[44px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold active:scale-95"
              >
                确认放弃
              </button>
              <button
                type="button"
                @click="confirmCancelRequestId = null"
                class="min-h-[44px] px-3 py-1.5 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold"
              >
                返回
              </button>
            </template>
            <button
              v-else
              type="button"
              @click="confirmCancelRequestId = r.request_id"
              class="min-h-[44px] text-xs text-rose-300 border border-rose-500/40 bg-rose-600/15 hover:bg-rose-600/25 px-3 py-1.5 rounded-xl font-bold active:scale-95"
            >
              放弃任务
            </button>
          </div>

          <div v-if="r.lifecycle === 'Accepted'" class="flex items-center justify-between gap-2 text-emerald-400 text-[11px] font-mono bg-emerald-950/35 border border-emerald-500/30 rounded-xl p-2.5">
            <span class="break-all">✓ 已下发执行：{{ r.mission_id.slice(0, 22) }}</span>
            <button
              v-if="inferTargetFromRequest(r)"
              type="button"
              @click="jumpToMapTarget(inferTargetFromRequest(r)!)"
              class="compact-chip px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-sans font-bold text-[11px] whitespace-nowrap active:scale-95 flex-shrink-0"
            >
              📍 地图追踪
            </button>
          </div>
        </div>

        <div
          v-if="historicalMissionRequests.length > 0 && (activeMissionRequests.length > 0 || showHistoricalDrafts)"
          class="pt-1 flex justify-center"
        >
          <button
            type="button"
            @click="showHistoricalDrafts = !showHistoricalDrafts"
            class="compact-chip px-3 py-1.5 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[11px] font-bold active:scale-95 transition"
          >
            {{ showHistoricalDrafts ? '收起历史指令' : `查看历史指令 (${historicalMissionRequests.length})` }}
          </button>
        </div>
      </section>

      <!-- C. Focused Cluster Mission Execution Status (/v1/missions) -->
      <section
        v-if="swarmState.trackedMissions.length > 0 || (swarmState.modeType === 'REAL' && swarmState.controllerOnline)"
        aria-label="任务执行状态"
        class="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 shadow-lg space-y-3"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-sm flex-shrink-0" aria-hidden="true">🛰️</span>
            <h2 class="text-xs font-bold text-slate-100 whitespace-nowrap">任务执行状态</h2>
            <span
              v-if="runningMissions.length > 0"
              class="text-[10.5px] text-emerald-300 font-mono bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 rounded-full whitespace-nowrap flex-shrink-0"
            >
              {{ runningMissions.length }} 执行中
            </span>
            <span
              v-else-if="completedMissions.length > 0"
              class="text-[10.5px] text-slate-300 font-mono bg-slate-800 border border-slate-700 px-2 py-0.5 rounded-full whitespace-nowrap flex-shrink-0"
            >
              {{ completedMissions.length }} 条记录
            </span>
          </div>
          <div class="flex items-center gap-1.5 ml-auto flex-shrink-0">
            <button
              v-if="completedMissions.length > 0"
              type="button"
              @click="handleClearHistoricalMissions"
              class="compact-chip text-[11px] font-bold text-slate-300 hover:text-white px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 active:scale-95 transition whitespace-nowrap"
            >
              🧹 清空记录
            </button>
            <button
              type="button"
              @click="refreshAllData"
              class="compact-chip text-[11px] font-mono text-blue-300 hover:text-blue-200 px-2.5 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/25 active:scale-95 transition flex-shrink-0 whitespace-nowrap"
            >
              刷新状态 ⟳
            </button>
          </div>
        </div>

        <div v-if="runningMissions.length === 0 && completedMissions.length === 0" class="text-center py-4 text-slate-400 text-xs font-mono space-y-1">
          <div>暂无执行中的任务</div>
          <div class="text-[11px] text-slate-400">可在下方输入框直接发送自然语言任务指令</div>
        </div>

        <div v-else class="space-y-2.5">
          <!-- Active Running Missions: High-Focus Card with Key Operational Facts -->
          <div
            v-for="m in runningMissions"
            :key="m.id"
            :class="[
              'p-3.5 rounded-2xl bg-slate-950/95 border text-xs space-y-2.5 shadow-md',
              m.isolationSource
                ? 'border-rose-500/45'
                : isMissionQueuedWithoutDispatch(m)
                  ? 'border-amber-500/45'
                  : 'border-emerald-500/35'
            ]"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0 flex-1">
                <h3 class="font-bold text-white text-[13px] break-words line-clamp-2 leading-snug">
                  {{ summarizeObjective(m.objective, m.id) }}
                </h3>
                <div v-if="formatMissionStartTime(m.submittedAtMs)" class="text-[10.5px] font-mono text-slate-400 mt-0.5">
                  🕒 开始: {{ formatMissionStartTime(m.submittedAtMs) }}
                </div>
              </div>
              <span
                :class="[
                  'text-[10.5px] font-bold px-2.5 py-0.5 rounded-full border flex-shrink-0',
                  m.isolationSource
                    ? 'bg-rose-500/20 text-rose-200 border-rose-500/40'
                    : isMissionQueuedWithoutDispatch(m)
                      ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 animate-pulse'
                ]"
              >
                {{
                  m.isolationSource
                    ? '安全隔离'
                    : isMissionQueuedWithoutDispatch(m)
                      ? '排队待调度'
                      : formatMissionStatusLabel(m.lifecycle)
                }}
              </span>
            </div>

            <!-- Key Operational Facts Grid (No Log Clutter) -->
            <div class="grid grid-cols-3 gap-1.5 text-[11px]">
              <div class="bg-slate-900/90 border border-slate-800 rounded-xl px-2.5 py-1.5 min-w-0">
                <div class="text-[9.5px] text-slate-400">执行节点</div>
                <div class="font-bold text-cyan-300 font-mono truncate">
                  {{ getExecutorEmoji(extractMissionExecutorLabel(m)) }} {{ extractMissionExecutorLabel(m) }}
                </div>
              </div>
              <div class="bg-slate-900/90 border border-slate-800 rounded-xl px-2.5 py-1.5 min-w-0">
                <div class="text-[9.5px] text-slate-400">目标地点</div>
                <div class="font-bold text-emerald-300 truncate">
                  📍 {{ inferTargetFromTracked(m)?.label || '当前区域' }}
                </div>
              </div>
              <div class="bg-slate-900/90 border border-slate-800 rounded-xl px-2.5 py-1.5 min-w-0">
                <div class="text-[9.5px] text-slate-400">执行进度</div>
                <div class="font-bold text-slate-100 truncate">
                  {{ formatTaskProgress(m) }}
                </div>
              </div>
            </div>

            <div v-if="m.isolationSource" class="text-[11px] text-rose-200 bg-rose-950/45 border border-rose-500/35 rounded-xl px-2.5 py-1.5 leading-relaxed">
              🛡️ 任务已触发安全隔离 ({{ m.isolationSource }})，资源槽位等待核销。
            </div>
            <div v-else-if="isMissionQueuedWithoutDispatch(m)" class="text-[11px] text-amber-200 bg-amber-950/45 border border-amber-500/35 rounded-xl px-2.5 py-1.5 leading-relaxed">
              ⏳ 任务仍在控制器排队等待调度（尚未派发给机器狗），请检查目标机器狗是否在线、状态新鲜，或是否有旧任务占用槽位。
            </div>
            <div v-if="m.lastError" class="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/35 rounded-xl px-2.5 py-1.5">
              ⚠ {{ m.lastError }}
            </div>

            <!-- Optional Technical Details (Collapsed by Default) -->
            <div
              v-if="expandedMissionDetailId === m.id"
              class="bg-slate-900/75 border border-slate-800 rounded-xl p-2.5 space-y-1.5 text-[10.5px] font-mono text-slate-300"
            >
              <div class="break-all text-slate-400">Mission ID: {{ m.id }}</div>
              <div v-if="m.tasks && m.tasks.length > 0" class="space-y-0.5">
                <div v-for="t in m.tasks" :key="t.task_id" class="flex items-center justify-between gap-2">
                  <span class="truncate">{{ t.task_id }}</span>
                  <span class="text-sky-300 flex-shrink-0">{{ t.status }}</span>
                </div>
              </div>
              <div v-if="m.attempts && m.attempts.length > 0" class="pt-1 border-t border-slate-800 space-y-0.5">
                <div v-for="att in m.attempts.slice(0, 3)" :key="att.attempt_id || att.execution_id" class="flex items-center justify-between gap-2">
                  <span class="text-emerald-400">{{ att.node_id }}</span>
                  <span class="text-slate-200">{{ att.phase || att.status }}</span>
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div class="flex items-center gap-1.5">
                <button
                  v-if="inferTargetFromTracked(m)"
                  type="button"
                  @click="jumpToMapTarget(inferTargetFromTracked(m)!)"
                  class="compact-chip px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-[11px] font-bold active:scale-95 transition"
                >
                  📍 地图追踪
                </button>
                <button
                  type="button"
                  @click="toggleMissionDetail(m.id)"
                  class="compact-chip px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 text-[10.5px] active:scale-95 transition"
                >
                  {{ expandedMissionDetailId === m.id ? '收起详情' : '技术详情' }}
                </button>
              </div>

              <!-- Two-Step Mission Cancellation (/cancel mission + confirm) -->
              <template v-if="confirmCancelMissionId === m.id">
                <div class="flex flex-col items-end gap-2 w-full">
                  <div class="w-full text-[11px] text-amber-200 font-mono bg-amber-950/45 border border-amber-500/35 p-2.5 rounded-xl">
                    ⚠️ 确认请求取消任务？软件取消回执不代表机器狗已完成物理刹停。
                  </div>
                  <div class="flex justify-end gap-2">
                    <button
                      type="button"
                      :disabled="cancellingId === m.id"
                      @click="handleCancelMission(m.id)"
                      class="min-h-[44px] px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-xl active:scale-95"
                    >
                      {{ cancellingId === m.id ? '发送中…' : '确认取消' }}
                    </button>
                    <button
                      type="button"
                      @click="confirmCancelMissionId = null"
                      class="min-h-[44px] px-3 py-1.5 bg-slate-800 text-slate-200 text-xs font-bold rounded-xl"
                    >
                      返回
                    </button>
                  </div>
                </div>
              </template>
              <button
                v-else
                type="button"
                @click="confirmCancelMissionId = m.id"
                class="min-h-[44px] px-3 py-1.5 bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-200 text-xs font-bold rounded-xl active:scale-95"
              >
                🛑 取消任务
              </button>
            </div>
          </div>

          <!-- Latest Completed Summary (Only when nothing is actively running) -->
          <div
            v-if="runningMissions.length === 0 && completedMissions.length > 0 && !showHistoricalMissions"
            class="px-3 py-2.5 rounded-2xl bg-slate-950/80 border border-slate-800 text-xs flex items-center justify-between gap-2"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 min-w-0">
                <span class="flex-shrink-0" aria-hidden="true">✅</span>
                <span class="text-slate-100 font-semibold truncate">
                  {{ summarizeObjective(completedMissions[0].objective, completedMissions[0].id) }}
                </span>
              </div>
              <div
                v-if="formatMissionStartTime(completedMissions[0].submittedAtMs)"
                class="text-[10px] font-mono text-slate-400 mt-0.5 pl-6"
              >
                🕒 开始: {{ formatMissionStartTime(completedMissions[0].submittedAtMs) }}
              </div>
            </div>
            <div class="flex items-center gap-1.5 flex-shrink-0">
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700">
                {{ formatMissionStatusLabel(completedMissions[0].lifecycle) }}
              </span>
              <button
                v-if="inferTargetFromTracked(completedMissions[0])"
                type="button"
                @click="jumpToMapTarget(inferTargetFromTracked(completedMissions[0])!)"
                class="compact-chip px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-200 text-[10.5px] font-bold active:scale-95"
              >
                📍 地图
              </button>
            </div>
          </div>

          <!-- Expanded Historical Execution Cards -->
          <template v-if="showHistoricalMissions">
            <div
              v-for="m in completedMissions.slice(0, 6)"
              :key="m.id"
              class="p-2.5 rounded-2xl bg-slate-950/75 border border-slate-800/80 text-xs space-y-1.5"
            >
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-semibold text-slate-200 text-xs truncate flex-1">
                  {{ summarizeObjective(m.objective, m.id) }}
                </h3>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border flex-shrink-0 bg-slate-800 text-slate-300 border-slate-700">
                  {{ formatMissionStatusLabel(m.lifecycle) }}
                </span>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10.5px] text-slate-400">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="truncate">
                    {{ getExecutorEmoji(extractMissionExecutorLabel(m)) }} {{ extractMissionExecutorLabel(m) }} · {{ formatTaskProgress(m) }}
                  </span>
                  <span v-if="formatMissionStartTime(m.submittedAtMs)" class="font-mono text-slate-300 whitespace-nowrap flex-shrink-0">
                    · 🕒 {{ formatMissionStartTime(m.submittedAtMs) }}
                  </span>
                </div>
                <div class="flex items-center gap-2 ml-auto flex-shrink-0">
                  <button
                    type="button"
                    @click="toggleMissionDetail(m.id)"
                    class="text-slate-300 hover:text-white underline whitespace-nowrap"
                  >
                    {{ expandedMissionDetailId === m.id ? '收起' : '详情' }}
                  </button>
                  <button
                    v-if="inferTargetFromTracked(m)"
                    type="button"
                    @click="jumpToMapTarget(inferTargetFromTracked(m)!)"
                    class="text-sky-300 hover:text-sky-200 whitespace-nowrap"
                  >
                    📍 地图
                  </button>
                </div>
              </div>
              <div
                v-if="expandedMissionDetailId === m.id"
                class="bg-slate-900/75 border border-slate-800 rounded-xl p-2 space-y-1 text-[10px] font-mono text-slate-400"
              >
                <div class="break-all">ID: {{ m.id }}</div>
                <div class="text-slate-300 break-words font-sans">{{ m.objective }}</div>
              </div>
            </div>
          </template>

          <div v-if="completedMissions.length > 0" class="pt-0.5 flex justify-center">
            <button
              type="button"
              @click="showHistoricalMissions = !showHistoricalMissions"
              class="compact-chip px-3 py-1.5 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[11px] font-bold active:scale-95 transition"
            >
              {{ showHistoricalMissions ? '收起历史执行记录' : `查看历史执行记录 (${completedMissions.length})` }}
            </button>
          </div>
        </div>
      </section>

    </div>

    <!-- 3. Bottom Docked Chat & Mission Composer -->
    <form
      ref="composerFormRef"
      @submit.prevent="handleDispatch"
      class="bg-slate-950/95 border-t border-slate-800 px-3 pt-2 pb-2.5 space-y-2 shadow-2xl z-20 flex-shrink-0"
    >
      <!-- Quick Scene Targets & Status Chips -->
      <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 text-[11.5px]">
        <button
          type="button"
          @click="triggerQuickQuestion('现在两只狗的电量、上报姿态和在线状态怎么样？')"
          class="compact-chip px-2.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 whitespace-nowrap active:scale-95 font-bold"
        >
          💬 查双狗状态
        </button>
        <button
          type="button"
          @click="triggerQuickQuestion('当前地图有哪些可用的场景目标地点？')"
          class="compact-chip px-2.5 py-1.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-200 whitespace-nowrap active:scale-95 font-bold"
        >
          🗺️ 查可用地点
        </button>
        <button
          v-for="reg in displayedSceneRegions"
          :key="reg.annotationId"
          type="button"
          @click="insertSceneTarget(reg.name)"
          class="compact-chip px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-200 whitespace-nowrap active:scale-95"
        >
          📍 {{ reg.name }}
        </button>
      </div>

      <!-- Pending Reference Photo Attachment Strip -->
      <div
        v-if="swarmState.pendingReferencePhoto"
        class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-sky-500/40 text-[11px]"
      >
        <div
          class="flex items-center gap-2 min-w-0 flex-1 cursor-pointer"
          @click="openPendingReferencePreview"
          title="点击查看大图预览"
        >
          <img
            v-if="swarmState.pendingReferencePhoto.dataUri"
            :src="swarmState.pendingReferencePhoto.dataUri"
            alt="参考图缩略图"
            class="w-9 h-9 rounded-lg object-cover border border-slate-700 flex-shrink-0 bg-black"
          />
          <div
            v-else
            class="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-base flex-shrink-0"
            aria-hidden="true"
          >
            🖼️
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="font-bold text-sky-200 truncate">{{ swarmState.pendingReferencePhoto.label }}</span>
              <span
                :class="[
                  'text-[9.5px] font-mono px-1.5 py-0.5 rounded border flex-shrink-0',
                  swarmState.pendingReferencePhoto.uploadedToCluster
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                ]"
              >
                {{ swarmState.pendingReferencePhoto.uploadedToCluster ? '已传 :8090' : '仅本机' }}
              </span>
            </div>
            <div class="text-[10px] font-mono text-slate-400 truncate">
              {{ swarmState.pendingReferencePhoto.digest.slice(0, 22) }}…
            </div>
          </div>
        </div>
        <button
          type="button"
          aria-label="移除参考图附件"
          @click="clearPendingReferencePhoto"
          class="compact-chip w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center text-xs flex-shrink-0"
        >
          ✕
        </button>
      </div>

      <!-- Mode Switcher & Textarea Row -->
      <div class="flex items-end gap-2">
        <button
          type="button"
          @click="composerMode = composerMode === 'plan' ? 'ask' : 'plan'"
          :class="[
            'min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition flex-shrink-0 whitespace-nowrap',
            composerMode === 'plan'
              ? 'bg-indigo-600/25 border-indigo-500/50 text-indigo-100'
              : 'bg-sky-600/25 border-sky-500/50 text-sky-100'
          ]"
        >
          {{ composerMode === 'plan' ? '🚀 派任务' : '💬 问状态' }}
        </button>

        <button
          type="button"
          aria-label="拍摄或选择参考图"
          title="打开相机取景拍摄或从相册选择参考图"
          @click="showReferencePhotoModal = true"
          class="min-h-[44px] min-w-[44px] px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 text-sm flex items-center justify-center flex-shrink-0 active:scale-95 transition"
        >
          <span aria-hidden="true">📷</span>
        </button>

        <div class="relative flex-1 min-w-0">
          <label for="mission-prompt" class="sr-only">输入自然语言任务指令或状态提问</label>
          <textarea
            id="mission-prompt"
            ref="promptTextareaRef"
            name="mission-prompt"
            v-model="promptInput"
            rows="2"
            enterkeyhint="send"
            :placeholder="composerMode === 'plan' ? '输入任务指令（如：让狗1去茶水间门口）…' : '输入问题（如：两只狗现在在哪？）…'"
            @keydown="onComposerKeydown"
            class="w-full bg-slate-900 border border-slate-700/90 rounded-xl px-3 py-2 text-[13px] text-slate-100 placeholder-slate-400 focus:outline-none focus:border-blue-500 resize-none leading-snug"
          ></textarea>
        </div>

        <button
          type="submit"
          :disabled="!promptInput.trim() || isSubmittingMission"
          class="min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-md disabled:opacity-40 active:scale-95 transition flex-shrink-0 whitespace-nowrap"
        >
          {{ isSubmittingMission ? '处理中…' : (composerMode === 'plan' ? '发送任务' : '提问') }}
        </button>
      </div>
    </form>

    <!-- Live Viewfinder + Album Picker Modal -->
    <ReferencePhotoModal
      v-if="showReferencePhotoModal"
      @close="showReferencePhotoModal = false"
      @confirmed="handleReferencePhotoConfirmed"
    />

  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue';
import ReferencePhotoModal from './ReferencePhotoModal.vue';
import {
  swarmState,
  DEMO_SCENE_REGIONS,
  fetchControllerInventory,
  refreshTrackedMissions,
  cancelMission,
  createMissionRequest,
  replyMissionClarification,
  checkMissionRequestDraft,
  executeMissionRequest,
  approveMissionRequest,
  cancelMissionRequest,
  refreshMissionRequests,
  observePendingCommand,
  clearPendingCommandFence,
  fetchRemoteArtifact,
  askGroundedQuestion,
  consumeComposerPrefill,
  focusMapOnRegion,
  focusMapOnDevice,
  setActiveTab,
  enableOfflineDemoMode,
  triggerDemoHumanTask,
  setPendingReferencePhoto,
  clearPendingReferencePhoto,
  isMobileRobotDevice,
  formatDeviceStatusZh,
  formatPostureZh,
  getDeviceKindEmoji,
  computeLiveObservationAgeMs,
  isMissionQueuedWithoutDispatch,
  isActiveTrackedMission,
  clearHistoricalTrackedMissions,
  formatMissionStartTime,
  inspectAndReleaseDeviceSlot,
  type ReferencePhotoAttachment
} from '../services/telemetryService';
import type { ChatAnswerCard, MissionRequestItem, TrackedMission } from '../types/swarm';

defineEmits(['select-device']);

const streamContainerRef = ref<HTMLElement | null>(null);
const draftSectionRef = ref<HTMLElement | null>(null);
const composerFormRef = ref<HTMLFormElement | null>(null);
const promptTextareaRef = ref<HTMLTextAreaElement | null>(null);

const promptInput = ref('');
const composerMode = ref<'plan' | 'ask'>('plan');
const showReferencePhotoModal = ref(false);
const isSubmittingMission = ref(false);
const cancellingId = ref<string | null>(null);
const confirmCancelMissionId = ref<string | null>(null);
const confirmCancelRequestId = ref<string | null>(null);
const releasingSlotDeviceId = ref<string | null>(null);
const confirmReleaseSlotDeviceId = ref<string | null>(null);
const submissionFeedback = ref<{ success: boolean; title?: string; message: string } | null>(null);
const previewImageUri = ref<string | null>(null);
const previewImageTitle = ref<string>('实拍证据图像');
const previewImagePath = ref<string>('');
const previewImageBytes = ref<number>(0);

const replyDrafts = ref<Record<string, string>>({});
const busyRequestId = ref<string | null>(null);
const TERMINAL_REQUEST_LIFECYCLES = new Set(['Accepted', 'Cancelled', 'Failed']);
const STALE_PENDING_MS = 12 * 60 * 60 * 1000;
const showHistoricalDrafts = ref(false);
const confirmClearActiveDrafts = ref(false);
const isClearingActiveDrafts = ref(false);
const showHistoricalMissions = ref(false);
const expandedMissionDetailId = ref<string | null>(null);

function isActivePendingRequest(r: MissionRequestItem): boolean {
  if (TERMINAL_REQUEST_LIFECYCLES.has(r.lifecycle)) return false;
  const ts = r.updated_at_ms || r.created_at_ms || 0;
  if (ts > 0 && Date.now() - ts > STALE_PENDING_MS) return false;
  return true;
}

const activeMissionRequests = computed(() =>
  swarmState.missionRequests.filter(isActivePendingRequest)
);
const historicalMissionRequests = computed(() =>
  swarmState.missionRequests.filter(r => !isActivePendingRequest(r))
);
const displayedMissionRequests = computed(() =>
  showHistoricalDrafts.value
    ? [...activeMissionRequests.value, ...historicalMissionRequests.value.slice(0, 8)]
    : activeMissionRequests.value
);
const runningMissions = computed(() =>
  swarmState.trackedMissions.filter(m => isActiveTrackedMission(m))
);
const completedMissions = computed(() =>
  swarmState.trackedMissions.filter(m => !isActiveTrackedMission(m))
);

function handleClearHistoricalMissions() {
  clearHistoricalTrackedMissions();
  showHistoricalMissions.value = false;
  expandedMissionDetailId.value = null;
}

function toggleMissionDetail(id: string) {
  expandedMissionDetailId.value = expandedMissionDetailId.value === id ? null : id;
}

// Consume prefill coming from SpatialCanvas ("让狗1前往此处" / "让它去某地")
watch(
  [() => swarmState.composerPrefillNonce, () => swarmState.activeTab],
  () => {
    if (swarmState.composerPrefill) {
      const payload = consumeComposerPrefill();
      if (payload) {
        promptInput.value = payload.text;
        composerMode.value = payload.mode;
        nextTick(() => {
          promptTextareaRef.value?.focus();
        });
      }
    }
  },
  { immediate: true }
);

const endpointHost = computed(() => {
  try {
    return new URL(swarmState.controllerEndpoint).hostname;
  } catch {
    return '192.168.20.113';
  }
});

const displayedSceneRegions = computed(() => {
  return swarmState.sceneRegions.length > 0 ? swarmState.sceneRegions : DEMO_SCENE_REGIONS;
});

const showWelcomeEmptyState = computed(() => {
  return (
    swarmState.chatAnswers.length === 0 &&
    swarmState.missionRequests.length === 0 &&
    swarmState.trackedMissions.length === 0
  );
});

type MapTargetRef = { kind: 'region'; target: string; label: string } | { kind: 'device'; target: string; label: string };

function inferTargetFromText(text: string): MapTargetRef | null {
  if (!text) return null;
  const regions = displayedSceneRegions.value;
  for (const r of regions) {
    if (text.includes(r.name) || text.includes(r.annotationId)) {
      return { kind: 'region', target: r.name, label: r.name };
    }
  }
  for (const d of swarmState.devices) {
    if (text.includes(d.id)) {
      return { kind: 'device', target: d.id, label: d.id };
    }
  }
  if (/狗1|dog1/i.test(text)) {
    const dev = swarmState.devices.find(d => d.id.includes('dog1'));
    if (dev) return { kind: 'device', target: dev.id, label: dev.id };
  }
  if (/狗2|dog2/i.test(text)) {
    const dev = swarmState.devices.find(d => d.id.includes('dog2'));
    if (dev) return { kind: 'device', target: dev.id, label: dev.id };
  }
  return null;
}

function inferTargetFromAnswer(ans: ChatAnswerCard): MapTargetRef | null {
  return inferTargetFromText(`${ans.question} ${ans.answerTitle} ${ans.answerLines.join(' ')}`);
}

function inferTargetFromRequest(r: MissionRequestItem): MapTargetRef | null {
  const regionName = r.plan?.target_region || r.plan?.tasks?.[0]?.target_region;
  if (regionName) {
    return { kind: 'region', target: String(regionName), label: String(regionName) };
  }
  const nodeId = r.plan?.tasks?.[0]?.roles?.[0]?.node_id;
  if (nodeId) {
    return { kind: 'device', target: String(nodeId), label: String(nodeId) };
  }
  const text = `${r.assessment?.objective || ''} ${(r.dialogue || []).map(t => t.content).join(' ')}`;
  return inferTargetFromText(text);
}

function inferTargetFromTracked(m: TrackedMission): MapTargetRef | null {
  const attemptNode = m.attempts?.[0]?.node_id;
  const fromObj = inferTargetFromText(m.objective || '');
  if (fromObj) return fromObj;
  if (attemptNode) {
    return { kind: 'device', target: attemptNode, label: attemptNode };
  }
  return null;
}

function jumpToMapTarget(refTarget: MapTargetRef) {
  if (refTarget.kind === 'region') {
    focusMapOnRegion(refTarget.target);
  } else {
    focusMapOnDevice(refTarget.target);
  }
}

function formatFreshness(ageMs?: number, status?: string) {
  if (status === 'OFFLINE') return '设备离线';
  if (ageMs === undefined || !Number.isFinite(ageMs)) return '在线待命';
  if (ageMs < 1000) return '刚刚更新';
  if (ageMs < 60_000) return `${(ageMs / 1000).toFixed(1)}s前更新`;
  const sec = Math.round(ageMs / 1000);
  return `${Math.floor(sec / 60)}m${sec % 60}s前更新`;
}

function getExecutorEmoji(label: string): string {
  const s = (label || '').toLowerCase();
  if (s.includes('phone')) return '📱';
  if (s.includes('thinkpad') || s.includes('fusion')) return '🖥️';
  return '🐕';
}

function insertSceneTarget(regionName: string) {
  composerMode.value = 'plan';
  if (!promptInput.value.trim()) {
    promptInput.value = `让狗1前往「${regionName}」`;
  } else {
    promptInput.value = `${promptInput.value.trim()}「${regionName}」`;
  }
  nextTick(() => promptTextareaRef.value?.focus());
}

async function triggerQuickQuestion(q: string) {
  await askGroundedQuestion(q);
  nextTick(() => {
    if (streamContainerRef.value) {
      streamContainerRef.value.scrollTop = 0;
    }
  });
}

async function triggerStarterMission(instruction: string) {
  composerMode.value = 'plan';
  if (swarmState.modeType === 'DEMO') {
    promptInput.value = instruction;
    await handleDispatch();
  } else {
    promptInput.value = instruction;
    nextTick(() => promptTextareaRef.value?.focus());
  }
}

function removeAnswer(id: string) {
  const idx = swarmState.chatAnswers.findIndex(a => a.id === id);
  if (idx >= 0) swarmState.chatAnswers.splice(idx, 1);
}

/** IME-safe Enter-to-submit handler for main composer textarea. */
function onComposerKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    if (event.isComposing || event.keyCode === 229) {
      return;
    }
    event.preventDefault();
    composerFormRef.value?.requestSubmit();
  }
}

/** IME-safe Enter-to-submit handler for single-line clarification input. */
function onReplyKeydown(event: KeyboardEvent, r: MissionRequestItem) {
  if (event.key === 'Enter') {
    if (event.isComposing || event.keyCode === 229) {
      return;
    }
    event.preventDefault();
    sendReply(r);
  }
}

async function refreshAllData() {
  await Promise.all([
    fetchControllerInventory(),
    refreshTrackedMissions(),
    refreshMissionRequests()
  ]);
}

async function viewRemoteDogPhoto(digest: string, nodeId: string) {
  submissionFeedback.value = { success: true, title: '正在拉取实拍产物', message: `正在从 Artifact Store 拉取 ${nodeId} 的图像 (${digest.slice(0, 20)}…)` };
  const res = await fetchRemoteArtifact(digest);
  if (res.ok && res.dataUri) {
    previewImageTitle.value = `${nodeId} 实拍存证产物 (Artifact Store)`;
    previewImageUri.value = res.dataUri;
    previewImagePath.value = digest;
    previewImageBytes.value = res.sizeBytes || 0;
    submissionFeedback.value = null;
  } else {
    submissionFeedback.value = {
      success: false,
      title: '拉取远端图像失败',
      message: res.error || '请确认 Artifact 端口 (:8090) 与读取权限已配置'
    };
  }
}

async function handleCancelMission(missionId: string) {
  cancellingId.value = missionId;
  try {
    const res = await cancelMission(missionId);
    confirmCancelMissionId.value = null;
    if (res.ok) {
      submissionFeedback.value = {
        success: true,
        title: '取消请求已提交',
        message: `Controller 已受理 Mission ${missionId} 的取消请求 (HTTP ${res.status})。请继续观察机器狗实际状态。`
      };
    } else {
      submissionFeedback.value = {
        success: false,
        title: '取消请求被拒或未送达',
        message: `HTTP ${res.status}: ${res.rawBody || res.error || ''}`
      };
    }
  } finally {
    cancellingId.value = null;
  }
}

async function handleReleaseDeviceSlot(deviceId: string, missionId: string) {
  releasingSlotDeviceId.value = deviceId;
  try {
    const res = await inspectAndReleaseDeviceSlot(deviceId, missionId);
    confirmReleaseSlotDeviceId.value = null;
    submissionFeedback.value = {
      success: res.ok,
      title: res.title,
      message: res.message
    };
  } finally {
    releasingSlotDeviceId.value = null;
  }
}

async function handleObservePending(reconcile: boolean) {
  const res = await observePendingCommand(reconcile);
  submissionFeedback.value = {
    success: Boolean(res.ok),
    title: res.title || (res.ok ? '原命令对账成功' : '对账查询结果'),
    message:
      res.message ||
      (res.ok
        ? `状态: ${res.data?.status || '已核对'}`
        : `HTTP ${res.status}: ${res.rawBody || res.error || '未能连接 Mission Service'}`)
  };
}

async function handleDispatch() {
  const text = promptInput.value.trim();
  if (!text) return;

  if (composerMode.value === 'ask') {
    promptInput.value = '';
    await askGroundedQuestion(text);
    nextTick(() => {
      if (streamContainerRef.value) {
        streamContainerRef.value.scrollTop = 0;
      }
    });
    return;
  }

  isSubmittingMission.value = true;
  submissionFeedback.value = null;
  try {
    const res = await createMissionRequest(text);
    if (res.ok) {
      const lc = res.data?.lifecycle;
      submissionFeedback.value = {
        success: true,
        title: lc === 'NeedsClarification' ? '需要补充信息' : '任务已规划，等待你的确认',
        message:
          lc === 'NeedsClarification'
            ? `「${text}」需要补充目标设备或地点信息，请在下方直接回复或点选快捷选项。`
            : `「${text}」已完成规划，请点击「✅ 授权执行」下发给机器狗。`
      };
      promptInput.value = '';
      nextTick(() => {
        draftSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    } else {
      submissionFeedback.value = {
        success: false,
        title: `Mission Service 未能受理 (HTTP ${res.status})`,
        message: res.rawBody || res.error || '请确认 ThinkPad :8073 已开启局域网 mTLS 且手机证书已授权'
      };
    }
  } finally {
    isSubmittingMission.value = false;
  }
}

const LIFECYCLE_LABELS: Record<string, string> = {
  Received: '已接收', Interpreting: '理解中', NeedsClarification: '待澄清', Drafted: '草案已出',
  Reviewing: '审查中', Repairing: '修正中', AwaitingExecution: '待授权执行', AwaitingApproval: '待风险审批',
  Submitting: '提交中', Accepted: '已下发执行', Blocked: '被阻塞', Failed: '失败', Cancelled: '已取消'
};
function lifecycleLabel(l: string) { return LIFECYCLE_LABELS[l] || l; }
function lifecycleClass(l: string) {
  if (l === 'Accepted') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
  if (['Failed', 'Blocked', 'Cancelled'].includes(l)) return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
  if (['NeedsClarification', 'AwaitingExecution', 'AwaitingApproval', 'Drafted'].includes(l)) return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  return 'bg-slate-800 text-slate-300 border-slate-700 animate-pulse';
}
function firstUserPrompt(r: MissionRequestItem) {
  return r.dialogue?.find(t => t.speaker === 'User')?.content || '';
}
function lastQuestion(r: MissionRequestItem) {
  const q = [...(r.dialogue || [])].reverse().find((t) => t.kind === 'ClarificationQuestion');
  return q?.content || r.assessment?.open_questions?.[0] || '请补充任务细节';
}

function quickClarificationChips(r: MissionRequestItem): string[] {
  const q = lastQuestion(r);
  if (/设备|狗1|狗2/.test(q)) {
    return ['狗1', '狗2', '双狗协同'];
  }
  return displayedSceneRegions.value.slice(0, 5).map(reg => reg.name);
}

async function runRequestCommand(r: MissionRequestItem, fn: () => Promise<any>, okMsg: string) {
  busyRequestId.value = r.request_id;
  try {
    const res = await fn();
    submissionFeedback.value = {
      success: res.ok,
      title: res.ok ? okMsg : `操作未通过 (HTTP ${res.status})`,
      message: res.ok ? `Request ${r.request_id.slice(0, 18)} 已更新` : (res.rawBody || res.error || '')
    };
  } finally {
    busyRequestId.value = null;
  }
}

function sendReply(r: MissionRequestItem) {
  const text = (replyDrafts.value[r.request_id] || '').trim();
  if (!text) return;
  const q = [...(r.dialogue || [])].reverse().find((t) => t.kind === 'ClarificationQuestion');
  replyDrafts.value[r.request_id] = '';
  return runRequestCommand(r, () => replyMissionClarification(r.request_id, text, q?.turn_id), '已发送补充说明');
}

function sendQuickReply(r: MissionRequestItem, chipText: string) {
  replyDrafts.value[r.request_id] = chipText;
  return sendReply(r);
}

async function handleCheckDraft(r: MissionRequestItem) {
  busyRequestId.value = r.request_id;
  try {
    const check = await checkMissionRequestDraft(r);
    submissionFeedback.value = {
      success: check.planValid && check.supportOk,
      title: '预检 (/check) 已完成',
      message: check.summary
    };
  } finally {
    busyRequestId.value = null;
  }
}

async function grantExecute(r: MissionRequestItem) {
  if (!r.draft_digest) return;
  busyRequestId.value = r.request_id;
  try {
    const res = await executeMissionRequest(r.request_id, r.draft_revision, r.draft_digest);
    if (!res.ok) {
      submissionFeedback.value = {
        success: false,
        title: `操作未通过 (HTTP ${res.status})`,
        message: res.rawBody || res.error || ''
      };
      return;
    }
    const nextLifecycle = res.data?.lifecycle;
    if (nextLifecycle === 'AwaitingApproval') {
      submissionFeedback.value = {
        success: true,
        title: '授权已确认，请进行风险审批',
        message: '该任务触发了集群安全规则，请点击「🛡 风险审批并下发」正式下发给机器人。'
      };
    } else if (nextLifecycle === 'Accepted') {
      submissionFeedback.value = {
        success: true,
        title: '已下发执行',
        message: `Mission ${res.data?.mission_id || r.mission_id} 已移交 Controller 执行。`
      };
    } else {
      submissionFeedback.value = {
        success: true,
        title: `已授权执行版本 rev ${r.draft_revision}`,
        message: `Request ${r.request_id.slice(0, 18)} 已更新 (${nextLifecycle || ''})`
      };
    }
  } finally {
    busyRequestId.value = null;
  }
}

async function grantApprove(r: MissionRequestItem) {
  if (!r.draft_digest) return;
  busyRequestId.value = r.request_id;
  try {
    const res = await approveMissionRequest(r.request_id, r.draft_revision, r.draft_digest);
    if (!res.ok) {
      submissionFeedback.value = {
        success: false,
        title: `操作未通过 (HTTP ${res.status})`,
        message: res.rawBody || res.error || ''
      };
      return;
    }
    submissionFeedback.value = {
      success: true,
      title: '风险审批通过，已下发执行',
      message: `Mission ${res.data?.mission_id || r.mission_id} 已正式提交给 Controller。`
    };
  } finally {
    busyRequestId.value = null;
  }
}

function summarizeObjective(text?: string, fallback = '任务'): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  const firstPart = clean.split(/[。\n]/)[0]?.trim() || clean;
  if (firstPart.length <= 42) return firstPart;
  return `${firstPart.slice(0, 42)}…`;
}

function formatMissionStatusLabel(lifecycle?: string): string {
  const l = (lifecycle || '').trim().toLowerCase();
  if (!l || l === 'running' || l === 'dispatched' || l === 'active') return '执行中';
  if (l.includes('cancell') && !l.includes('cancelled')) return '取消中';
  if (l.includes('complet') || l.includes('succeed')) return '已完成';
  if (l.includes('cancel') || l.includes('abort')) return '已取消';
  if (l.includes('fail') || l.includes('reject')) return '失败';
  return lifecycle || '执行中';
}

function extractMissionExecutorLabel(m: TrackedMission): string {
  const attemptNode = m.attempts?.[0]?.node_id;
  if (attemptNode) return attemptNode;
  const obj = m.objective || '';
  if (/lite3-dog1|entity-lite3-dog1|狗\s*1|dog1/i.test(obj)) return 'lite3-dog1';
  if (/lite3-dog2|entity-lite3-dog2|狗\s*2|dog2/i.test(obj)) return 'lite3-dog2';
  const refTarget = inferTargetFromTracked(m);
  if (refTarget?.kind === 'device') return refTarget.label;
  return '机器狗节点';
}

function formatTaskProgress(m: TrackedMission): string {
  const tasks = Array.isArray(m.tasks) ? m.tasks : [];
  if (tasks.length === 0) {
    const lc = String(m.lifecycle || '');
    if (/cancel|abort/i.test(lc)) return '已终止';
    if (/fail|error|timeout/i.test(lc)) return '未完成';
    if (/complet|succeed|done/i.test(lc)) return '已完成';
    return '等待节点响应';
  }
  const done = tasks.filter(t => /complet|succeed|done/i.test(String(t.status || ''))).length;
  if (done === tasks.length) return `${done}/${tasks.length} 步完成`;
  const dispatchedIdx = tasks.findIndex(t => /active|run|dispatched/i.test(String(t.status || '')));
  if (dispatchedIdx >= 0) return `第 ${dispatchedIdx + 1}/${tasks.length} 步执行中`;
  const readyIdx = tasks.findIndex(t => /^ready$/i.test(String(t.status || '').trim()));
  if (readyIdx >= 0) return '等待控制器调度';
  const pendingIdx = tasks.findIndex(t => /^pending$/i.test(String(t.status || '').trim()));
  if (pendingIdx >= 0) return '等待前置任务';
  return `${done}/${tasks.length} 步`;
}

function formatApprovalReason(reasons?: string[]): string {
  if (!reasons || reasons.length === 0) return '任务安全审批';
  const labels: Record<string, string> = {
    'all-delegated-tasks': '机器狗自主移动需风险确认',
    'all-origin-captures': '空间原点采集需确认',
    'all-lite3-capture-rgb-v1': '相机实拍采样需确认',
    'all-image-inspect-v1': '图像分析需确认'
  };
  return reasons.map(r => labels[r] || r).join('；');
}

async function clearAllActiveDrafts() {
  if (isClearingActiveDrafts.value) return;
  isClearingActiveDrafts.value = true;
  confirmClearActiveDrafts.value = false;
  const targets = [...activeMissionRequests.value];
  let cleared = 0;
  let lastError = '';
  try {
    for (const item of targets) {
      const res = await cancelMissionRequest(item.request_id);
      if (res.ok) {
        cleared += 1;
      } else {
        lastError = res.rawBody || res.error || `HTTP ${res.status}`;
      }
    }
    await refreshMissionRequests();
    submissionFeedback.value = cleared === targets.length
      ? {
          success: true,
          title: '已清空待确认任务',
          message: `已取消 ${cleared} 条未下发任务。`
        }
      : {
          success: false,
          title: '部分任务未能取消',
          message: `已取消 ${cleared}/${targets.length} 条${lastError ? `：${lastError}` : ''}`
        };
  } finally {
    isClearingActiveDrafts.value = false;
  }
}

function confirmCancelRequest(r: MissionRequestItem) {
  confirmCancelRequestId.value = null;
  return runRequestCommand(r, () => cancelMissionRequest(r.request_id), '已放弃该任务');
}

function openPendingReferencePreview() {
  const photo = swarmState.pendingReferencePhoto;
  if (!photo || !photo.dataUri) return;
  previewImageTitle.value = photo.label || '目标参考图预览';
  previewImageUri.value = photo.dataUri;
  previewImagePath.value = photo.digest || photo.filePath;
  previewImageBytes.value = photo.sizeBytes || 0;
}

function handleReferencePhotoConfirmed(attachment: ReferencePhotoAttachment) {
  setPendingReferencePhoto(attachment);
  showReferencePhotoModal.value = false;
  composerMode.value = 'plan';
  if (!promptInput.value.trim()) {
    promptInput.value = '请让双狗在当前地图中搜寻参考图里的目标物品';
  }
  nextTick(() => promptTextareaRef.value?.focus());
}
</script>
