<template>
  <dialog
    ref="dialogRef"
    closedby="any"
    aria-labelledby="env-settings-title"
    class="rg-dialog m-auto w-[calc(100%-1.5rem)] max-w-lg max-h-[88dvh] rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden text-slate-100 animate-slide-up"
    @close="onNativeClose"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
  >
    <!-- Modal Header -->
    <div class="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950/90 flex-shrink-0">
      <div class="flex items-center space-x-2.5 min-w-0">
        <span class="text-base flex-shrink-0" aria-hidden="true">⚙️</span>
        <div class="min-w-0">
          <h2 id="env-settings-title" class="text-sm font-bold text-white tracking-wide truncate">
            RoboGuide 中枢极简配网
          </h2>
          <p class="text-[11px] text-slate-400 font-mono truncate">
            连接 ThinkPad 中枢或开启本地离线双狗演示
          </p>
        </div>
      </div>
      <button
        type="button"
        aria-label="关闭配网弹窗"
        @click="requestClose"
        class="w-11 h-11 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 hover:text-white flex items-center justify-center text-sm transition flex-shrink-0"
      >
        ✕
      </button>
    </div>

    <!-- Modal Body (Scrollable) -->
    <div class="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
      <!-- Quick Offline DEMO Switcher -->
      <div
        :class="[
          'rounded-2xl p-3.5 border flex items-center justify-between gap-3',
          swarmState.modeType === 'DEMO'
            ? 'bg-amber-950/35 border-amber-500/40'
            : 'bg-emerald-950/30 border-emerald-500/35'
        ]"
      >
        <div class="min-w-0">
          <div class="text-xs font-bold text-white flex items-center space-x-1.5">
            <span aria-hidden="true">{{ swarmState.modeType === 'DEMO' ? '🧪' : '👁️' }}</span>
            <span>{{ swarmState.modeType === 'DEMO' ? '当前为本地离线地图演示 (DEMO)' : '无 ThinkPad 现场连接？' }}</span>
          </div>
          <p class="text-[11px] text-slate-300 mt-0.5 leading-snug">
            {{ swarmState.modeType === 'DEMO'
              ? '正在演示狗1/狗2共享办公地图、实时位置、问答与任务草案全流程'
              : '一键开启本地演示，立刻在地图上看狗1、狗2位置并体验对话指挥' }}
          </p>
        </div>
        <button
          v-if="swarmState.modeType !== 'DEMO'"
          type="button"
          @click="enableDemoMode"
          class="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap active:scale-95 transition flex-shrink-0 shadow"
        >
          开启离线演示
        </button>
        <button
          v-else
          type="button"
          @click="switchToRealMode"
          class="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-bold text-xs whitespace-nowrap active:scale-95 transition flex-shrink-0"
        >
          切回实机模式
        </button>
      </div>

      <!-- 0. One-Click Provisioning Bundle Import -->
      <div class="bg-gradient-to-br from-indigo-950/70 via-slate-950/90 to-slate-950 border border-indigo-500/40 rounded-2xl p-3.5 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-bold text-indigo-200 flex items-center space-x-1.5">
              <span aria-hidden="true">📦</span>
              <span>一键导入配网包 (免手动填证书)</span>
            </div>
            <p class="text-[11px] text-slate-300 mt-0.5">
              选择 ThinkPad 导出的 .json 配网包文件，自动填齐 IP、CA 与客户端凭据
            </p>
          </div>
          <label
            for="provisioning-bundle-file"
            class="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white text-xs font-bold cursor-pointer transition flex-shrink-0 inline-flex items-center shadow-md shadow-indigo-500/20 focus-within:ring-2 focus-within:ring-indigo-300"
          >
            <span>📂 选择配网包</span>
            <input
              id="provisioning-bundle-file"
              type="file"
              accept=".json,application/json"
              @change="handleBundleFileSelect"
              class="sr-only"
            />
          </label>
        </div>

        <div class="flex items-center justify-between gap-2 text-[11px] pt-0.5">
          <button
            type="button"
            @click="showBundlePaste = !showBundlePaste"
            class="min-h-[44px] px-2 -ml-2 text-indigo-300 hover:text-indigo-200 font-mono underline underline-offset-2 text-left"
          >
            {{ showBundlePaste ? '收起 JSON 粘贴框' : '或直接粘贴配网 JSON 文本' }}
          </button>
          <button
            type="button"
            @click="copyProvisioningTemplate"
            class="min-h-[44px] px-2 -mr-2 text-slate-300 hover:text-white font-mono text-right"
          >
            📋 复制模板说明
          </button>
        </div>

        <div v-if="showBundlePaste" class="space-y-2 pt-1">
          <label for="bundle-json-paste" class="sr-only">粘贴配网 JSON 内容</label>
          <textarea
            id="bundle-json-paste"
            v-model="bundleJsonInput"
            rows="3"
            placeholder='{"host":"192.168.20.113","caCertPem":"-----BEGIN CERTIFICATE-----...","clientCertPem":"...","clientKeyPem":"..."}'
            class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-[11px] font-mono text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
          ></textarea>
          <button
            type="button"
            :disabled="!bundleJsonInput.trim()"
            @click="importProvisioningBundleText(bundleJsonInput)"
            class="w-full min-h-[44px] py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold active:scale-95 transition"
          >
            ✓ 解析并立即应用配网包
          </button>
        </div>
      </div>

      <!-- 1. Primary One-Step IP Input -->
      <div class="bg-slate-950/90 border border-slate-800 rounded-2xl p-3.5 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <label for="thinkpad-host-ip" class="text-xs font-bold text-white">
            ThinkPad 中枢 IP 地址
          </label>
          <span
            :class="[
              'text-[10.5px] font-mono px-2.5 py-0.5 rounded-full border font-bold',
              swarmState.controllerOnline
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            ]"
          >
            {{ swarmState.controllerOnline ? '● 已连通' : '○ 待连接' }}
          </span>
        </div>

        <div class="flex gap-2">
          <input
            id="thinkpad-host-ip"
            v-model="primaryHostIp"
            @input="syncEndpointsFromPrimaryIp"
            type="text"
            inputmode="decimal"
            placeholder="192.168.20.113"
            class="flex-1 min-w-0 min-h-[44px] bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono font-bold text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            @click="applyQuickIp('192.168.20.113', true)"
            class="min-h-[44px] px-3 py-2 bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-200 rounded-xl text-xs font-bold whitespace-nowrap active:scale-95 transition"
          >
            填入 .20.113
          </button>
        </div>

        <!-- Auto-derived endpoints preview -->
        <div class="text-[11px] font-mono text-slate-300 bg-slate-900/75 p-2.5 rounded-xl border border-slate-800/80 space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-400 flex-shrink-0 whitespace-nowrap">Controller:</span>
            <span class="text-slate-100 truncate">{{ securityConfig.operatorHttpsUrl }}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-400 flex-shrink-0 whitespace-nowrap">Mission:</span>
            <span class="text-slate-100 truncate">{{ securityConfig.missionServiceUrl }}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-400 flex-shrink-0 whitespace-nowrap">Artifact:</span>
            <span class="text-slate-100 truncate">{{ securityConfig.artifactHttpsUrl }}</span>
          </div>
        </div>
      </div>

      <!-- 2. Operator Credential Readiness Summary -->
      <div class="bg-slate-950/90 border border-slate-800 rounded-2xl p-3.5 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs font-bold text-indigo-200">📱 手机客户端身份凭据 (mTLS)</div>
          <label for="mtls-checkbox" class="inline-flex items-center space-x-2 text-xs text-slate-200 cursor-pointer min-h-[44px] px-1">
            <input
              id="mtls-checkbox"
              type="checkbox"
              v-model="securityConfig.useMtls"
              @change="syncEndpointsFromPrimaryIp"
              class="w-4 h-4 rounded bg-slate-800 border-slate-600 text-blue-500"
            />
            <span>启用 mTLS</span>
          </label>
        </div>

        <div class="grid grid-cols-2 gap-2 text-[11px] font-mono">
          <div class="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
            <div class="text-slate-400 text-[10.5px]">本机安全私钥</div>
            <div :class="securityConfig.hasOperatorKey ? 'text-emerald-400 font-bold mt-0.5' : 'text-amber-300 font-bold mt-0.5'">
              {{ securityConfig.hasOperatorKey ? '✓ 已生成保护' : '⚠ 尚未生成' }}
            </div>
          </div>
          <div class="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
            <div class="text-slate-400 text-[10.5px]">客户端证书 & CA</div>
            <div :class="(securityConfig.operatorCertPem && (securityConfig.operatorCaCertPem || securityConfig.serverCaCertPem)) ? 'text-emerald-400 font-bold mt-0.5' : 'text-amber-300 font-bold mt-0.5'">
              {{ (securityConfig.operatorCertPem && (securityConfig.operatorCaCertPem || securityConfig.serverCaCertPem)) ? '✓ 已导入就绪' : '⚠ 待导入证书' }}
            </div>
          </div>
        </div>

        <button
          type="button"
          @click="generateNewOperatorIdentity"
          class="w-full min-h-[44px] py-2 px-3 bg-indigo-600/25 hover:bg-indigo-600/35 border border-indigo-500/45 text-indigo-100 rounded-xl text-xs font-bold transition active:scale-[0.99]"
        >
          ⚡ 一键生成手机 Operator 密钥对 (导出公钥给 ThinkPad 签发)
        </button>

        <div v-if="exportedOpPublicKey" class="p-2.5 bg-slate-900 rounded-xl border border-indigo-500/40 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] text-indigo-200 font-bold">导出的手机公钥 (发给 ThinkPad 签发):</span>
            <button
              type="button"
              @click="copyText(exportedOpPublicKey)"
              class="min-h-[36px] text-[11px] bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-1 rounded-lg font-bold"
            >
              📋 复制公钥
            </button>
          </div>
          <label for="exported-op-pubkey" class="sr-only">导出的手机公钥 PEM</label>
          <textarea
            id="exported-op-pubkey"
            readonly
            :value="exportedOpPublicKey"
            rows="3"
            class="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-[10px] font-mono text-slate-200 select-all"
          ></textarea>
        </div>

        <div v-if="securityConfig.operatorCertFingerprint" class="p-2.5 bg-slate-900 rounded-xl border border-indigo-500/30 text-[10.5px] font-mono">
          <div class="text-slate-300">当前客户端证书 SHA-256 指纹 (用于授权表核对):</div>
          <div class="text-indigo-300 break-all select-all mt-0.5">sha256:{{ securityConfig.operatorCertFingerprint }}</div>
        </div>
      </div>

      <!-- 2b. Phone Collaborative Node Enrollment (gRPC :50051) -->
      <div class="bg-slate-950/90 border border-slate-800 rounded-2xl p-3.5 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs font-bold text-cyan-200">📱 手机协同节点 (gRPC :50051)</div>
          <span
            class="text-[10.5px] font-mono px-2 py-0.5 rounded-full border"
            :class="swarmState.nodeStatus.connected
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
              : 'bg-slate-800 text-slate-300 border-slate-700'"
          >
            {{ swarmState.nodeStatus.state || 'DISCONNECTED' }}
          </span>
        </div>

        <label for="edge-node-toggle" class="flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 cursor-pointer">
          <span class="text-xs text-slate-200 font-semibold">作为协同节点加入集群（接单采图 / 人工核验协助）</span>
          <input
            id="edge-node-toggle"
            type="checkbox"
            v-model="securityConfig.enableEdgeNode"
            class="w-4 h-4 rounded bg-slate-800 border-slate-600 text-cyan-500 flex-shrink-0"
          />
        </label>

        <div class="grid grid-cols-2 gap-2 text-[11px] font-mono">
          <div class="p-2.5 rounded-xl bg-slate-900 border border-slate-800 min-w-0">
            <div class="text-slate-400 text-[10.5px]">本机 Node ID</div>
            <div class="text-slate-100 font-bold truncate mt-0.5">
              {{ securityConfig.nodeId || swarmState.phoneNodeId || '自动分配' }}
            </div>
          </div>
          <div class="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
            <div class="text-slate-400 text-[10.5px]">Node 节点证书</div>
            <div :class="securityConfig.nodeCertPem ? 'text-emerald-400 font-bold mt-0.5' : 'text-amber-300 font-bold mt-0.5'">
              {{ securityConfig.nodeCertPem ? '✓ 已导入' : '⚠ 待导入' }}
            </div>
          </div>
        </div>

        <button
          type="button"
          @click="generateNewNodeIdentity"
          class="w-full min-h-[44px] py-2 px-3 bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/45 text-cyan-100 rounded-xl text-xs font-bold transition active:scale-[0.99]"
        >
          ⚡ 生成手机 Node 密钥对
        </button>

        <div v-if="exportedNodePublicKey" class="p-2.5 bg-slate-900 rounded-xl border border-cyan-500/40 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] text-cyan-200 font-bold">导出的手机 Node 公钥 (供 ThinkPad 签发 node.crt):</span>
            <button
              type="button"
              @click="copyText(exportedNodePublicKey)"
              class="min-h-[36px] text-[11px] bg-cyan-600 hover:bg-cyan-500 text-white px-2.5 py-1 rounded-lg font-bold"
            >
              📋 复制 Node 公钥
            </button>
          </div>
          <label for="exported-node-pubkey" class="sr-only">导出的手机 Node 公钥 PEM</label>
          <textarea
            id="exported-node-pubkey"
            readonly
            :value="exportedNodePublicKey"
            rows="3"
            class="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-[10px] font-mono text-slate-200 select-all"
          ></textarea>
        </div>
      </div>

      <!-- 3. Collapsible Advanced PKI & Endpoint Settings -->
      <div class="bg-slate-950/80 border border-slate-800 rounded-2xl overflow-hidden">
        <button
          type="button"
          :aria-expanded="showAdvanced"
          @click="showAdvanced = !showAdvanced"
          class="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-200 hover:bg-slate-900 transition"
        >
          <span>🔐 高级证书粘贴、独立端口与调试选项</span>
          <span class="text-[11px] font-mono text-slate-300">{{ showAdvanced ? '▲ 收起' : '▼ 展开' }}</span>
        </button>

        <div v-if="showAdvanced" class="p-3.5 pt-2 border-t border-slate-800/80 space-y-3.5 text-xs">
          <!-- Paste CA & Client Cert -->
          <div class="space-y-1.5">
            <label for="op-ca-pem" class="text-[11px] font-semibold text-slate-200 flex justify-between">
              <span>1. 粘贴服务端根证书 (operator/ca.crt):</span>
              <span v-if="securityConfig.operatorCaCertPem" class="text-emerald-400 font-mono text-[10.5px]">✓ 已配置</span>
            </label>
            <textarea
              id="op-ca-pem"
              v-model="securityConfig.operatorCaCertPem"
              rows="2"
              placeholder="-----BEGIN CERTIFICATE-----..."
              class="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-[10.5px] font-mono text-white placeholder-slate-400"
            ></textarea>
          </div>

          <div class="space-y-1.5">
            <label for="op-cert-pem" class="text-[11px] font-semibold text-slate-200">2. 粘贴签发的手机客户端证书 (operator.crt):</label>
            <textarea
              id="op-cert-pem"
              v-model="inputOpCertPem"
              rows="2"
              placeholder="-----BEGIN CERTIFICATE-----..."
              class="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-[10.5px] font-mono text-white placeholder-slate-400"
            ></textarea>
            <button
              type="button"
              @click="doImportOperatorCert"
              :disabled="!inputOpCertPem"
              class="w-full min-h-[44px] py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 disabled:opacity-40 text-slate-100 rounded-xl text-xs font-bold transition"
            >
              📥 校验并导入客户端证书
            </button>
          </div>

          <div class="space-y-1.5 pt-2 border-t border-slate-800">
            <label for="node-id-input" class="text-[11px] text-slate-300 block">3. Node 节点标识 (nodeId):</label>
            <input
              id="node-id-input"
              v-model="securityConfig.nodeId"
              type="text"
              placeholder="phone-node-01"
              class="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white"
            />
            <label for="node-cert-pem" class="text-[11px] font-semibold text-slate-200 block pt-1">4. 粘贴签发的手机 Node 证书 (node.crt):</label>
            <textarea
              id="node-cert-pem"
              v-model="inputNodeCertPem"
              rows="2"
              placeholder="-----BEGIN CERTIFICATE-----..."
              class="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-[10.5px] font-mono text-white placeholder-slate-400"
            ></textarea>
            <button
              type="button"
              @click="doImportNodeCert"
              :disabled="!inputNodeCertPem"
              class="w-full min-h-[44px] py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 disabled:opacity-40 text-slate-100 rounded-xl text-xs font-bold transition"
            >
              📥 校验并导入 Node 证书
            </button>
          </div>

          <!-- Custom Endpoint Overrides -->
          <div class="space-y-2.5 pt-2 border-t border-slate-800">
            <div>
              <label for="ctrl-url-input" class="text-[11px] text-slate-300 block mb-1">Controller 地址 (:8080):</label>
              <input id="ctrl-url-input" v-model="securityConfig.operatorHttpsUrl" type="text" class="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white" />
            </div>
            <div>
              <label for="mission-url-input" class="text-[11px] text-slate-300 block mb-1">Mission Service 地址 (:8073):</label>
              <input id="mission-url-input" v-model="securityConfig.missionServiceUrl" type="text" class="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white" />
            </div>
            <div>
              <label for="artifact-url-input" class="text-[11px] text-slate-300 block mb-1">Artifact Store 地址 (:8090):</label>
              <input id="artifact-url-input" v-model="securityConfig.artifactHttpsUrl" type="text" class="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white" />
            </div>
            <div>
              <label for="tls-san-input" class="text-[11px] text-slate-300 block mb-1">TLS 期望服务名 (SAN):</label>
              <input id="tls-san-input" v-model="securityConfig.operatorTlsServerName" type="text" placeholder="localhost" class="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white" />
            </div>
            <div>
              <label for="tenant-id-input" class="text-[11px] text-slate-300 block mb-1">租户选择器 (X-RoboGuide-Tenant):</label>
              <input id="tenant-id-input" v-model="securityConfig.tenantId" type="text" placeholder="local（多租户证书必填，留空则不发送）" class="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white" />
            </div>
          </div>

          <!-- Quick USB Mode -->
          <div class="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
            <span class="text-[11px] text-slate-300">连接调试预设:</span>
            <button
              type="button"
              @click="applyQuickIp('127.0.0.1', false)"
              class="min-h-[40px] px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-[11px] font-mono text-slate-200"
            >
              USB 127.0.0.1 明文
            </button>
          </div>

          <!-- Two-step credential clear (replaces blocking window.confirm) -->
          <div class="pt-2">
            <div v-if="confirmClearPending" class="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/40 space-y-2">
              <p class="text-[11px] text-rose-200 font-semibold">确定要清除本地保存的所有私钥和客户端证书吗？</p>
              <div class="flex gap-2">
                <button
                  type="button"
                  @click="confirmClearPending = false"
                  class="flex-1 min-h-[44px] py-2 bg-slate-800 text-slate-200 text-xs font-bold rounded-xl"
                >
                  取消
                </button>
                <button
                  type="button"
                  @click="executeClearCredentials"
                  class="flex-1 min-h-[44px] py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-xl"
                >
                  确认清除凭据
                </button>
              </div>
            </div>
            <button
              v-else
              type="button"
              @click="confirmClearPending = true"
              class="w-full min-h-[44px] py-2 bg-rose-950/40 hover:bg-rose-950/60 border border-rose-800/50 text-rose-200 text-xs font-semibold rounded-xl"
            >
              🗑️ 清除本机保存的私钥与证书
            </button>
          </div>
        </div>
      </div>

      <!-- Inline Status Notice -->
      <div
        v-if="modalNotice"
        role="status"
        aria-live="polite"
        class="p-3 rounded-xl bg-blue-950/65 border border-blue-500/40 text-xs font-mono text-blue-100 break-words"
      >
        {{ modalNotice }}
      </div>
    </div>

    <!-- Action Buttons -->
    <div class="p-3.5 border-t border-slate-800 bg-slate-950/90 flex items-center space-x-2 flex-shrink-0">
      <button
        type="button"
        @click="requestClose"
        class="flex-1 min-h-[44px] py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs rounded-xl transition"
      >
        取消
      </button>
      <button
        type="button"
        autofocus
        @click="saveAndApply"
        class="flex-1 min-h-[44px] py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-500/20 transition"
      >
        ✓ 保存并连接中枢
      </button>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import {
  swarmState,
  loadClusterSecurityConfig,
  saveClusterSecurityConfig,
  generateOperatorIdentity,
  importOperatorCertificate,
  generateDeviceIdentity,
  importNodeCertificate,
  clearCredentials,
  switchEnvironment,
  enableOfflineDemoMode,
  exitOfflineDemoMode
} from '../services/telemetryService';
import type { ClusterSecurityConfig } from '../types/swarm';

