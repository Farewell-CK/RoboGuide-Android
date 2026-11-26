import { registerPlugin } from '@capacitor/core';

export interface NodeStatus {
  connected: boolean;
  state: string;
  detail: string;
  nodeId: string;
  sessionId: string;
  leaseId: string;
  heartbeatCount: number;
  lastHeartbeatAckMs: number;
  endpoint: string;
  hasCameraPermission: boolean;
  /** Real Android battery/thermal readings; absent when the platform cannot supply them. */
  batteryPercent?: number;
  batteryCharging?: boolean;
  batteryVoltageV?: number;
  temperatureC?: number;
}

export interface ExecutionJournalRecord {
  execution_id: string;
  command_id: string;
  session_id: string;
  operation: string;
  parameters_json: string;
  phase: string;
  reason: string;
  artifact_digest?: string;
  artifact_path?: string;
  artifact_size?: number;
  created_at_ms: number;
  updated_at_ms: number;
}

export interface ManualCaptureResult {
  success: boolean;
  filePath?: string;
  digest?: string;
  sizeBytes?: number;
  mimeType?: string;
  timestampMs?: number;
  error?: string;
}

export interface ClusterMapBundleResponse {
  status: number;
  kind?: string;
  contentType?: string;
  bytesRead?: number;
  metaYaml?: string;
  occupancyYaml?: string;
  pngBase64?: string;
  pgmBase64?: string;
  jsonText?: string;
  rawBody?: string;
}

export interface HumanTaskPayload {
  executionId: string;
  operation: string;
  kind: 'capture' | 'verify_arrival' | 'assist';
  title: string;
  prompt: string;
  predicate?: string;
  relatedNodeId?: string;
  relatedRegion?: string;
  paramsJson?: string;
  createdAtMs: number;
}

export interface RespondHumanTaskResult {
  ok: boolean;
  phase?: string;
  digest?: string;
  filePath?: string;
  uploaded?: boolean;
  reason?: string;
  error?: string;
}

export interface ReferencePhotoResult {
  success: boolean;
  cancelled?: boolean;
  filePath?: string;
  digest?: string;
  sizeBytes?: number;
  mimeType?: string;
  timestampMs?: number;
  uploadedToCluster?: boolean;
  error?: string;
}

export interface PhoneNodePluginInterface {
  getNodeStatus(): Promise<NodeStatus>;
  connect(options: { host?: string; port?: number; artifactPort?: number; useMtls?: boolean; config?: any }): Promise<{ status: string; endpoint: string; useMtls?: boolean; nodeId?: string; artifactPort?: number }>;
  disconnect(): Promise<{ status: string }>;
  getJournalRecords(options?: { limit?: number }): Promise<{ records: ExecutionJournalRecord[] }>;
  requestCameraPermission(): Promise<{ granted: boolean }>;
  manualCapture(options?: { condition?: string }): Promise<ManualCaptureResult>;
  saveConfig(options: { config: any }): Promise<any>;
  getConfig(): Promise<any>;
  generateDeviceIdentity(options?: { algorithm?: 'EC' | 'RSA'; nodeId?: string }): Promise<{ nodeId: string; publicKeyPem: string; algorithm: string; hasNodeKey?: boolean }>;
  importNodeCertificate(options: { certPem: string }): Promise<{ success: boolean; nodeCertFingerprint: string }>;
  generateOperatorIdentity(options?: { algorithm?: 'EC' | 'RSA' }): Promise<{ publicKeyPem: string; algorithm: string; hasOperatorKey?: boolean }>;
  importOperatorCertificate(options: { certPem: string }): Promise<{ success: boolean; operatorCertFingerprint: string }>;
  clearCredentials(options?: { target?: 'node' | 'operator' | 'all' }): Promise<{ cleared: string }>;
  operatorRequest(options: { method: 'GET' | 'POST'; path: string; body?: any; idempotencyKey?: string }): Promise<{ status: number; data?: any; rawBody?: string; mimeType?: string; dataBase64?: string; sizeBytes?: number }>;
  fetchClusterMapBundle(options: { path: string }): Promise<ClusterMapBundleResponse>;
  readArtifactPreview(options: { path: string }): Promise<{ mimeType: string; dataBase64: string; sizeBytes: number }>;
  startCameraStream(): Promise<{ isStreaming: boolean; streamUrl: string }>;
  stopCameraStream(): Promise<{ isStreaming: boolean }>;
  getPendingHumanTasks(): Promise<{ tasks: HumanTaskPayload[] }>;
  respondHumanTask(options: { executionId: string; decision: 'confirm' | 'reject'; note?: string; attachCapture?: boolean }): Promise<RespondHumanTaskResult>;
  captureReferencePhoto(options?: { label?: string }): Promise<ReferencePhotoResult>;
  pickReferencePhoto(options?: { label?: string }): Promise<ReferencePhotoResult>;
  addListener(eventName: 'nodeStatusChanged', listenerFunc: (status: Partial<NodeStatus>) => void): Promise<any>;
  addListener(eventName: 'executionEvent', listenerFunc: (event: { executionId: string; phase: string; reason: string }) => void): Promise<any>;
  addListener(eventName: 'humanTaskReceived', listenerFunc: (task: HumanTaskPayload) => void): Promise<any>;
  addListener(eventName: 'humanTaskResolved', listenerFunc: (event: { executionId: string; phase: string }) => void): Promise<any>;
}

