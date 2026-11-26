package com.syswonder.roboguide.hub;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.hardware.camera2.CameraManager;
import android.media.ExifInterface;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import javax.net.ssl.HttpsURLConnection;

import io.grpc.ManagedChannel;
import io.grpc.okhttp.OkHttpChannelBuilder;
import io.grpc.stub.StreamObserver;
import roboguide.node.v0_4.RoboguideNode;

/**
 * Formal RoboGuide Node Session Manager for Android Phone.
 * Implements bidirectional gRPC streaming protocol (roboguide.node-protocol/v0.4),
 * Hello -> Welcome -> Register -> Registered -> Heartbeat lifecycle,
 * Command receipt persistence, idempotency verification, system.ping and observation.acquire tasks,
 * Session restart/reconnection snapshot reconciliation, and Controller CAS artifact upload.
 */
public class PhoneNodeManager {
    private static final String TAG = "PhoneNodeManager";

    public static final String PROTOCOL_VERSION = "roboguide.node-protocol/v0.4";
    public static final String NODE_CONTRACT_VERSION = "roboguide.node.v0.6";

    static final String STATE_EXPORT_BATTERY = "phone-battery";
    static final String STATE_EXPORT_CONNECTIVITY = "phone-connectivity";
    static final long STATE_PUBLISH_INTERVAL_MS = 10_000L;

    public enum NodeState {
        DISCONNECTED,
        CONNECTING,
        HELLO_SENT,
        REGISTERING,
        REGISTERED,
        STREAMING,
        ERROR
    }

    public interface StatusListener {
        void onStatusChanged(NodeState state, String detail);
        void onExecutionEvent(String executionId, String phase, String reason);
    }

    public static class PendingHumanTask {
        public final String executionId;
        public final String operation;
        public final String kind; // "capture" | "verify_arrival" | "assist"
        public final String title;
        public final String prompt;
        public final String predicate;
        public final String relatedNodeId;
        public final String relatedRegion;
        public final String paramsJson;
        public final long createdAtMs;