const emit = defineEmits(['close']);

const dialogRef = ref<HTMLDialogElement | null>(null);
const primaryHostIp = ref('192.168.20.113');
const showAdvanced = ref(false);
const showBundlePaste = ref(false);
const confirmClearPending = ref(false);
const bundleJsonInput = ref('');
const modalNotice = ref('');

const inputOpCertPem = ref('');
const inputNodeCertPem = ref('');
const exportedOpPublicKey = ref('');
const exportedNodePublicKey = ref('');
let pressedOutside = false;
let isUnmounting = false;

const securityConfig = ref<ClusterSecurityConfig>({
  clusterId: 'roboguide-field-cluster',
  nodeId: swarmState.phoneNodeId || 'phone-node-01',
  nodeGrpcHost: '192.168.20.113',
  nodeGrpcPort: 50051,
  operatorHttpsUrl: 'https://192.168.20.113:8080',
  missionServiceUrl: 'https://192.168.20.113:8073',
  artifactHttpsUrl: 'https://192.168.20.113:8090',
  tlsServerName: 'localhost',
  operatorTlsServerName: 'localhost',
  useMtls: true,
  enableEdgeNode: false,
  serverCaCertPem: '',
  operatorCaCertPem: '',
  nodeCertPem: '',
  operatorCertPem: '',
  operatorRole: 'operator',
  tenantId: 'local'
});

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
    requestClose();
  }
  pressedOutside = false;
}