// Fallback for non-Android browser development
const WebPhoneNode: PhoneNodePluginInterface = {
  async getNodeStatus() {
    return {
      connected: false,
      state: 'WEB_PREVIEW',
      detail: 'Running in browser without Android native runtime',
      nodeId: 'node-phone-web-preview',
      sessionId: '',
      leaseId: '',
      heartbeatCount: 0,
      lastHeartbeatAckMs: 0,
      endpoint: '127.0.0.1:50051',
      hasCameraPermission: false,
    };
  },
  async connect(options) {
    return { status: 'web_preview_connect', endpoint: `${options.host || '127.0.0.1'}:${options.port || 50051}`, useMtls: options.useMtls };
  },
  async disconnect() {
    return { status: 'web_preview_disconnect' };
  },
  async getJournalRecords() {
    return { records: [] };
  },
  async requestCameraPermission() {
    return { granted: false };
  },
  async manualCapture() {
    return { success: false, error: 'Camera not available on web preview' };
  },
  async saveConfig(options) {
    return options.config;
  },
  async getConfig() {
    return {};
  },
  async generateDeviceIdentity(options) {
    return { nodeId: options?.nodeId || 'node-phone-mock', publicKeyPem: '-----BEGIN PUBLIC KEY-----\nMOCK\n-----END PUBLIC KEY-----', algorithm: options?.algorithm || 'EC', hasNodeKey: true };
  },
  async importNodeCertificate(options) {
    return { success: true, nodeCertFingerprint: 'mock-node-cert-fp' };
  },
  async generateOperatorIdentity(options) {
    return { publicKeyPem: '-----BEGIN PUBLIC KEY-----\nMOCK\n-----END PUBLIC KEY-----', algorithm: options?.algorithm || 'EC', hasOperatorKey: true };
  },
  async importOperatorCertificate(options) {
    return { success: true, operatorCertFingerprint: 'mock-op-cert-fp' };
  },
  async clearCredentials(options) {
    return { cleared: options?.target || 'all' };
  },
  async operatorRequest(options) {
    const res = await fetch(`http://127.0.0.1:8080${options.path}`, {
      method: options.method,
      headers: { 'Content-Type': 'application/json' },
      body: options.body ? JSON.stringify(options.body) : undefined
    }).catch(() => null);
    if (!res) return { status: 0, data: null };
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  },
  async fetchClusterMapBundle() {
    return { status: 0, rawBody: 'Cluster map streaming requires Android native runtime' };
  },
  async readArtifactPreview() {
    throw new Error('Artifact preview requires the Android native runtime');
  },
  async startCameraStream() {
    return { isStreaming: false, streamUrl: '' };
  },
  async stopCameraStream() {
    return { isStreaming: false };
  },
  async getPendingHumanTasks() {
    return { tasks: [] };
  },
  async respondHumanTask() {
    return { ok: false, error: 'Human task response requires the Android native runtime' };
  },
  async captureReferencePhoto() {
    return { success: false, error: 'Reference photo capture requires the Android native runtime' };
  },
  async pickReferencePhoto() {
    return { success: false, error: 'Gallery picker requires Android native runtime' };
  },
  async addListener() {
    return { remove: () => {} };
  },
};

export const PhoneNode = registerPlugin<PhoneNodePluginInterface>('PhoneNode', {
  web: () => WebPhoneNode,
});