        public PendingHumanTask(
                String executionId,
                String operation,
                String kind,
                String title,
                String prompt,
                String predicate,
                String relatedNodeId,
                String relatedRegion,
                String paramsJson,
                long createdAtMs) {
            this.executionId = executionId;
            this.operation = operation;
            this.kind = kind;
            this.title = title;
            this.prompt = prompt;
            this.predicate = predicate;
            this.relatedNodeId = relatedNodeId;
            this.relatedRegion = relatedRegion;
            this.paramsJson = paramsJson;
            this.createdAtMs = createdAtMs;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("executionId", executionId);
                obj.put("operation", operation);
                obj.put("kind", kind);
                obj.put("title", title);
                obj.put("prompt", prompt);
                if (predicate != null && !predicate.isEmpty()) obj.put("predicate", predicate);
                if (relatedNodeId != null && !relatedNodeId.isEmpty()) obj.put("relatedNodeId", relatedNodeId);
                if (relatedRegion != null && !relatedRegion.isEmpty()) obj.put("relatedRegion", relatedRegion);
                obj.put("paramsJson", paramsJson != null ? paramsJson : "{}");
                obj.put("createdAtMs", createdAtMs);
            } catch (Exception ignored) {}
            return obj;
        }
    }

    public interface HumanTaskListener {
        void onHumanTaskReceived(PendingHumanTask task);
        void onHumanTaskResolved(String executionId, String phase);
    }

    private static PhoneNodeManager instance;

    public static synchronized PhoneNodeManager getInstance(Context context) {
        if (instance == null) {
            instance = new PhoneNodeManager(context.getApplicationContext());
            if (context != null) {
                instance.currentConfig = PhoneNodeConfig.load(context);
                if (instance.currentConfig != null && instance.currentConfig.nodeId != null && !instance.currentConfig.nodeId.trim().isEmpty()) {
                    instance.nodeId = instance.currentConfig.nodeId.trim();
                }
            }
            if (instance.journal != null) {
                List<PhoneNodeJournal.ExecutionRecord> recovered = instance.journal.reconcileInterruptedExecutions();
                if (!recovered.isEmpty()) {
                    Log.i(TAG, "Process restart recovery reconciled " + recovered.size() + " in-flight executions to UNKNOWN/COMPLETED");
                }
            }
        }
        return instance;
    }

    private final Context context;
    private final PhoneNodeJournal journal;
    private Handler mainHandler;
    private final ScheduledExecutorService scheduler = Executors.newScheduledThreadPool(4);
    private final Map<String, Future<?>> activeExecutionTasks = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, PendingHumanTask> pendingHumanTasks = new ConcurrentHashMap<>();

    private synchronized Handler getMainHandler() {
        if (mainHandler == null) {
            try {
                Looper looper = Looper.getMainLooper();
                if (looper != null) {
                    mainHandler = new Handler(looper);
                }
            } catch (Throwable ignored) {}
        }
        return mainHandler;
    }

    private ManagedChannel channel;
    private StreamObserver<RoboguideNode.NodeMessage> requestObserver;
    private ScheduledFuture<?> heartbeatFuture;
    private ScheduledFuture<?> stateFuture;
    private ScheduledFuture<?> reconnectFuture;

    private String targetHost = "10.0.2.2";
    private int targetPort = 50051;
    private int artifactPort = 8090;
    private boolean autoReconnect = true;
    private int reconnectBackoffSeconds = 2;

    private NodeState currentState = NodeState.DISCONNECTED;
    private String currentDetail = "Not connected";
    private String nodeId;
    private String sessionId = "";
    private String leaseId = "";
    private long heartbeatIntervalMs = 5000;
    private long leaseDurationMs = 15000;
    private long lastHeartbeatAckMs = 0;
    private long heartbeatCount = 0;
    private final AtomicLong sequenceGenerator;
    private final AtomicLong connectionGeneration = new AtomicLong(0);
    private final AtomicBoolean isConnecting = new AtomicBoolean(false);
    private PhoneNodeConfig currentConfig;

    private StatusListener statusListener;
    private HumanTaskListener humanTaskListener;

    public void setHumanTaskListener(HumanTaskListener listener) {
        this.humanTaskListener = listener;
    }

    public List<PendingHumanTask> getPendingHumanTasks() {
        List<PendingHumanTask> list = new ArrayList<>(pendingHumanTasks.values());
        list.sort((a, b) -> Long.compare(b.createdAtMs, a.createdAtMs));
        return list;
    }

    public PhoneNodeManager(Context context, PhoneNodeJournal journal) {
        this.context = context;
        this.journal = journal;
        this.nodeId = journal.getOrGenerateNodeId();
        long maxSeq = journal.getMaxPersistedSequence();
        this.sequenceGenerator = new AtomicLong(Math.max(maxSeq + 1, 1L));
        Log.i(TAG, "Initialized PhoneNodeManager: nodeId=" + nodeId + ", initialSequence=" + sequenceGenerator.get());
    }

    public List<PhoneNodeJournal.ExecutionRecord> recoverInterruptedExecutions() {
        if (journal != null) {
            return journal.reconcileInterruptedExecutions();
        }
        return Collections.emptyList();
    }

    private PhoneNodeManager(Context context) {
        this(context, PhoneNodeJournal.getInstance(context));
    }

    public synchronized long getSequence() {
        return sequenceGenerator.get();
    }

    public void setStatusListener(StatusListener listener) {
        this.statusListener = listener;
    }

    public synchronized String getNodeId() {
        return nodeId;
    }

    public synchronized String getSessionId() {
        return sessionId;
    }

    public synchronized String getLeaseId() {
        return leaseId;
    }

    public synchronized NodeState getState() {
        return currentState;
    }

    public synchronized String getDetail() {
        return currentDetail;
    }

    public synchronized long getHeartbeatCount() {
        return heartbeatCount;
    }

    public synchronized long getLastHeartbeatAckMs() {
        return lastHeartbeatAckMs;
    }

    public synchronized String getTargetEndpoint() {
        return targetHost + ":" + targetPort;
    }

    public synchronized int getArtifactPort() {
        return artifactPort;
    }

    public synchronized void setArtifactPort(int port) {
        this.artifactPort = port;
    }

    public synchronized void connect(String host, int port) {
        connect(host, port, this.artifactPort);
    }

    public synchronized void connect(String host, int port, int artifactPort) {
        PhoneNodeConfig cfg = this.currentConfig != null ? this.currentConfig : new PhoneNodeConfig();
        cfg.nodeGrpcHost = host;
        cfg.nodeGrpcPort = port;
        cfg.artifactHttpsUrl = "http://" + host + ":" + artifactPort;
        connectWithConfig(cfg);
    }

    static boolean isActiveOrHandshaking(NodeState state) {
        return state == NodeState.CONNECTING
                || state == NodeState.HELLO_SENT
                || state == NodeState.REGISTERING
                || state == NodeState.REGISTERED
                || state == NodeState.STREAMING;
    }

    private static boolean sameTrimmed(String a, String b) {
        String sa = a == null ? "" : a.trim();
        String sb = b == null ? "" : b.trim();
        return sa.equals(sb);
    }

    static boolean isSameConnectionConfig(
            PhoneNodeConfig current,
            PhoneNodeConfig next,
            String currentHost,
            int currentPort,
            String currentNodeId) {
        if (next == null) return false;
        String nextHost = (next.nodeGrpcHost != null && !next.nodeGrpcHost.isEmpty())
                ? next.nodeGrpcHost
                : currentHost;
        int nextPort = next.nodeGrpcPort > 0 ? next.nodeGrpcPort : currentPort;
        String nextNodeId = (next.nodeId != null && !next.nodeId.trim().isEmpty())
                ? next.nodeId.trim()
                : currentNodeId;
        boolean prevMtls = current != null && current.useMtls;
        if (!sameTrimmed(nextHost, currentHost)
                || nextPort != currentPort
                || !sameTrimmed(nextNodeId, currentNodeId)
                || next.useMtls != prevMtls) {
            return false;
        }
        if (!next.useMtls) {
            return true;
        }
        if (current == null) {
            return false;
        }
        return sameTrimmed(current.tlsServerName, next.tlsServerName)
                && sameTrimmed(current.serverCaCertPem, next.serverCaCertPem)
                && sameTrimmed(current.nodeCertPem, next.nodeCertPem)
                && sameTrimmed(current.nodeKeyPem, next.nodeKeyPem);
    }

    public synchronized void connectWithConfig(PhoneNodeConfig config) {
        boolean sameConfig = isSameConnectionConfig(
                this.currentConfig, config, this.targetHost, this.targetPort, this.nodeId);

        this.currentConfig = config;
        if (config.nodeGrpcHost != null && !config.nodeGrpcHost.isEmpty()) {
            this.targetHost = config.nodeGrpcHost;
        }
        if (config.nodeGrpcPort > 0) {
            this.targetPort = config.nodeGrpcPort;
        }
        if (config.nodeId != null && !config.nodeId.trim().isEmpty()) {
            this.nodeId = config.nodeId.trim();
        }
        this.autoReconnect = true;
        this.reconnectBackoffSeconds = 2;

        if (sameConfig && (isConnecting.get() || isActiveOrHandshaking(currentState))) {
            Log.i(TAG, "Ignoring duplicate connectWithConfig while already " + currentState
                    + " for " + targetHost + ":" + targetPort);
            return;
        }
        if (!sameConfig && isActiveOrHandshaking(currentState)) {
            closeSession("Reconnecting with updated config");
        }
        startSession();
    }

    public synchronized PhoneNodeConfig getCurrentConfig() {
        return currentConfig;
    }

    public synchronized void disconnect() {
        this.autoReconnect = false;
        closeSession("Disconnected by user");
        PhoneNodeForegroundService.stop(this.context);
    }

    private synchronized void updateState(NodeState newState, String detail) {
        this.currentState = newState;
        this.currentDetail = detail;
        Log.i(TAG, "State -> " + newState + " (" + detail + ")");
        if (newState == NodeState.CONNECTING || newState == NodeState.REGISTERED || newState == NodeState.STREAMING) {
            PhoneNodeForegroundService.startOrUpdate(this.context, this.nodeId, newState.name(), detail);
        } else if (newState == NodeState.DISCONNECTED && !this.autoReconnect) {
            PhoneNodeForegroundService.stop(this.context);
        }
        if (statusListener != null) {
            Handler h = getMainHandler();
            if (h != null) {
                h.post(() -> statusListener.onStatusChanged(newState, detail));
            } else {
                statusListener.onStatusChanged(newState, detail);
            }
        }
    }

    private synchronized void startSession() {
        if (isConnecting.get() || isActiveOrHandshaking(currentState)) {
            return;
        }
        if (reconnectFuture != null) {
            reconnectFuture.cancel(false);
            reconnectFuture = null;
        }
        final long sessionGen = connectionGeneration.incrementAndGet();
        isConnecting.set(true);
        updateState(NodeState.CONNECTING, "Connecting to " + targetHost + ":" + targetPort);

        try {
            if (heartbeatFuture != null) {
                heartbeatFuture.cancel(true);
                heartbeatFuture = null;
            }

            if (channel != null && !channel.isShutdown()) {
                channel.shutdownNow();
            }

            Network preferredNetwork = LanNetworkRouter.resolvePreferredNetwork(context, targetHost);
            OkHttpChannelBuilder builder = OkHttpChannelBuilder.forAddress(targetHost, targetPort)
                    .keepAliveTime(10, TimeUnit.SECONDS)
                    .keepAliveTimeout(5, TimeUnit.SECONDS);
            if (preferredNetwork != null) {
                builder.socketFactory(preferredNetwork.getSocketFactory());
            }

            if (currentConfig != null && currentConfig.useMtls) {
                try {
                    PhoneNodeSecurityHelper.SslBundle bundle = PhoneNodeSecurityHelper.buildSslBundle(
                            currentConfig.serverCaCertPem,
                            currentConfig.nodeCertPem,
                            currentConfig.nodeKeyPem);
                    builder.sslSocketFactory(LanNetworkRouter.bindToNetwork(bundle.socketFactory, preferredNetwork));
                    if (currentConfig.tlsServerName != null && !currentConfig.tlsServerName.trim().isEmpty()) {
                        builder.overrideAuthority(currentConfig.tlsServerName.trim());
                    }
                    Log.i(TAG, "Configured OkHttp channel with native mTLS for " + targetHost + ":" + targetPort);
                } catch (Exception tlsEx) {
                    Log.e(TAG, "Failed to initialize mTLS SSLContext, aborting connection", tlsEx);
                    updateState(NodeState.ERROR, "mTLS initialization failed: " + tlsEx.getMessage());
                    isConnecting.set(false);
                    return;
                }
            } else {
                builder.usePlaintext();
                Log.i(TAG, "Configured OkHttp channel with plaintext (trusted loopback) for " + targetHost + ":" + targetPort);
            }

            channel = builder.build();

            RoboGuideNodeProtocolGrpc.RoboGuideNodeProtocolStub stub = RoboGuideNodeProtocolGrpc.newStub(channel);

            requestObserver = stub.nodeSession(new StreamObserver<RoboguideNode.ServerMessage>() {
                @Override
                public void onNext(RoboguideNode.ServerMessage serverMessage) {
                    if (sessionGen != connectionGeneration.get()) return;
                    handleServerMessage(serverMessage);
                }

                @Override
                public void onError(Throwable t) {
                    if (sessionGen != connectionGeneration.get()) {
                        Log.i(TAG, "Ignoring stale stream error for superseded session generation " + sessionGen);
                        return;
                    }
                    Log.e(TAG, "NodeSession stream error: " + t.getMessage(), t);
                    handleStreamClosed("Stream error: " + t.getMessage());
                }

                @Override
                public void onCompleted() {
                    if (sessionGen != connectionGeneration.get()) {
                        Log.i(TAG, "Ignoring stale stream completion for superseded session generation " + sessionGen);
                        return;
                    }
                    Log.i(TAG, "NodeSession stream completed by server");
                    handleStreamClosed("Stream closed by server");
                }
            });

            isConnecting.set(false);
            sendHello();

        } catch (Exception e) {
            isConnecting.set(false);
            Log.e(TAG, "Failed to start NodeSession", e);
            handleStreamClosed("Connection initialization failed: " + e.getMessage());
        }
    }

    private synchronized void closeSession(String reason) {
        connectionGeneration.incrementAndGet();
        if (reconnectFuture != null) {
            reconnectFuture.cancel(false);
            reconnectFuture = null;
        }
        if (heartbeatFuture != null) {
            heartbeatFuture.cancel(true);
            heartbeatFuture = null;
        }
        if (stateFuture != null) {
            stateFuture.cancel(true);
            stateFuture = null;
        }
        if (requestObserver != null) {
            try {
                requestObserver.onCompleted();
            } catch (Exception ignored) {}
            requestObserver = null;
        }
        if (channel != null && !channel.isShutdown()) {
            channel.shutdownNow();
            channel = null;
        }
        sessionId = "";
        leaseId = "";
        isConnecting.set(false);
        updateState(NodeState.DISCONNECTED, reason);
    }

    private synchronized void handleStreamClosed(String reason) {
        if (reason != null) {
            String lower = reason.toLowerCase();
            if (lower.contains("unauthenticated") || lower.contains("permission_denied")
                    || lower.contains("not admitted") || lower.contains("revoked")) {
                Log.w(TAG, "Halting auto-reconnect due to node credential rejection: " + reason);
                this.autoReconnect = false;
            }
        }
        closeSession(reason);
        if (autoReconnect) {
            int delay = reconnectBackoffSeconds;
            reconnectBackoffSeconds = Math.min(reconnectBackoffSeconds * 2, 30);
            Log.i(TAG, "Scheduling auto-reconnect in " + delay + "s");
            if (reconnectFuture != null) {
                reconnectFuture.cancel(false);
            }
            reconnectFuture = scheduler.schedule(() -> {
                synchronized (PhoneNodeManager.this) {
                    if (!autoReconnect) return;
                    startSession();
                }
            }, delay, TimeUnit.SECONDS);
        }
    }

    private synchronized void sendHello() {
        if (requestObserver == null) return;
        updateState(NodeState.HELLO_SENT, "Sending Hello handshake");

        RoboguideNode.Hello hello = RoboguideNode.Hello.newBuilder()
                .setNodeId(nodeId)
                .addProtocolVersions(PROTOCOL_VERSION)
                .addNodeContractVersions(NODE_CONTRACT_VERSION)
                .build();

        RoboguideNode.NodeMessage msg = RoboguideNode.NodeMessage.newBuilder()
                .setHello(hello)
                .build();

        try {
            requestObserver.onNext(msg);
        } catch (Exception e) {
            Log.e(TAG, "Failed to send Hello", e);
            handleStreamClosed("Failed to send Hello: " + e.getMessage());
        }
    }

    private synchronized void handleServerMessage(RoboguideNode.ServerMessage message) {
        switch (message.getMessageCase()) {
            case WELCOME:
                handleWelcome(message.getWelcome());
                break;
            case REGISTERED:
                handleRegistered(message.getRegistered());
                break;
            case EXECUTE:
                handleExecute(message.getExecute());
                break;
            case CANCEL:
                handleCancel(message.getCancel());
                break;
            case ACK:
                handleAck(message.getAck());
                break;
            case ERROR:
                handleProtocolError(message.getError());
                break;
            default:
                Log.w(TAG, "Unhandled server message case: " + message.getMessageCase());
                break;
        }
    }

    private synchronized void handleWelcome(RoboguideNode.Welcome welcome) {
        Log.i(TAG, "Received Welcome: protocol=" + welcome.getSelectedProtocolVersion() +
                ", contract=" + welcome.getSelectedNodeContractVersion() +
                ", hb=" + welcome.getHeartbeatIntervalMs() + "ms, lease=" + welcome.getLeaseDurationMs() + "ms");

        if (!PROTOCOL_VERSION.equals(welcome.getSelectedProtocolVersion()) ||
                !NODE_CONTRACT_VERSION.equals(welcome.getSelectedNodeContractVersion())) {
            Log.e(TAG, "Incompatible protocol or contract version negotiated");
            handleStreamClosed("Incompatible version: " + welcome.getSelectedProtocolVersion());
            return;
        }

        this.heartbeatIntervalMs = Math.max(welcome.getHeartbeatIntervalMs(), 1000);
        this.leaseDurationMs = welcome.getLeaseDurationMs();
        updateState(NodeState.REGISTERING, "Sending formal Node registration");

        sendRegister();
    }

    RoboguideNode.NodeRegistration buildNodeRegistration() {
        String effectiveNodeId = (nodeId != null && !nodeId.trim().isEmpty())
                ? nodeId.trim()
                : "node-phone-unconfigured";

        RoboguideNode.LocalRuntime runtime = RoboguideNode.LocalRuntime.newBuilder()
                .setName("roboguide-android-hub")
                .setVersion("1.0.0")
                .build();

        RoboguideNode.LocalSystemDescriptor localSystem = RoboguideNode.LocalSystemDescriptor.newBuilder()
                .setId("mobile-system")
                .setRuntime(runtime)
                .build();

        // 1. system.ping@v1 capability & operation (kind = "compute")
        RoboguideNode.CapabilityProfile pingProfile = RoboguideNode.CapabilityProfile.newBuilder()
                .setContract("system.ping@v1")
                .setKind("compute")
                .setLocalSystemId("mobile-system")
                .setReady(true)
                .build();

        RoboguideNode.OperationRef pingOpRef = RoboguideNode.OperationRef.newBuilder()
                .setNamespace("system")
                .setName("ping")
                .setVersion("v1")
                .build();

        RoboguideNode.OperationSupport pingOp = RoboguideNode.OperationSupport.newBuilder()
                .setOperation(pingOpRef)
                .setLocalSystemId("mobile-system")
                .build();

        // 2. Dynamic camera availability check: do NOT report ready=true if permission or hardware is missing
        boolean hasCameraPermission = context != null &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        boolean cameraHardwareAvailable = false;
        if (context != null) {
            try {
                CameraManager cm = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
                if (cm != null && cm.getCameraIdList().length > 0) {
                    cameraHardwareAvailable = true;
                }
            } catch (Exception ignored) {}
        }
        boolean cameraReady = hasCameraPermission && cameraHardwareAvailable;

        RoboguideNode.CapabilityProfile obsProfile = RoboguideNode.CapabilityProfile.newBuilder()
                .setContract("observation.acquire@v1")
                .setKind("observation")
                .setLocalSystemId("mobile-system")
                .setReady(cameraReady)
                .build();

        RoboguideNode.OperationRef obsOpRef = RoboguideNode.OperationRef.newBuilder()
                .setNamespace("observation")
                .setName("acquire")
                .setVersion("v1")
                .build();

        RoboguideNode.OperationSupport obsOp = RoboguideNode.OperationSupport.newBuilder()
                .setOperation(obsOpRef)
                .setLocalSystemId("mobile-system")
                .build();

        // 3. Human onsite arrival verification (aligned with ThinkPad capability-catalog.map-sharing.json)
        RoboguideNode.CapabilityProfile verifyArrivalProfile = RoboguideNode.CapabilityProfile.newBuilder()
                .setContract("observation.patrol.verify-arrival@v1")
                .setKind("observation")
                .setLocalSystemId("mobile-system")
                .setReady(true)
                .build();

        RoboguideNode.OperationRef verifyArrivalOpRef = RoboguideNode.OperationRef.newBuilder()
                .setNamespace("observation.patrol")
                .setName("verify-arrival")
                .setVersion("v1")
                .build();

        RoboguideNode.OperationSupport verifyArrivalOp = RoboguideNode.OperationSupport.newBuilder()
                .setOperation(verifyArrivalOpRef)
                .setLocalSystemId("mobile-system")
                .build();

        // 4. Human-in-the-loop physical assistance & onsite confirmation
        RoboguideNode.CapabilityProfile assistProfile = RoboguideNode.CapabilityProfile.newBuilder()
                .setContract("human.assist@v1")
                .setKind("compute")
                .setLocalSystemId("mobile-system")
                .setReady(true)
                .build();

        RoboguideNode.OperationRef assistOpRef = RoboguideNode.OperationRef.newBuilder()
                .setNamespace("human")
                .setName("assist")
                .setVersion("v1")
                .build();

        RoboguideNode.OperationSupport assistOp = RoboguideNode.OperationSupport.newBuilder()
                .setOperation(assistOpRef)
                .setLocalSystemId("mobile-system")
                .build();

        // Resources (kind must be "space" | "compute" | "time")
        RoboguideNode.Resource pingResource = RoboguideNode.Resource.newBuilder()
                .setId(effectiveNodeId + ":compute:local")
                .setKind("compute")
                .setCapacity(1)
                .setLocalSystemId("mobile-system")
                .build();

        RoboguideNode.Resource cameraResource = RoboguideNode.Resource.newBuilder()
                .setId(effectiveNodeId + ":compute:camera")
                .setKind("compute")
                .setCapacity(1)
                .setLocalSystemId("mobile-system")
                .build();

        RoboguideNode.Resource humanResource = RoboguideNode.Resource.newBuilder()
                .setId(effectiveNodeId + ":compute:human")
                .setKind("compute")
                .setCapacity(1)
                .setLocalSystemId("mobile-system")
                .build();

        // Reported (self-observed) device state channels; values come only from real Android APIs.
        RoboguideNode.StateExportDescriptor batteryExport = RoboguideNode.StateExportDescriptor.newBuilder()
                .setExportId(STATE_EXPORT_BATTERY)
                .setLocalSystemId("mobile-system")
                .setObjectClass(RoboguideNode.StateObjectClass.NODE)
                .setObjectType("device.battery")
                .setObjectId(effectiveNodeId)
                .setSemantic(RoboguideNode.StateSemantic.REPORTED)
                .setPayloadSchema("android.battery/v1")
                .setValidForMs(STATE_PUBLISH_INTERVAL_MS * 3)
                .build();
        RoboguideNode.StateExportDescriptor connectivityExport = RoboguideNode.StateExportDescriptor.newBuilder()
                .setExportId(STATE_EXPORT_CONNECTIVITY)
                .setLocalSystemId("mobile-system")
                .setObjectClass(RoboguideNode.StateObjectClass.NODE)
                .setObjectType("device.connectivity")
                .setObjectId(effectiveNodeId)
                .setSemantic(RoboguideNode.StateSemantic.REPORTED)
                .setPayloadSchema("android.connectivity/v1")
                .setValidForMs(STATE_PUBLISH_INTERVAL_MS * 3)
                .build();

        return RoboguideNode.NodeRegistration.newBuilder()
                .setNodeId(effectiveNodeId)
                .setNodeContractVersion(NODE_CONTRACT_VERSION)
                .addLocalSystems(localSystem)
                .addCapabilityProfiles(pingProfile)
                .addCapabilityProfiles(obsProfile)
                .addCapabilityProfiles(verifyArrivalProfile)
                .addCapabilityProfiles(assistProfile)
                .addOperationSupport(pingOp)
                .addOperationSupport(obsOp)
                .addOperationSupport(verifyArrivalOp)
                .addOperationSupport(assistOp)
                .addResources(pingResource)
                .addResources(cameraResource)
                .addResources(humanResource)
                .addStateExports(batteryExport)
                .addStateExports(connectivityExport)
                .build();
    }

    private synchronized void sendRegister() {
        if (requestObserver == null) return;

        RoboguideNode.NodeRegistration reg = buildNodeRegistration();

        RoboguideNode.Register regMsg = RoboguideNode.Register.newBuilder()
                .setRegistration(reg)
                .build();

        RoboguideNode.NodeMessage msg = RoboguideNode.NodeMessage.newBuilder()
                .setRegister(regMsg)
                .build();

        try {
            requestObserver.onNext(msg);
        } catch (Exception e) {
            Log.e(TAG, "Failed to send Register", e);
            handleStreamClosed("Failed to send Register: " + e.getMessage());
        }
    }

    private synchronized void handleRegistered(RoboguideNode.Registered registered) {
        this.sessionId = registered.getSessionId();
        this.leaseId = registered.getLeaseId();
        this.reconnectBackoffSeconds = 2;
        updateState(NodeState.STREAMING, "Registered (session=" + sessionId + ")");
        Log.i(TAG, "Registration accepted: session=" + sessionId + ", lease=" + leaseId);

        // Replay durable execution snapshots to Controller for session reconciliation
        replaySnapshots();

        startHeartbeatLoop();
        startStateLoop();
    }

    private synchronized void startStateLoop() {
        if (stateFuture != null) {
            stateFuture.cancel(true);
        }
        stateFuture = scheduler.scheduleAtFixedRate(this::sendStateObservations,
                1000, STATE_PUBLISH_INTERVAL_MS, TimeUnit.MILLISECONDS);
    }

    /** Publishes real battery/link readings as REPORTED node state; skips channels with no reading. */
    private synchronized void sendStateObservations() {
        if (requestObserver == null || currentState != NodeState.STREAMING) {
            return;
        }
        try {
            long now = System.currentTimeMillis();
            RoboguideNode.StateObservationBatch.Builder batch = RoboguideNode.StateObservationBatch.newBuilder()
                    .setSessionId(sessionId);

            PhoneDeviceTelemetry.Battery battery = PhoneDeviceTelemetry.readBattery(context);
            if (battery != null) {
                batch.addObservations(RoboguideNode.StateObservation.newBuilder()
                        .setExportId(STATE_EXPORT_BATTERY)
                        .setJsonValue(com.google.protobuf.ByteString.copyFromUtf8(battery.toJson().toString()))
                        .setHasSourceObservedAt(true)
                        .setSourceObservedAtMs(now)
                        .build());
            }
            JSONObject link = PhoneDeviceTelemetry.readConnectivity(context);
            if (link != null) {
                batch.addObservations(RoboguideNode.StateObservation.newBuilder()
                        .setExportId(STATE_EXPORT_CONNECTIVITY)
                        .setJsonValue(com.google.protobuf.ByteString.copyFromUtf8(link.toString()))
                        .setHasSourceObservedAt(true)
                        .setSourceObservedAtMs(now)
                        .build());
            }
            if (batch.getObservationsCount() == 0) {
                return;
            }
            batch.setSequence(sequenceGenerator.getAndIncrement());
            requestObserver.onNext(RoboguideNode.NodeMessage.newBuilder()
                    .setStateObservationBatch(batch.build())
                    .build());
        } catch (Exception e) {
            Log.w(TAG, "Failed to publish state observations: " + e.getMessage());
        }
    }

    private void replaySnapshots() {
        List<PhoneNodeJournal.ExecutionRecord> records = journal.getReconcilableExecutions();
        Log.i(TAG, "Replaying " + records.size() + " execution snapshots to Controller for session reconciliation");
        for (PhoneNodeJournal.ExecutionRecord r : records) {
            long lastSeq = Math.max(journal.getLatestSequence(r.executionId), 1L);
            RoboguideNode.ExecutionPhase phase = parsePhase(r.phase);
            RoboguideNode.ExecutionSnapshot snapshot = RoboguideNode.ExecutionSnapshot.newBuilder()
                    .setSessionId(sessionId)
                    .setExecutionId(r.executionId)
                    .setLastSequence(lastSeq)
                    .setPhase(phase)
                    .setReason(r.reason != null ? r.reason : "")
                    .build();

            sendNodeMessage(RoboguideNode.NodeMessage.newBuilder().setExecutionSnapshot(snapshot).build());
        }
    }

    private synchronized void startHeartbeatLoop() {
        if (heartbeatFuture != null) {
            heartbeatFuture.cancel(true);
        }

        long interval = Math.min(heartbeatIntervalMs / 2, 4000);
        heartbeatFuture = scheduler.scheduleAtFixedRate(this::sendHeartbeat, 500, interval, TimeUnit.MILLISECONDS);
    }

    private synchronized void sendHeartbeat() {
        if (requestObserver == null || currentState != NodeState.STREAMING) {
            return;
        }

        long seq = sequenceGenerator.getAndIncrement();
        RoboguideNode.NodeStatus status = RoboguideNode.NodeStatus.newBuilder()
                .setHealth("online")
                .setDetail("Android Phone Node operational")
                .build();

        RoboguideNode.Heartbeat hb = RoboguideNode.Heartbeat.newBuilder()
                .setSessionId(sessionId)
                .setLeaseId(leaseId)
                .setSequence(seq)
                .setStatus(status)
                .build();

        RoboguideNode.NodeMessage msg = RoboguideNode.NodeMessage.newBuilder()
                .setHeartbeat(hb)
                .build();

        try {
            requestObserver.onNext(msg);
            heartbeatCount++;
        } catch (Exception e) {
            Log.e(TAG, "Failed to send Heartbeat seq=" + seq, e);
        }
    }

    private synchronized void handleAck(RoboguideNode.Ack ack) {
        this.lastHeartbeatAckMs = System.currentTimeMillis();
        Log.d(TAG, "Received Server Ack sequence=" + ack.getSequence());
    }

    private synchronized void handleProtocolError(RoboguideNode.ProtocolError error) {
        Log.e(TAG, "Received ProtocolError from Controller: [" + error.getCode() + "] " + error.getReason());
        updateState(NodeState.ERROR, "Controller error: " + error.getReason());
    }

    private void handleExecute(RoboguideNode.Execute execute) {
        String executionId = execute.getExecutionId();
        String commandId = execute.getCommandId();

        Log.i(TAG, "Received Execute: execution=" + executionId + ", command=" + commandId);

        // 1. Extract canonical operation and preserve scalar typed parameters
        RoboguideNode.CanonicalInvocation invocation = execute.getInvocation();
        String operation = "";
        String paramsJson = "{}";

        if (invocation.hasIntent() && invocation.getIntent().hasOperation()) {
            RoboguideNode.OperationRef op = invocation.getIntent().getOperation();
            operation = op.getNamespace() + "." + op.getName() + "@" + op.getVersion();
        } else if (!invocation.getCapabilityContract().isEmpty()) {
            operation = invocation.getCapabilityContract();
        }

        try {
            JSONObject pObj = new JSONObject();
            for (Map.Entry<String, RoboguideNode.ScalarValue> entry : invocation.getParametersMap().entrySet()) {
                putScalarValue(pObj, entry.getKey(), entry.getValue());
            }
            if (invocation.hasIntent()) {
                for (Map.Entry<String, RoboguideNode.ScalarValue> entry : invocation.getIntent().getParametersMap().entrySet()) {
                    putScalarValue(pObj, entry.getKey(), entry.getValue());
                }
            }
            paramsJson = pObj.toString();
        } catch (Exception e) {
            Log.w(TAG, "Failed to serialize parameters to JSON", e);
        }

        final String finalOperation = operation;
        final String finalParamsJson = paramsJson;

        // 2. Perform atomic durable admission FIRST
        PhoneNodeJournal.AdmissionResult admission = journal.atomicAdmitExecution(
                executionId, commandId, sessionId, finalOperation, finalParamsJson);

        if (admission.status == PhoneNodeJournal.AdmissionStatus.CONFLICT) {
            // Reject conflict without altering the original execution record
            long rejectSeq = sequenceGenerator.getAndIncrement();
            RoboguideNode.CommandReceipt rejectReceipt = RoboguideNode.CommandReceipt.newBuilder()
                    .setSessionId(sessionId)
                    .setSequence(rejectSeq)
                    .setCommandId(commandId)
                    .setExecutionId(executionId)
                    .setKind(RoboguideNode.CommandKind.COMMAND_EXECUTE)
                    .setStatus(RoboguideNode.CommandReceiptStatus.COMMAND_REJECTED)
                    .setReason(admission.reason)
                    .build();
            sendNodeMessage(RoboguideNode.NodeMessage.newBuilder().setCommandReceipt(rejectReceipt).build());
            Log.e(TAG, "Execution rejected due to parameter conflict: " + admission.reason);
            return;
        }

        // 3. Command is durably persisted; send COMMAND_PERSISTED receipt
        long receiptSeq = sequenceGenerator.getAndIncrement();
        RoboguideNode.CommandReceipt receipt = RoboguideNode.CommandReceipt.newBuilder()
                .setSessionId(sessionId)
                .setSequence(receiptSeq)
                .setCommandId(commandId)
                .setExecutionId(executionId)
                .setKind(RoboguideNode.CommandKind.COMMAND_EXECUTE)
                .setStatus(RoboguideNode.CommandReceiptStatus.COMMAND_PERSISTED)
                .setReason("")
                .build();
        sendNodeMessage(RoboguideNode.NodeMessage.newBuilder().setCommandReceipt(receipt).build());

        if (admission.status == PhoneNodeJournal.AdmissionStatus.PRE_CANCELLED) {
            Log.i(TAG, "Execution " + executionId + " was pre-cancelled prior to Execute dispatch");
            emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.CANCELLED, admission.reason);
            return;
        }

        if (admission.status == PhoneNodeJournal.AdmissionStatus.DUPLICATE) {
            Log.i(TAG, "Idempotent duplicate Execute for " + executionId + ", re-emitting phase=" + admission.record.phase);
            RoboguideNode.ExecutionPhase p = parsePhase(admission.record.phase);
            emitExecutionPhase(executionId, p, admission.record.reason);
            return;
        }

        // 4. Freshly admitted: emit ACCEPTED
        emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.ACCEPTED, "Accepted by Android Phone Node");

        // 5. Transition to STARTED and submit worker
        boolean started = journal.atomicTransitionPhase(executionId, "ACCEPTED", "STARTED", "Running on Android");
        if (started) {
            emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.STARTED, "Execution started");
            Future<?> future = scheduler.submit(() -> {
                try {
                    processExecution(executionId, finalOperation, finalParamsJson);
                } finally {
                    activeExecutionTasks.remove(executionId);
                }
            });
            activeExecutionTasks.put(executionId, future);
        }
    }

    private void putScalarValue(JSONObject obj, String key, RoboguideNode.ScalarValue val) throws Exception {
        switch (val.getValueCase()) {
            case STRING_VALUE:
                obj.put(key, val.getStringValue());
                break;
            case INTEGER_VALUE:
                obj.put(key, val.getIntegerValue());
                break;
            case FLOAT_VALUE:
                obj.put(key, val.getFloatValue());
                break;
            case BOOL_VALUE:
                obj.put(key, val.getBoolValue());
                break;
            default:
                obj.put(key, JSONObject.NULL);
                break;
        }
    }

    void processExecution(String executionId, String operation, String paramsJson) {
        if ("system.ping@v1".equals(operation)) {
            executePing(executionId);
        } else if ("observation.acquire@v1".equals(operation)) {
            if (isHeadlessAutoCapture(paramsJson)) {
                executeObservationAcquire(executionId, paramsJson);
            } else {
                enqueueHumanTask(executionId, operation, "capture", paramsJson);
            }
        } else if ("observation.patrol.verify-arrival@v1".equals(operation)) {
            enqueueHumanTask(executionId, operation, "verify_arrival", paramsJson);
        } else if ("human.assist@v1".equals(operation)) {
            enqueueHumanTask(executionId, operation, "assist", paramsJson);
        } else {
            String err = "E_UNSUPPORTED_OPERATION: Operation " + operation + " is not supported by phone node";
            boolean failed = journal.atomicTransitionPhase(executionId, "STARTED", "FAILED", err);
            if (failed) {
                emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.FAILED, err);
            }
        }
    }

    private static boolean isHeadlessAutoCapture(String paramsJson) {
        if (paramsJson == null || paramsJson.trim().isEmpty()) {
            return false;
        }
        try {
            JSONObject obj = new JSONObject(paramsJson);
            return obj.optBoolean("auto_capture", false) || obj.optBoolean("headless", false);
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String firstNonEmpty(JSONObject obj, String... keys) {
        if (obj == null) return "";
        for (String key : keys) {
            String val = obj.optString(key, "").trim();
            if (!val.isEmpty() && !"null".equalsIgnoreCase(val)) {
                return val;
            }
        }
        return "";
    }

    private void notifyHumanTaskReceived(PendingHumanTask task) {
        HumanTaskListener listener = this.humanTaskListener;
        if (listener == null) return;
        Handler h = getMainHandler();
        if (h != null) {
            h.post(() -> listener.onHumanTaskReceived(task));
        } else {
            listener.onHumanTaskReceived(task);
        }
    }

    private void notifyHumanTaskResolved(String executionId, String phase) {
        HumanTaskListener listener = this.humanTaskListener;
        if (listener == null) return;
        Handler h = getMainHandler();
        if (h != null) {
            h.post(() -> listener.onHumanTaskResolved(executionId, phase));
        } else {
            listener.onHumanTaskResolved(executionId, phase);
        }
    }

    private void enqueueHumanTask(String executionId, String operation, String kind, String paramsJson) {
        JSONObject obj = new JSONObject();
        try {
            if (paramsJson != null && !paramsJson.trim().isEmpty()) {
                obj = new JSONObject(paramsJson);
            }
        } catch (Exception ignored) {}

        String predicate = firstNonEmpty(obj, "predicate", "expected");
        String relatedNodeId = firstNonEmpty(obj, "node_id", "entity_id", "target_node_id");
        String relatedRegion = firstNonEmpty(obj, "target_region", "target_name", "region");
        String prompt = firstNonEmpty(obj, "prompt", "instruction", "objective", "expected", "predicate");
        String title;

        if ("capture".equals(kind)) {
            title = "协同现场高精采图请求";
            if (prompt.isEmpty()) {
                prompt = relatedRegion.isEmpty()
                        ? "请对准现场目标拍摄高精照片并确认回传"
                        : "请在「" + relatedRegion + "」拍摄现场高清照片并回传";
            }
        } else if ("verify_arrival".equals(kind)) {
            title = "现场到场停稳人工核验";
            if (prompt.isEmpty()) {
                if (!relatedNodeId.isEmpty() && !relatedRegion.isEmpty()) {
                    prompt = "请现场确认 " + relatedNodeId + " 已到达「" + relatedRegion + "」并停稳";
                } else {
                    prompt = "请现场核验机器狗到场并停稳后确认";
                }
            }
        } else {
            title = "人机协同现场协助";
            if (prompt.isEmpty()) {
                if (!relatedNodeId.isEmpty() && !relatedRegion.isEmpty()) {
                    prompt = relatedNodeId + " 在「" + relatedRegion + "」请求人工协助（如开门或确认放行）";
                } else {
                    prompt = "集群请求现场人工协助，请在完成后确认或说明情况";
                }
            }
        }

        PendingHumanTask task = new PendingHumanTask(
                executionId,
                operation,
                kind,
                title,
                prompt,
                predicate,
                relatedNodeId,
                relatedRegion,
                paramsJson != null ? paramsJson : "{}",
                System.currentTimeMillis());
        pendingHumanTasks.put(executionId, task);
        notifyHumanTaskReceived(task);
        Log.i(TAG, "Enqueued interactive human task: execution=" + executionId + ", op=" + operation + ", kind=" + kind);
    }

    public JSONObject respondHumanTaskSync(String executionId, String decision, String note, boolean attachCapture) {
        JSONObject res = new JSONObject();
        PendingHumanTask task = executionId != null ? pendingHumanTasks.remove(executionId) : null;
        if (task == null) {
            try {
                res.put("ok", false);
                res.put("error", "Task not found or already resolved");
            } catch (Exception ignored) {}
            return res;
        }

        String normalizedDecision = "reject".equalsIgnoreCase(decision) || "rejected".equalsIgnoreCase(decision)
                ? "reject" : "confirm";
        String cleanNote = note != null ? note.trim() : "";
        String effectiveNodeId = (nodeId != null && !nodeId.trim().isEmpty()) ? nodeId.trim() : "node-phone";
        long now = System.currentTimeMillis();

        try {
            if ("reject".equals(normalizedDecision)) {
                JSONObject reasonObj = new JSONObject();
                reasonObj.put("status", "rejected");
                reasonObj.put("operation", task.operation);
                reasonObj.put("decision", "rejected");
                reasonObj.put("verified", false);
                if (!cleanNote.isEmpty()) reasonObj.put("note", cleanNote);
                reasonObj.put("node_id", effectiveNodeId);
                reasonObj.put("timestamp_ms", now);
                String reasonJson = reasonObj.toString();

                journal.atomicTransitionPhase(executionId, "STARTED", "FAILED", reasonJson);
                emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.FAILED, reasonJson);
                notifyHumanTaskResolved(executionId, "FAILED");
                res.put("ok", true);
                res.put("phase", "FAILED");
                res.put("reason", reasonJson);
                return res;
            }

            boolean needsCapture = attachCapture || "capture".equals(task.kind);
            if (needsCapture) {
                CameraCaptureHelper.CaptureResult capture = CameraCaptureHelper.captureObservation(
                        context, executionId, task.prompt, false);
                if (!capture.success) {
                    String err = capture.errorMessage != null ? capture.errorMessage : "E_CAMERA_CAPTURE_FAILED";
                    journal.atomicTransitionPhase(executionId, "STARTED", "FAILED", err);
                    emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.FAILED, err);
                    notifyHumanTaskResolved(executionId, "FAILED");
                    res.put("ok", false);
                    res.put("phase", "FAILED");
                    res.put("error", err);
                    return res;
                }

                boolean uploaded = uploadAndVerifyArtifact(executionId, capture.filePath, capture.sha256Digest, capture.sizeBytes);
                if ("capture".equals(task.kind) && !uploaded) {
                    String uploadErr = "E_ARTIFACT_UPLOAD_FAILED: Artifact could not be uploaded or verified with Controller CAS";
                    journal.atomicTransitionPhase(executionId, "STARTED", "FAILED", uploadErr);
                    emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.FAILED, uploadErr);
                    notifyHumanTaskResolved(executionId, "FAILED");
                    res.put("ok", false);
                    res.put("phase", "FAILED");
                    res.put("error", uploadErr);
                    return res;
                }

                JSONObject reportObj = new JSONObject();
                reportObj.put("status", "ok");
                reportObj.put("operation", task.operation);
                reportObj.put("decision", "confirmed");
                reportObj.put("verified", true);
                if ("verify_arrival".equals(task.kind)) {
                    reportObj.put("arrival_method", "explicit-human-onsite-confirmation");
                }
                if (!task.predicate.isEmpty()) reportObj.put("predicate", task.predicate);
                if (!cleanNote.isEmpty()) reportObj.put("note", cleanNote);
                reportObj.put("node_id", effectiveNodeId);
                reportObj.put("timestamp_ms", now);

                JSONObject artifactObj = new JSONObject();
                artifactObj.put("digest", capture.sha256Digest);
                artifactObj.put("path", capture.filePath);
                artifactObj.put("size_bytes", capture.sizeBytes);
                artifactObj.put("mime_type", capture.mimeType);
                artifactObj.put("timestamp_ms", capture.timestampMs);
                artifactObj.put("uploaded_to_controller", uploaded);
                reportObj.put("artifact", artifactObj);

                String resultJson = reportObj.toString();
                journal.atomicCompleteArtifactExecution(executionId, resultJson,
                        capture.sha256Digest, capture.filePath, capture.sizeBytes);
                emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.COMPLETED, resultJson);
                notifyHumanTaskResolved(executionId, "COMPLETED");
                res.put("ok", true);
                res.put("phase", "COMPLETED");
                res.put("digest", capture.sha256Digest);
                res.put("filePath", capture.filePath);
                res.put("uploaded", uploaded);
                return res;
            }

            JSONObject reportObj = new JSONObject();
            reportObj.put("status", "ok");
            reportObj.put("operation", task.operation);
            reportObj.put("decision", "confirmed");
            reportObj.put("verified", true);
            if ("verify_arrival".equals(task.kind)) {
                reportObj.put("arrival_method", "explicit-human-onsite-confirmation");
            }
            if (!task.predicate.isEmpty()) reportObj.put("predicate", task.predicate);
            if (!cleanNote.isEmpty()) reportObj.put("note", cleanNote);
            reportObj.put("node_id", effectiveNodeId);
            reportObj.put("timestamp_ms", now);
            String resultJson = reportObj.toString();

            journal.atomicTransitionPhase(executionId, "STARTED", "COMPLETED", resultJson);
            emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.COMPLETED, resultJson);
            notifyHumanTaskResolved(executionId, "COMPLETED");
            res.put("ok", true);
            res.put("phase", "COMPLETED");
            return res;
        } catch (Exception e) {
            try {
                res.put("ok", false);
                res.put("error", e.getMessage());
            } catch (Exception ignored) {}
            return res;
        }
    }

    public JSONObject captureAndUploadReferencePhotoSync(String label) {
        JSONObject res = new JSONObject();
        try {
            if (context != null) {
                currentConfig = PhoneNodeConfig.load(context);
            }
            String refId = "ref-" + UUID.randomUUID().toString().substring(0, 8);
            String safeLabel = (label != null && !label.trim().isEmpty()) ? label.trim() : "target-reference";
            CameraCaptureHelper.CaptureResult capture = CameraCaptureHelper.captureObservation(
                    context, refId, safeLabel, false);
            if (!capture.success) {
                res.put("success", false);
                res.put("error", capture.errorMessage != null ? capture.errorMessage : "Camera capture failed");
                return res;
            }
            boolean uploaded = false;
            try {
                uploaded = uploadAndVerifyArtifact(refId, capture.filePath, capture.sha256Digest, capture.sizeBytes);
            } catch (Exception ignored) {
                uploaded = false;
            }
            res.put("success", true);
            res.put("filePath", capture.filePath);
            res.put("digest", capture.sha256Digest);
            res.put("sizeBytes", capture.sizeBytes);
            res.put("mimeType", capture.mimeType);
            res.put("timestampMs", capture.timestampMs);
            res.put("uploadedToCluster", uploaded);
            return res;
        } catch (Exception e) {
            try {
                res.put("success", false);
                res.put("error", e.getMessage());
            } catch (Exception ignored) {}
            return res;
        }
    }

    static int computeDownsampleFactor(int width, int height, int maxEdgePx) {
        if (width <= 0 || height <= 0 || maxEdgePx <= 0) {
            return 1;
        }
        int sample = 1;
        int longest = Math.max(width, height);
        while ((longest / (sample * 2)) >= maxEdgePx) {
            sample *= 2;
        }
        return sample;
    }

    static int exifOrientationToDegrees(int exifOrientation) {
        switch (exifOrientation) {
            case ExifInterface.ORIENTATION_ROTATE_90:
            case ExifInterface.ORIENTATION_TRANSPOSE:
                return 90;
            case ExifInterface.ORIENTATION_ROTATE_180:
            case ExifInterface.ORIENTATION_FLIP_VERTICAL:
                return 180;
            case ExifInterface.ORIENTATION_ROTATE_270:
            case ExifInterface.ORIENTATION_TRANSVERSE:
                return 270;
            default:
                return 0;
        }
    }

    static boolean exifOrientationNeedsHorizontalFlip(int exifOrientation) {
        switch (exifOrientation) {
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL:
            case ExifInterface.ORIENTATION_FLIP_VERTICAL:
            case ExifInterface.ORIENTATION_TRANSPOSE:
            case ExifInterface.ORIENTATION_TRANSVERSE:
                return true;
            default:
                return false;
        }
    }

    public JSONObject importAndUploadReferencePhotoSync(Uri sourceUri, String label) {
        JSONObject res = new JSONObject();
        Bitmap decoded = null;
        Bitmap rotated = null;
        Bitmap finalBmp = null;
        try {
            if (context != null) {
                currentConfig = PhoneNodeConfig.load(context);
            }
            if (context == null || sourceUri == null) {
                res.put("success", false);
                res.put("error", "无效的图片来源或上下文不可用");
                return res;
            }
            byte[] rawBytes;
            try (InputStream in = context.getContentResolver().openInputStream(sourceUri)) {
                if (in == null) {
                    res.put("success", false);
                    res.put("error", "无法读取所选相册图片");
                    return res;
                }
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                int total = 0;
                int maxBytes = 25 * 1024 * 1024;
                while ((n = in.read(buf)) != -1) {
                    total += n;
                    if (total > maxBytes) {
                        res.put("success", false);
                        res.put("error", "所选图片超过 25MB 上限");
                        return res;
                    }
                    baos.write(buf, 0, n);
                }
                rawBytes = baos.toByteArray();
            }
            if (rawBytes.length == 0) {
                res.put("success", false);
                res.put("error", "所选图片内容为空");
                return res;
            }

            int rotateDeg = 0;
            boolean flipHorizontal = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                try (ByteArrayInputStream exifStream = new ByteArrayInputStream(rawBytes)) {
                    ExifInterface exif = new ExifInterface(exifStream);
                    int orient = exif.getAttributeInt(
                            ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                    rotateDeg = exifOrientationToDegrees(orient);
                    flipHorizontal = exifOrientationNeedsHorizontalFlip(orient);
                } catch (Throwable ignored) {}
            }

            BitmapFactory.Options boundsOpts = new BitmapFactory.Options();
            boundsOpts.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, boundsOpts);

            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = computeDownsampleFactor(boundsOpts.outWidth, boundsOpts.outHeight, 1600);
            decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, decodeOpts);
            if (decoded == null) {
                res.put("success", false);
                res.put("error", "无法解码所选图片，请选择 JPG 或 PNG 图片");
                return res;
            }

            Bitmap current = decoded;
            if (rotateDeg != 0 || flipHorizontal) {
                Matrix matrix = new Matrix();
                if (flipHorizontal) {
                    matrix.postScale(-1f, 1f);
                }
                if (rotateDeg != 0) {
                    matrix.postRotate(rotateDeg);
                }
                rotated = Bitmap.createBitmap(
                        current, 0, 0, current.getWidth(), current.getHeight(), matrix, true);
                if (rotated != current) {
                    current.recycle();
                    decoded = null;
                }
                current = rotated;
            }

            int curMax = Math.max(current.getWidth(), current.getHeight());
            if (curMax > 1600) {
                float scale = 1600f / curMax;
                int dstW = Math.max(1, Math.round(current.getWidth() * scale));
                int dstH = Math.max(1, Math.round(current.getHeight() * scale));
                finalBmp = Bitmap.createScaledBitmap(current, dstW, dstH, true);
                if (finalBmp != current) {
                    current.recycle();
                    rotated = null;
                    decoded = null;
                }
                current = finalBmp;
            }

            String refId = "ref-" + UUID.randomUUID().toString().substring(0, 8);
            long now = System.currentTimeMillis();
            File artifactDir = new File(context.getFilesDir(), "artifacts");
            if (!artifactDir.exists()) {
                artifactDir.mkdirs();
            }
            File outputFile = new File(artifactDir, "ref_gallery_" + refId + "_" + now + ".jpg");
            try (FileOutputStream fos = new FileOutputStream(outputFile)) {
                if (!current.compress(Bitmap.CompressFormat.JPEG, 88, fos)) {
                    res.put("success", false);
                    res.put("error", "图片编码压缩失败");
                    return res;
                }
                fos.flush();
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] fileBuf = new byte[8192];
            int r;
            try (FileInputStream fis = new FileInputStream(outputFile)) {
                while ((r = fis.read(fileBuf)) != -1) {
                    digest.update(fileBuf, 0, r);
                }
            }
            byte[] hash = digest.digest();
            StringBuilder sb = new StringBuilder("sha256:");
            for (byte b : hash) {
                sb.append(String.format(Locale.US, "%02x", b));
            }
            String sha256Digest = sb.toString();
            long sizeBytes = outputFile.length();

            boolean uploaded = false;
            try {
                uploaded = uploadAndVerifyArtifact(refId, outputFile.getAbsolutePath(), sha256Digest, sizeBytes);
            } catch (Exception ignored) {
                uploaded = false;
            }

            res.put("success", true);
            res.put("filePath", outputFile.getAbsolutePath());
            res.put("digest", sha256Digest);
            res.put("sizeBytes", sizeBytes);
            res.put("mimeType", "image/jpeg");
            res.put("timestampMs", now);
            res.put("uploadedToCluster", uploaded);
            return res;
        } catch (Exception e) {
            try {
                res.put("success", false);
                res.put("error", e.getMessage() != null ? e.getMessage() : "导入图片失败");
            } catch (Exception ignored) {}
            return res;
        } finally {
            if (finalBmp != null && !finalBmp.isRecycled()) finalBmp.recycle();
            if (rotated != null && !rotated.isRecycled()) rotated.recycle();
            if (decoded != null && !decoded.isRecycled()) decoded.recycle();
        }
    }

    private void executePing(String executionId) {
        try {
            Thread.sleep(100);
            if (Thread.currentThread().isInterrupted()) {
                Log.w(TAG, "Ping execution interrupted: " + executionId);
                return;
            }
            long now = System.currentTimeMillis();
            String reason = "{\"status\":\"ok\",\"operation\":\"system.ping@v1\",\"node_id\":\"" + nodeId + "\",\"timestamp_ms\":" + now + "}";
            boolean completed = journal.atomicTransitionPhase(executionId, "STARTED", "COMPLETED", reason);
            if (completed) {
                emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.COMPLETED, reason);
                Log.i(TAG, "Ping execution completed: " + executionId);
            } else {
                Log.w(TAG, "Ping completion rejected (already terminal/cancelled): " + executionId);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            Log.w(TAG, "Ping execution cancelled/interrupted: " + executionId);
        } catch (Exception e) {
            String err = "E_PING_ERROR: " + e.getMessage();
            boolean failed = journal.atomicTransitionPhase(executionId, "STARTED", "FAILED", err);
            if (failed) {
                emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.FAILED, err);
            }
        }
    }

    private void executeObservationAcquire(String executionId, String paramsJson) {
        String expectedCondition = "semantic site observation";
        try {
            JSONObject obj = new JSONObject(paramsJson);
            if (obj.has("expected")) {
                expectedCondition = obj.getString("expected");
            }
        } catch (Exception ignored) {}

        // Real observation capture: allowDemoFallback is strictly false
        CameraCaptureHelper.CaptureResult capture = CameraCaptureHelper.captureObservation(context, executionId, expectedCondition, false);
        if (!capture.success) {
            boolean failed = journal.atomicTransitionPhase(executionId, "STARTED", "FAILED", capture.errorMessage);
            if (failed) {
                emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.FAILED, capture.errorMessage);
            }
            Log.w(TAG, "Observation capture failed: " + capture.errorMessage);
            return;
        }

        // Check cancellation before uploading
        if (Thread.currentThread().isInterrupted()) {
            Log.w(TAG, "Observation task interrupted before artifact upload: " + executionId);
            return;
        }

        // Upload and verify artifact with Controller CAS
        boolean uploaded = uploadAndVerifyArtifact(executionId, capture.filePath, capture.sha256Digest, capture.sizeBytes);
        if (!uploaded) {
            String uploadErr = "E_ARTIFACT_UPLOAD_FAILED: Artifact could not be uploaded or verified with Controller CAS endpoint " + targetHost + ":" + artifactPort;
            boolean failed = journal.atomicTransitionPhase(executionId, "STARTED", "FAILED", uploadErr);
            if (failed) {
                emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.FAILED, uploadErr);
            }
            Log.w(TAG, "Observation upload failed: " + uploadErr);
            return;
        }

        try {
            JSONObject artJson = new JSONObject();
            artJson.put("status", "ok");
            artJson.put("operation", "observation.acquire@v1");
            JSONObject artifact = new JSONObject();
            artifact.put("digest", capture.sha256Digest);
            artifact.put("path", capture.filePath);
            artifact.put("size_bytes", capture.sizeBytes);
            artifact.put("mime_type", capture.mimeType);
            artifact.put("timestamp_ms", capture.timestampMs);
            artifact.put("uploaded_to_controller", true);
            artJson.put("artifact", artifact);

            String resultReason = artJson.toString();
            boolean completed = journal.atomicCompleteArtifactExecution(executionId, resultReason,
                    capture.sha256Digest, capture.filePath, capture.sizeBytes);
            if (completed) {
                emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.COMPLETED, resultReason);
                Log.i(TAG, "Observation acquire completed and verified: " + executionId + ", digest=" + capture.sha256Digest);
            } else {
                Log.w(TAG, "Observation completion rejected (terminal state monotonicity): " + executionId);
            }

        } catch (Exception e) {
            String err = "E_ARTIFACT_PACKAGING: " + e.getMessage();
            boolean failed = journal.atomicTransitionPhase(executionId, "STARTED", "FAILED", err);
            if (failed) {
                emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.FAILED, err);
            }
        }
    }

    private void applyTlsToConnection(HttpURLConnection conn, PhoneNodeSecurityHelper.SslBundle bundle) {
        if (conn instanceof HttpsURLConnection) {
            HttpsURLConnection httpsConn = (HttpsURLConnection) conn;
            if (bundle != null && bundle.socketFactory != null) {
                httpsConn.setSSLSocketFactory(bundle.socketFactory);
            }
            String expectedServer = (currentConfig != null && currentConfig.tlsServerName != null)
                    ? currentConfig.tlsServerName.trim() : "";
            httpsConn.setHostnameVerifier(PhoneNodeSecurityHelper.createStrictHostnameVerifier(expectedServer));
        }
    }

    private HttpURLConnection openArtifactConnection(
            URL url,
            PhoneNodeSecurityHelper.SslBundle bundle,
            Network preferredNetwork) throws Exception {
        HttpURLConnection conn;
        if (preferredNetwork != null) {
            try {
                conn = (HttpURLConnection) preferredNetwork.openConnection(url);
            } catch (Exception ignored) {
                conn = (HttpURLConnection) url.openConnection();
            }
        } else {
            conn = (HttpURLConnection) url.openConnection();
        }
        applyTlsToConnection(conn, bundle);
        if (preferredNetwork != null && conn instanceof HttpsURLConnection && bundle != null && bundle.socketFactory != null) {
            ((HttpsURLConnection) conn).setSSLSocketFactory(
                    LanNetworkRouter.bindToNetwork(bundle.socketFactory, preferredNetwork));
        }
        return conn;
    }

    /**
     * Uploads captured artifact bytes to the formal Controller Artifact HTTP service and verifies CAS retrieval.
     */
    private boolean uploadAndVerifyArtifact(String executionId, String filePath, String sha256Digest, long sizeBytes) {
        String uploadId = "upload-phone-" + UUID.randomUUID().toString();
        journal.recordUploadIntent(uploadId, executionId, sha256Digest, sizeBytes, filePath);

        try {
            String artifactBaseUrl;
            if (currentConfig != null && currentConfig.artifactHttpsUrl != null && !currentConfig.artifactHttpsUrl.isEmpty()) {
                artifactBaseUrl = currentConfig.artifactHttpsUrl.replaceAll("/+$", "");
            } else {
                artifactBaseUrl = "http://" + targetHost + ":" + artifactPort;
            }

            PhoneNodeSecurityHelper.SslBundle artifactSslBundle = null;
            if (currentConfig != null && (currentConfig.useMtls || artifactBaseUrl.startsWith("https://"))) {
                String certPem = (currentConfig.nodeCertPem != null && !currentConfig.nodeCertPem.trim().isEmpty())
                        ? currentConfig.nodeCertPem
                        : currentConfig.artifactCertPem;
                String keyPem = (currentConfig.nodeKeyPem != null && !currentConfig.nodeKeyPem.trim().isEmpty())
                        ? currentConfig.nodeKeyPem
                        : currentConfig.artifactKeyPem;
                try {
                    artifactSslBundle = PhoneNodeSecurityHelper.buildSslBundle(
                            currentConfig.serverCaCertPem,
                            certPem,
                            keyPem);
                } catch (Exception e) {
                    Log.w(TAG, "Could not build Artifact client mTLS bundle: " + e.getMessage());
                }
            }

            // 1. POST /v1/artifact-uploads
            URL startUrl = new URL(artifactBaseUrl + "/v1/artifact-uploads");
            Network preferredNetwork = LanNetworkRouter.resolvePreferredNetwork(context, startUrl.getHost());
            HttpURLConnection conn1 = openArtifactConnection(startUrl, artifactSslBundle, preferredNetwork);
            conn1.setRequestMethod("POST");
            conn1.setRequestProperty("Content-Type", "application/json");
            conn1.setDoOutput(true);
            conn1.setConnectTimeout(3000);
            conn1.setReadTimeout(5000);
            byte[] startBody = ("{\"upload_id\":\"" + uploadId + "\"}").getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn1.getOutputStream()) {
                os.write(startBody);
            }
            int code1 = conn1.getResponseCode();
            conn1.disconnect();
            if (code1 != 200 && code1 != 201) {
                Log.w(TAG, "Artifact upload start failed with HTTP " + code1);
                journal.updateUploadProgress(uploadId, "FAILED", 0);
                return false;
            }

            // 2. POST /v1/artifact-uploads/{id}/content
            URL contentUrl = new URL(artifactBaseUrl + "/v1/artifact-uploads/" + uploadId + "/content");
            HttpURLConnection conn2 = openArtifactConnection(contentUrl, artifactSslBundle, preferredNetwork);
            conn2.setRequestMethod("POST");
            conn2.setRequestProperty("Content-Type", "application/octet-stream");
            conn2.setDoOutput(true);
            conn2.setConnectTimeout(3000);
            conn2.setReadTimeout(15000);
            long bytesUploaded = 0;
            try (InputStream fis = new FileInputStream(filePath);
                 OutputStream os = conn2.getOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = fis.read(buf)) != -1) {
                    os.write(buf, 0, n);
                    bytesUploaded += n;
                }
            }
            int code2 = conn2.getResponseCode();
            conn2.disconnect();
            if (code2 != 200 && code2 != 202) {
                Log.w(TAG, "Artifact upload content failed with HTTP " + code2);
                journal.updateUploadProgress(uploadId, "FAILED", bytesUploaded);
                return false;
            }

            // 3. POST /v1/artifact-uploads/{id}/finalize
            URL finalizeUrl = new URL(artifactBaseUrl + "/v1/artifact-uploads/" + uploadId + "/finalize");
            HttpURLConnection conn3 = openArtifactConnection(finalizeUrl, artifactSslBundle, preferredNetwork);
            conn3.setRequestMethod("POST");
            conn3.setRequestProperty("Content-Type", "application/json");
            conn3.setDoOutput(true);
            conn3.setConnectTimeout(3000);
            conn3.setReadTimeout(5000);
            byte[] finBody = ("{\"content_digest\":\"" + sha256Digest + "\",\"byte_size\":" + sizeBytes + "}").getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn3.getOutputStream()) {
                os.write(finBody);
            }
            int code3 = conn3.getResponseCode();
            conn3.disconnect();
            if (code3 != 200 && code3 != 201) {
                Log.w(TAG, "Artifact upload finalize failed with HTTP " + code3);
                journal.updateUploadProgress(uploadId, "FAILED", bytesUploaded);
                return false;
            }

            // 4. Remote CAS Retrieval Verification: GET /v1/artifacts/{digest}
            URL verifyUrl = new URL(artifactBaseUrl + "/v1/artifacts/" + sha256Digest);
            HttpURLConnection connVerify = openArtifactConnection(verifyUrl, artifactSslBundle, preferredNetwork);
            connVerify.setRequestMethod("GET");
            connVerify.setConnectTimeout(3000);
            connVerify.setReadTimeout(10000);
            int verifyCode = connVerify.getResponseCode();
            if (verifyCode != 200) {
                Log.w(TAG, "Remote CAS retrieval verification failed with HTTP " + verifyCode);
                connVerify.disconnect();
                journal.updateUploadProgress(uploadId, "FAILED", bytesUploaded);
                return false;
            }

            long remoteBytesRead = 0;
            MessageDigest readDigest = MessageDigest.getInstance("SHA-256");
            try (InputStream is = connVerify.getInputStream()) {
                byte[] vBuf = new byte[8192];
                int n;
                long maxAllowed = Math.max(sizeBytes + 1024 * 1024, 10 * 1024 * 1024);
                while ((n = is.read(vBuf)) != -1) {
                    remoteBytesRead += n;
                    if (remoteBytesRead > maxAllowed) {
                        Log.w(TAG, "Remote CAS artifact exceeds expected size limit");
                        connVerify.disconnect();
                        journal.updateUploadProgress(uploadId, "FAILED", bytesUploaded);
                        return false;
                    }
                    readDigest.update(vBuf, 0, n);
                }
            } finally {
                connVerify.disconnect();
            }

            if (remoteBytesRead == 0 || remoteBytesRead != sizeBytes) {
                Log.w(TAG, "Remote CAS artifact size mismatch: expected=" + sizeBytes + ", read=" + remoteBytesRead);
                journal.updateUploadProgress(uploadId, "FAILED", bytesUploaded);
                return false;
            }

            StringBuilder sb = new StringBuilder("sha256:");
            for (byte b : readDigest.digest()) {
                sb.append(String.format("%02x", b));
            }
            String downloadedDigest = sb.toString();

            if (!sha256Digest.equalsIgnoreCase(downloadedDigest)) {
                Log.w(TAG, "Remote CAS artifact digest mismatch: expected=" + sha256Digest + ", downloaded=" + downloadedDigest);
                journal.updateUploadProgress(uploadId, "FAILED", bytesUploaded);
                return false;
            }

            journal.updateUploadProgress(uploadId, "COMPLETED", bytesUploaded);
            Log.i(TAG, "Artifact uploaded and verified with Controller CAS: " + sha256Digest);
            return true;

        } catch (Exception e) {
            Log.w(TAG, "Artifact upload failed: " + e.getMessage(), e);
            journal.updateUploadProgress(uploadId, "FAILED", 0);
            return false;
        }
    }

    private void handleCancel(RoboguideNode.Cancel cancel) {
        String executionId = cancel.getExecutionId();
        String commandId = cancel.getCommandId();
        Log.i(TAG, "Received Cancel for execution=" + executionId + ", command=" + commandId);

        // 1. Perform atomic durable cancellation
        PhoneNodeJournal.CancelResult cancelResult = journal.atomicCancelExecution(
                executionId, commandId, "Execution cancelled by Controller");

        // 2. Acknowledge Cancel command persistence
        long receiptSeq = sequenceGenerator.getAndIncrement();
        RoboguideNode.CommandReceipt receipt = RoboguideNode.CommandReceipt.newBuilder()
                .setSessionId(sessionId)
                .setSequence(receiptSeq)
                .setCommandId(commandId)
                .setExecutionId(executionId)
                .setKind(RoboguideNode.CommandKind.COMMAND_CANCEL)
                .setStatus(RoboguideNode.CommandReceiptStatus.COMMAND_PERSISTED)
                .setReason(cancelResult.reason)
                .build();
        sendNodeMessage(RoboguideNode.NodeMessage.newBuilder().setCommandReceipt(receipt).build());

        // 3. Act on cancellation status
        boolean removedPending = pendingHumanTasks.remove(executionId) != null;
        if (cancelResult.status == PhoneNodeJournal.CancelStatus.CANCELLED_ACTIVE) {
            Future<?> activeTask = activeExecutionTasks.remove(executionId);
            if (activeTask != null) {
                activeTask.cancel(true);
            }
            emitExecutionPhase(executionId, RoboguideNode.ExecutionPhase.CANCELLED, "Execution cancelled by Controller");
            notifyHumanTaskResolved(executionId, "CANCELLED");
            Log.i(TAG, "Active execution cancelled: " + executionId);
        } else if (removedPending) {
            notifyHumanTaskResolved(executionId, "CANCELLED");
        } else if (cancelResult.status == PhoneNodeJournal.CancelStatus.RECORDED_PRE_CANCEL) {
            Log.i(TAG, "Pre-cancel recorded for execution=" + executionId);
        } else if (cancelResult.status == PhoneNodeJournal.CancelStatus.ALREADY_TERMINAL) {
            Log.i(TAG, "Cancel received for already terminal execution " + executionId + " (phase=" + cancelResult.currentPhase + "); state preserved");
        }
    }

    private void emitExecutionPhase(String executionId, RoboguideNode.ExecutionPhase phase, String reason) {
        long seq = sequenceGenerator.getAndIncrement();
        RoboguideNode.ExecutionEvent event = RoboguideNode.ExecutionEvent.newBuilder()
                .setSessionId(sessionId)
                .setExecutionId(executionId)
                .setSequence(seq)
                .setPhase(phase)
                .setReason(reason != null ? reason : "")
                .build();

        journal.recordEvent(executionId, seq, phase.name(), reason);
        sendNodeMessage(RoboguideNode.NodeMessage.newBuilder().setExecutionEvent(event).build());

        if (statusListener != null) {
            Handler h = getMainHandler();
            if (h != null) {
                h.post(() -> statusListener.onExecutionEvent(executionId, phase.name(), reason));
            } else {
                statusListener.onExecutionEvent(executionId, phase.name(), reason);
            }
        }
    }

    private synchronized void sendNodeMessage(RoboguideNode.NodeMessage msg) {
        if (requestObserver != null) {
            try {
                requestObserver.onNext(msg);
            } catch (Exception e) {
                Log.e(TAG, "Failed to send NodeMessage", e);
            }
        }
    }

    private RoboguideNode.ExecutionPhase parsePhase(String name) {
        if ("ACCEPTED".equalsIgnoreCase(name)) return RoboguideNode.ExecutionPhase.ACCEPTED;
        if ("STARTED".equalsIgnoreCase(name)) return RoboguideNode.ExecutionPhase.STARTED;
        if ("COMPLETED".equalsIgnoreCase(name)) return RoboguideNode.ExecutionPhase.COMPLETED;
        if ("FAILED".equalsIgnoreCase(name)) return RoboguideNode.ExecutionPhase.FAILED;
        if ("CANCELLED".equalsIgnoreCase(name)) return RoboguideNode.ExecutionPhase.CANCELLED;
        if ("UNKNOWN".equalsIgnoreCase(name)) return RoboguideNode.ExecutionPhase.UNKNOWN;
        return RoboguideNode.ExecutionPhase.EXECUTION_PHASE_UNSPECIFIED;
    }
}