function onNativeClose() {
  const el = dialogRef.value;
  if (el) el.returnValue = '';
  if (!isUnmounting) {
    emit('close');
  }
}

function requestClose() {
  const el = dialogRef.value;
  if (el && el.open && typeof el.close === 'function') {
    el.close();
  } else {
    emit('close');
  }
}

onMounted(async () => {
  const el = dialogRef.value;
  if (el) {
    if (typeof el.showModal === 'function') {
      if (!el.open) el.showModal();
    } else {
      el.setAttribute('open', '');
    }
  }

  try {
    const loaded = await loadClusterSecurityConfig();
    if (loaded && loaded.nodeGrpcHost) {
      securityConfig.value = {
        ...securityConfig.value,
        ...loaded,
        tenantId: loaded.tenantId !== undefined ? String(loaded.tenantId) : (securityConfig.value.tenantId ?? 'local')
      };
      primaryHostIp.value = loaded.nodeGrpcHost;
      if (loaded.operatorCertPem) {
        inputOpCertPem.value = loaded.operatorCertPem;
      }
      if (loaded.nodeCertPem) {
        inputNodeCertPem.value = loaded.nodeCertPem;
      }
    } else {
      const savedEp = localStorage.getItem('deaios_custom_endpoint');
      if (savedEp) {
        try {
          const parsedUrl = new URL(savedEp);
          if (parsedUrl.hostname) {
            primaryHostIp.value = parsedUrl.hostname;
            securityConfig.value.useMtls = parsedUrl.protocol === 'https:';
            syncEndpointsFromPrimaryIp();
          }
        } catch { /* ignore invalid saved endpoint */ }
      }
    }
  } catch (e) {
    console.warn('Could not load security config', e);
  }
});

onBeforeUnmount(() => {
  isUnmounting = true;
  const el = dialogRef.value;
  if (el && el.open && typeof el.close === 'function') {
    el.close();
  }
});

function syncEndpointsFromPrimaryIp() {
  const ip = primaryHostIp.value.trim() || '192.168.20.113';
  const scheme = securityConfig.value.useMtls ? 'https' : 'http';
  securityConfig.value.nodeGrpcHost = ip;
  securityConfig.value.operatorHttpsUrl = `${scheme}://${ip}:8080`;
  securityConfig.value.missionServiceUrl = `${scheme}://${ip}:8073`;
  securityConfig.value.artifactHttpsUrl = `${scheme}://${ip}:8090`;
}

function applyQuickIp(ip: string, mtls: boolean) {
  primaryHostIp.value = ip;
  securityConfig.value.useMtls = mtls;
  securityConfig.value.tlsServerName = 'localhost';
  securityConfig.value.operatorTlsServerName = 'localhost';
  syncEndpointsFromPrimaryIp();
  modalNotice.value = `已设置中枢地址为 ${ip} (${mtls ? 'mTLS 加密' : '明文 HTTP'})`;
}

function enableDemoMode() {
  enableOfflineDemoMode();
  requestClose();
}

function switchToRealMode() {
  exitOfflineDemoMode();
  modalNotice.value = `已切回实机中枢模式 (${swarmState.controllerEndpoint})`;
}

function copyText(txt: string) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt);
    modalNotice.value = '✓ 已复制到剪贴板！';
  }
}

function copyProvisioningTemplate() {
  const sample = JSON.stringify({
    schema_version: 'roboguide.mobile-provisioning/v1',
    host: primaryHostIp.value || '192.168.20.113',
    tenantId: securityConfig.value.tenantId || 'local',
    operatorTlsServerName: 'localhost',
    tlsServerName: 'localhost',
    caCertPem: '-----BEGIN CERTIFICATE----- (pki-longterm-20261116/operator/ca.crt) -----END CERTIFICATE-----',
    serverCaCertPem: '-----BEGIN CERTIFICATE----- (pki-longterm-20261116/node-artifact/ca.crt, 看实拍图需填) -----END CERTIFICATE-----',
    clientCertPem: '-----BEGIN CERTIFICATE----- (mobile-operator.crt) -----END CERTIFICATE-----',
    clientKeyPem: '-----BEGIN PRIVATE KEY----- (mobile-operator.key) -----END PRIVATE KEY-----',
    artifactCertPem: '-----BEGIN CERTIFICATE----- (mobile-artifact-reader.crt, 可选) -----END CERTIFICATE-----',
    artifactKeyPem: '-----BEGIN PRIVATE KEY----- (mobile-artifact-reader.key, 可选) -----END PRIVATE KEY-----',
    nodeId: 'phone-node-01 (可选，协同节点模式填)',
    enableEdgeNode: false,
    nodeCertPem: '-----BEGIN CERTIFICATE----- (phone-node.crt, 协同节点模式可选) -----END CERTIFICATE-----',
    nodeKeyPem: '-----BEGIN PRIVATE KEY----- (phone-node.key, 协同节点模式可选) -----END PRIVATE KEY-----'
  }, null, 2);
  copyText(sample);
  modalNotice.value = '✓ 已复制配网包 JSON 结构模板，可发给 ThinkPad 管理员生成文件。';
}

async function handleBundleFileSelect(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    await importProvisioningBundleText(text);
  } catch (e: any) {
    modalNotice.value = '读取配网包失败: ' + (e?.message || e);
  } finally {
    input.value = '';
  }
}

function normalizeCertPem(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const blocks = trimmed.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  return blocks && blocks.length > 0 ? blocks.map(b => b.trim()).join('\n') : trimmed;
}

function normalizeKeyPem(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC )?PRIVATE KEY-----/);
  return match ? match[0].trim() : trimmed;
}

async function importProvisioningBundleText(rawText: string) {
  let parsed: any;
  try {
    parsed = JSON.parse(rawText.trim());
  } catch {
    modalNotice.value = '❌ 配网包不是合法的 JSON 格式';
    return;
  }
  if (!parsed || typeof parsed !== 'object') {
    modalNotice.value = '❌ 配网包内容无效';
    return;
  }

  const host = String(parsed.host || parsed.ip || parsed.nodeGrpcHost || primaryHostIp.value || '192.168.20.113').trim();
  const useMtls = parsed.useMtls !== undefined ? Boolean(parsed.useMtls) : true;
  const scheme = useMtls ? 'https' : 'http';

  const opCa = normalizeCertPem(String(parsed.operatorCaCertPem || parsed.caCertPem || ''));
  const srvCa = normalizeCertPem(String(parsed.serverCaCertPem || opCa));
  const opCert = normalizeCertPem(String(parsed.operatorCertPem || parsed.clientCertPem || ''));
  const opKey = normalizeKeyPem(String(parsed.operatorKeyPem || parsed.clientKeyPem || ''));
  const artCert = normalizeCertPem(String(parsed.artifactCertPem || ''));
  const artKey = normalizeKeyPem(String(parsed.artifactKeyPem || ''));
  const nodeCert = normalizeCertPem(String(parsed.nodeCertPem || ''));
  const nodeKey = normalizeKeyPem(String(parsed.nodeKeyPem || ''));

  if (useMtls && (!opCa.includes('BEGIN CERTIFICATE') || !opCert.includes('BEGIN CERTIFICATE') || !opKey.includes('PRIVATE KEY'))) {
    modalNotice.value = '❌ mTLS 配网包缺少有效的 caCertPem / clientCertPem / clientKeyPem';
    return;
  }
  if ((artCert && !artKey) || (!artCert && artKey)) {
    modalNotice.value = '❌ Artifact 读图证书与私钥必须成对提供';
    return;
  }
  if ((nodeCert && !nodeKey) || (!nodeCert && nodeKey)) {
    modalNotice.value = '❌ 手机 Node 证书与私钥必须成对提供';
    return;
  }

  primaryHostIp.value = host;
  securityConfig.value.clusterId = String(parsed.clusterId || 'roboguide-field-cluster');
  if (parsed.nodeId) {
    securityConfig.value.nodeId = String(parsed.nodeId).trim();
  }
  securityConfig.value.nodeGrpcHost = host;
  securityConfig.value.nodeGrpcPort = Number(parsed.nodeGrpcPort || 50051);
  securityConfig.value.operatorHttpsUrl = String(parsed.operatorHttpsUrl || parsed.controllerUrl || `${scheme}://${host}:8080`);
  securityConfig.value.missionServiceUrl = String(parsed.missionServiceUrl || parsed.missionUrl || `${scheme}://${host}:8073`);
  securityConfig.value.artifactHttpsUrl = String(parsed.artifactHttpsUrl || parsed.artifactUrl || `${scheme}://${host}:8090`);
  securityConfig.value.operatorTlsServerName = String(parsed.operatorTlsServerName || parsed.tlsServerName || 'localhost');
  securityConfig.value.tlsServerName = String(parsed.tlsServerName || securityConfig.value.operatorTlsServerName || 'localhost');
  const rawTenant = parsed.tenantId ?? parsed.tenant_id ?? parsed.tenant;
  securityConfig.value.tenantId =
    rawTenant !== undefined
      ? String(rawTenant).trim()
      : (securityConfig.value.tenantId?.trim() || 'local');
  securityConfig.value.useMtls = useMtls;
  securityConfig.value.enableEdgeNode = Boolean(parsed.enableEdgeNode ?? securityConfig.value.enableEdgeNode ?? false);
  if (opCa) securityConfig.value.operatorCaCertPem = opCa;
  if (srvCa) securityConfig.value.serverCaCertPem = srvCa;
  if (opCert) {
    securityConfig.value.operatorCertPem = opCert;
    inputOpCertPem.value = opCert;
  }
  if (opKey) {
    securityConfig.value.operatorKeyPem = opKey;
  }
  if (artCert && artKey) {
    securityConfig.value.artifactCertPem = artCert;
    securityConfig.value.artifactKeyPem = artKey;
    securityConfig.value.hasArtifactKey = true;
  }
  if (nodeCert && nodeKey) {
    securityConfig.value.nodeCertPem = nodeCert;
    securityConfig.value.nodeKeyPem = nodeKey;
    securityConfig.value.hasNodeKey = true;
    inputNodeCertPem.value = nodeCert;
  }

  try {
    const saved = await saveClusterSecurityConfig(securityConfig.value);
    if (saved) {
      securityConfig.value = { ...securityConfig.value, ...saved };
    }
    showBundlePaste.value = false;
    bundleJsonInput.value = '';
    switchEnvironment(
      securityConfig.value.useMtls ? 'custom' : 'real_swarm',
      securityConfig.value.operatorHttpsUrl,
      swarmState.videoStreamBaseUrl,
      securityConfig.value.nodeGrpcPort
    );
    modalNotice.value = `✓ 配网包导入并校验成功！已连接中枢 ${host}`;
  } catch (e: any) {
    modalNotice.value = '❌ 导入失败（私钥与证书不匹配或原生存储异常）: ' + (e?.message || e);
  }
}

async function generateNewOperatorIdentity() {
  try {
    const generated = await generateOperatorIdentity('EC');
    if (generated) {
      securityConfig.value.hasOperatorKey = true;
      exportedOpPublicKey.value = generated.publicKeyPem;
      modalNotice.value = '✓ 已在手机安全区生成 EC 私钥，公钥已导出在下方，请复制给 ThinkPad 签发证书。';
    }
  } catch (e: any) {
    modalNotice.value = '生成失败: ' + (e?.message || e);
  }
}

async function doImportOperatorCert() {
  const cleanCert = normalizeCertPem(inputOpCertPem.value);
  if (!cleanCert) return;
  try {
    const res = await importOperatorCertificate(cleanCert);
    if (res && res.success) {
      securityConfig.value.operatorCertPem = cleanCert;
      inputOpCertPem.value = cleanCert;
      securityConfig.value.operatorCertFingerprint = res.operatorCertFingerprint;
      modalNotice.value = `✓ 客户端证书验证并导入成功！指纹: ${res.operatorCertFingerprint.slice(0, 16)}…`;
    }
  } catch (e: any) {
    modalNotice.value = '导入失败 (公钥与本机私钥不匹配或格式错误): ' + (e?.message || e);
  }
}

async function generateNewNodeIdentity() {
  try {
    const generated = await generateDeviceIdentity('EC', securityConfig.value.nodeId || undefined);
    if (generated) {
      securityConfig.value.hasNodeKey = true;
      if (generated.nodeId) securityConfig.value.nodeId = generated.nodeId;
      exportedNodePublicKey.value = generated.publicKeyPem;
      modalNotice.value = '✓ 已在手机安全区生成 Node EC 私钥，公钥已导出在下方。';
    }
  } catch (e: any) {
    modalNotice.value = 'Node 密钥生成失败: ' + (e?.message || e);
  }
}

async function doImportNodeCert() {
  const cleanCert = normalizeCertPem(inputNodeCertPem.value);
  if (!cleanCert) return;
  try {
    const res = await importNodeCertificate(cleanCert);
    if (res && res.success) {
      securityConfig.value.nodeCertPem = cleanCert;
      inputNodeCertPem.value = cleanCert;
      securityConfig.value.nodeCertFingerprint = res.nodeCertFingerprint;
      modalNotice.value = `✓ 手机 Node 证书导入成功！指纹: ${res.nodeCertFingerprint.slice(0, 16)}…`;
    }
  } catch (e: any) {
    modalNotice.value = 'Node 证书导入失败 (公钥与本机私钥不匹配或格式错误): ' + (e?.message || e);
  }
}

async function executeClearCredentials() {
  confirmClearPending.value = false;
  await clearCredentials('all');
  securityConfig.value.hasNodeKey = false;
  securityConfig.value.hasOperatorKey = false;
  securityConfig.value.nodeCertPem = '';
  securityConfig.value.operatorCertPem = '';
  securityConfig.value.nodeCertFingerprint = '';
  securityConfig.value.operatorCertFingerprint = '';
  inputOpCertPem.value = '';
  inputNodeCertPem.value = '';
  exportedOpPublicKey.value = '';
  exportedNodePublicKey.value = '';
  modalNotice.value = '本地凭据已安全清除。';
}

async function saveAndApply() {
  securityConfig.value.tenantId = (securityConfig.value.tenantId ?? '').trim();
  securityConfig.value.operatorCaCertPem = normalizeCertPem(securityConfig.value.operatorCaCertPem || '');
  securityConfig.value.serverCaCertPem = normalizeCertPem(securityConfig.value.serverCaCertPem || '');
  if (securityConfig.value.operatorCaCertPem && !securityConfig.value.serverCaCertPem) {
    securityConfig.value.serverCaCertPem = securityConfig.value.operatorCaCertPem;
  }
  try {
    await saveClusterSecurityConfig(securityConfig.value);
    switchEnvironment(
      securityConfig.value.useMtls ? 'custom' : 'real_swarm',
      securityConfig.value.operatorHttpsUrl,
      swarmState.videoStreamBaseUrl,
      securityConfig.value.nodeGrpcPort
    );
    requestClose();
  } catch (e: any) {
    modalNotice.value = '❌ 保存配置失败: ' + (e?.message || e);
  }
}
</script>
