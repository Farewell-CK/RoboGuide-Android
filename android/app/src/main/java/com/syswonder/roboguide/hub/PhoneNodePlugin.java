package com.syswonder.roboguide.hub;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(
    name = "PhoneNode",
    permissions = {
        @Permission(
            strings = { Manifest.permission.CAMERA },
            alias = "camera"
        )
    }
)
public class PhoneNodePlugin extends Plugin {

    private PhoneNodeManager manager;
    private PhoneNodeJournal journal;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, PhoneNodeSecurityHelper.SslBundle> sslBundleCache =
            new ConcurrentHashMap<>();

    private PhoneNodeSecurityHelper.SslBundle getOrBuildSslBundle(
            String caCert,
            String clientCert,
            String clientKey) throws Exception {
        String key = (caCert != null ? caCert : "")
                + "\n--\n" + (clientCert != null ? clientCert : "")
                + "\n--\n" + (clientKey != null ? clientKey : "");
        PhoneNodeSecurityHelper.SslBundle cached = sslBundleCache.get(key);
        if (cached != null) {
            return cached;
        }
        PhoneNodeSecurityHelper.SslBundle built =
                PhoneNodeSecurityHelper.buildSslBundle(caCert, clientCert, clientKey);
        if (sslBundleCache.size() >= 4) {
            sslBundleCache.clear();
        }
        PhoneNodeSecurityHelper.SslBundle existing = sslBundleCache.putIfAbsent(key, built);
        return existing != null ? existing : built;
    }

    @Override
    public void load() {
        super.load();
        manager = PhoneNodeManager.getInstance(getContext());
        journal = PhoneNodeJournal.getInstance(getContext());

        manager.setStatusListener(new PhoneNodeManager.StatusListener() {
            @Override
            public void onStatusChanged(PhoneNodeManager.NodeState state, String detail) {
                JSObject data = new JSObject();
                data.put("connected", state == PhoneNodeManager.NodeState.STREAMING || state == PhoneNodeManager.NodeState.REGISTERED);
                data.put("state", state.name());
                data.put("detail", detail);
                data.put("nodeId", manager.getNodeId());
                data.put("sessionId", manager.getSessionId());
                data.put("leaseId", manager.getLeaseId());
                data.put("heartbeatCount", manager.getHeartbeatCount());
                data.put("lastHeartbeatAckMs", manager.getLastHeartbeatAckMs());
                notifyListeners("nodeStatusChanged", data);
            }

            @Override
            public void onExecutionEvent(String executionId, String phase, String reason) {
                JSObject data = new JSObject();
                data.put("executionId", executionId);
                data.put("phase", phase);
                data.put("reason", reason);
                notifyListeners("executionEvent", data);
            }
        });

        manager.setHumanTaskListener(new PhoneNodeManager.HumanTaskListener() {
            @Override
            public void onHumanTaskReceived(PhoneNodeManager.PendingHumanTask task) {
                try {
                    JSObject data = JSObject.fromJSONObject(task.toJson());
                    notifyListeners("humanTaskReceived", data);
                } catch (Exception e) {
                    Log.w("PhoneNodePlugin", "Failed to serialize human task event", e);
                }
                triggerHapticAlert();
            }

            @Override
            public void onHumanTaskResolved(String executionId, String phase) {
                JSObject data = new JSObject();
                data.put("executionId", executionId);
                data.put("phase", phase);
                notifyListeners("humanTaskResolved", data);
            }
        });

        // Auto-connect on plugin load only if Edge Node mode is explicitly enabled
        try {
            PhoneNodeConfig savedCfg = PhoneNodeConfig.load(getContext());
            if (savedCfg != null && savedCfg.enableEdgeNode && savedCfg.useMtls
                    && savedCfg.nodeCertPem != null && !savedCfg.nodeCertPem.trim().isEmpty()
                    && savedCfg.nodeKeyPem != null && !savedCfg.nodeKeyPem.trim().isEmpty()) {
                if (manager.getState() == PhoneNodeManager.NodeState.DISCONNECTED) {
                    manager.connectWithConfig(savedCfg);
                }
            }
        } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void getNodeStatus(PluginCall call) {
        JSObject ret = new JSObject();
        boolean hasCamera = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        PhoneNodeManager.NodeState state = manager.getState();

        ret.put("connected", state == PhoneNodeManager.NodeState.STREAMING || state == PhoneNodeManager.NodeState.REGISTERED);
        ret.put("state", state.name());
        ret.put("detail", manager.getDetail());
        ret.put("nodeId", manager.getNodeId());
        ret.put("sessionId", manager.getSessionId());
        ret.put("leaseId", manager.getLeaseId());
        ret.put("heartbeatCount", manager.getHeartbeatCount());
        ret.put("lastHeartbeatAckMs", manager.getLastHeartbeatAckMs());
        ret.put("endpoint", manager.getTargetEndpoint());
        ret.put("hasCameraPermission", hasCamera);
        PhoneDeviceTelemetry.Battery battery = PhoneDeviceTelemetry.readBattery(getContext());
        if (battery != null) {
            ret.put("batteryPercent", battery.percent);
            ret.put("batteryCharging", battery.charging);
            if (!Double.isNaN(battery.temperatureC)) ret.put("temperatureC", battery.temperatureC);
            if (battery.voltageMv > 0) ret.put("batteryVoltageV", battery.voltageMv / 1000.0);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void connect(PluginCall call) {
        JSObject configObj = call.getObject("config", null);
        PhoneNodeConfig cfg;
        if (configObj != null) {
            try {
                cfg = PhoneNodeConfig.fromJson(new JSONObject(configObj.toString()), PhoneNodeConfig.load(getContext()));
                cfg.save(getContext());
            } catch (Exception e) {
                cfg = PhoneNodeConfig.load(getContext());
            }
        } else {
            cfg = PhoneNodeConfig.load(getContext());
            if (call.hasOption("host")) {
                cfg.nodeGrpcHost = call.getString("host", "127.0.0.1");
            }
            if (call.hasOption("port")) {
                cfg.nodeGrpcPort = call.getInt("port", 50051);
            }
            if (call.hasOption("artifactPort")) {
                cfg.artifactHttpsUrl = "http://" + cfg.nodeGrpcHost + ":" + call.getInt("artifactPort", 8090);
            }
            if (call.hasOption("useMtls")) {
                cfg.useMtls = call.getBoolean("useMtls", false);
            }
        }

        manager.connectWithConfig(cfg);

        JSObject ret = new JSObject();
        ret.put("status", "connecting");
        ret.put("endpoint", cfg.nodeGrpcHost + ":" + cfg.nodeGrpcPort);
        ret.put("useMtls", cfg.useMtls);
        ret.put("nodeId", manager.getNodeId());
        call.resolve(ret);
    }

    @PluginMethod
    public void saveConfig(PluginCall call) {
        JSObject configObj = call.getObject("config", null);
        if (configObj == null) {
            call.reject("Missing config object");
            return;
        }
        try {
            JSONObject json = new JSONObject(configObj.toString());
            PhoneNodeConfig config = PhoneNodeConfig.fromJson(json);

            // Key-certificate matching verification
            if (!config.nodeCertPem.isEmpty() && !config.nodeKeyPem.isEmpty()) {
                if (!PhoneNodeSecurityHelper.verifyKeyMatchesCertificate(config.nodeCertPem, config.nodeKeyPem)) {
                    call.reject("Node certificate does not match locally stored node private key");
                    return;
                }
            }
            if (!config.operatorCertPem.isEmpty() && !config.operatorKeyPem.isEmpty()) {
                if (!PhoneNodeSecurityHelper.verifyKeyMatchesCertificate(config.operatorCertPem, config.operatorKeyPem)) {
                    call.reject("Operator certificate does not match locally stored operator private key");
                    return;
                }
            }
            if (!config.artifactCertPem.isEmpty() && !config.artifactKeyPem.isEmpty()) {
                if (!PhoneNodeSecurityHelper.verifyKeyMatchesCertificate(config.artifactCertPem, config.artifactKeyPem)) {
                    call.reject("Artifact certificate does not match stored artifact private key");
                    return;
                }
            }
            if (!config.operatorCaCertPem.trim().isEmpty()
                    && PhoneNodeSecurityHelper.parseCertificates(config.operatorCaCertPem).isEmpty()) {
                call.reject("Operator CA PEM contains no valid X.509 certificate");
                return;
            }
            if (!config.serverCaCertPem.trim().isEmpty()
                    && PhoneNodeSecurityHelper.parseCertificates(config.serverCaCertPem).isEmpty()) {
                call.reject("Server CA PEM contains no valid X.509 certificate");
                return;
            }

            config.save(getContext());

            JSObject ret = new JSObject(config.toJson(false).toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to save config: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void getConfig(PluginCall call) {
        try {
            PhoneNodeConfig config = PhoneNodeConfig.load(getContext());
            JSObject ret = new JSObject(config.toJson(false).toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to load config: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void generateDeviceIdentity(PluginCall call) {
        String algorithm = call.getString("algorithm", "EC"); // "EC" (secp256r1) or "RSA"
        String nodeId = call.getString("nodeId", "");
        if (nodeId == null || nodeId.trim().isEmpty()) {
            nodeId = "phone-node-" + UUID.randomUUID().toString().substring(0, 8);
        }
        try {
            KeyPair kp = PhoneNodeSecurityHelper.generateDeviceKeyPair(algorithm);
            String pubPem = PhoneNodeSecurityHelper.exportPublicKeyToPem(kp.getPublic());
            String privPem = PhoneNodeSecurityHelper.exportPrivateKeyToPem(kp.getPrivate());

            PhoneNodeConfig config = PhoneNodeConfig.load(getContext());
            config.nodeId = nodeId;
            config.nodeKeyPem = privPem;
            config.save(getContext());

            JSObject ret = new JSObject();
            ret.put("nodeId", nodeId);
            ret.put("publicKeyPem", pubPem);
            ret.put("algorithm", algorithm);
            ret.put("hasNodeKey", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to generate device identity: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void importNodeCertificate(PluginCall call) {
        String certPem = call.getString("certPem", "");
        if (certPem == null || certPem.trim().isEmpty()) {
            call.reject("Empty certificate PEM");
            return;
        }
        try {
            PhoneNodeConfig config = PhoneNodeConfig.load(getContext());
            if (config.nodeKeyPem == null || config.nodeKeyPem.trim().isEmpty()) {
                call.reject("Cannot import certificate: no local node private key exists. Generate a device key first.");
                return;
            }
            if (!PhoneNodeSecurityHelper.verifyKeyMatchesCertificate(certPem, config.nodeKeyPem)) {
                call.reject("Certificate public key does not match local node private key");
                return;
            }
            config.nodeCertPem = certPem;
            config.save(getContext());

            java.util.List<java.security.cert.X509Certificate> certs = PhoneNodeSecurityHelper.parseCertificates(certPem);
            String fp = certs.isEmpty() ? "" : PhoneNodeSecurityHelper.computeCertSha256Digest(certs.get(0));

            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("nodeCertFingerprint", fp);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to import node certificate: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void generateOperatorIdentity(PluginCall call) {
        String algorithm = call.getString("algorithm", "EC");
        try {
            KeyPair kp = PhoneNodeSecurityHelper.generateDeviceKeyPair(algorithm);
            String pubPem = PhoneNodeSecurityHelper.exportPublicKeyToPem(kp.getPublic());
            String privPem = PhoneNodeSecurityHelper.exportPrivateKeyToPem(kp.getPrivate());

            PhoneNodeConfig config = PhoneNodeConfig.load(getContext());
            config.operatorKeyPem = privPem;
            config.save(getContext());

            JSObject ret = new JSObject();
            ret.put("publicKeyPem", pubPem);
            ret.put("algorithm", algorithm);
            ret.put("hasOperatorKey", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to generate operator identity: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void importOperatorCertificate(PluginCall call) {
        String certPem = call.getString("certPem", "");
        if (certPem == null || certPem.trim().isEmpty()) {
            call.reject("Empty certificate PEM");
            return;
        }
        try {
            PhoneNodeConfig config = PhoneNodeConfig.load(getContext());
            if (config.operatorKeyPem == null || config.operatorKeyPem.trim().isEmpty()) {
                call.reject("Cannot import certificate: no local operator private key exists. Generate or import operator key first.");
                return;
            }
            if (!PhoneNodeSecurityHelper.verifyKeyMatchesCertificate(certPem, config.operatorKeyPem)) {
                call.reject("Operator certificate public key does not match local operator private key");
                return;
            }
            config.operatorCertPem = certPem;
            config.save(getContext());

            java.util.List<java.security.cert.X509Certificate> certs = PhoneNodeSecurityHelper.parseCertificates(certPem);
            String fp = certs.isEmpty() ? "" : PhoneNodeSecurityHelper.computeCertSha256Digest(certs.get(0));

            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("operatorCertFingerprint", fp);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to import operator certificate: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void clearCredentials(PluginCall call) {
        String target = call.getString("target", "all");
        PhoneNodeConfig config = PhoneNodeConfig.load(getContext());
        if ("node".equals(target) || "all".equals(target)) {
            config.nodeKeyPem = "";
            config.nodeCertPem = "";
        }
        if ("operator".equals(target) || "all".equals(target)) {
            config.operatorKeyPem = "";
            config.operatorCertPem = "";
            config.artifactKeyPem = "";
            config.artifactCertPem = "";
        }
        config.save(getContext());
        if ("all".equals(target)) {
            PhoneNodeSecurityHelper.clearSecureStorage(getContext());
            PhoneNodeConfig.clearLoadCache();
        }
        JSObject ret = new JSObject();
        ret.put("cleared", target);
        call.resolve(ret);
    }

    enum PlaneTarget {
        OPERATOR,
        MISSION,
        ARTIFACT
    }

    /** Classifies an allowlisted HTTP path to the RoboGuide service plane that owns it. */
    static PlaneTarget resolvePlaneTarget(String path) {
        String clean = OperatorPathPolicy.cleanPath(path);
        if (clean == null) {
            return PlaneTarget.OPERATOR;
        }
        if (clean.equals("/v1/mission-requests")
                || clean.startsWith("/v1/mission-requests/")
                || clean.startsWith("/v1/http-commands/")) {
            return PlaneTarget.MISSION;
        }
        if (clean.equals("/v1/maps")
                || clean.startsWith("/v1/maps/")
                || clean.equals("/v1/memories")
                || clean.startsWith("/v1/memories/")
                || clean.startsWith("/v1/artifacts/")) {
            return PlaneTarget.ARTIFACT;
        }
        return PlaneTarget.OPERATOR;
    }

    /** Resolves the configured base URL for a RoboGuide HTTP plane. */
    static String resolveBaseUrl(PlaneTarget target, PhoneNodeConfig config) {
        if (target == PlaneTarget.MISSION
                && config != null && config.missionServiceUrl != null && !config.missionServiceUrl.trim().isEmpty()) {
            return config.missionServiceUrl.trim().replaceAll("/+$", "");
        }
        if (target == PlaneTarget.ARTIFACT
                && config != null && config.artifactHttpsUrl != null && !config.artifactHttpsUrl.trim().isEmpty()) {
            return config.artifactHttpsUrl.trim().replaceAll("/+$", "");
        }
        return config != null && config.operatorHttpsUrl != null && !config.operatorHttpsUrl.trim().isEmpty()
                ? config.operatorHttpsUrl.trim().replaceAll("/+$", "")
                : "http://127.0.0.1:8080";
    }

    static boolean isBinaryArtifactBlobPath(String path) {
        String clean = OperatorPathPolicy.cleanPath(path);
        return clean != null && clean.startsWith("/v1/artifacts/");
    }

    /** Resolves an optional explicit tenant selector header for Controller/Mission HTTP planes. */
    static String resolveTenantHeader(PlaneTarget plane, PhoneNodeConfig config) {
        if (plane == PlaneTarget.ARTIFACT || config == null || config.tenantId == null) {
            return null;
        }
        String trimmed = config.tenantId.trim();
        if (trimmed.isEmpty()
                || trimmed.length() > 128
                || trimmed.indexOf('\r') >= 0
                || trimmed.indexOf('\n') >= 0) {
            return null;
        }
        return trimmed;
    }

    private HttpURLConnection openPlaneConnection(
            PlaneTarget plane,
            PhoneNodeConfig config,
            String method,
            String path,
            String acceptHeader,
            int readTimeoutMs,
            String explicitIdemp) throws Exception {
        boolean isMissionRequest = plane == PlaneTarget.MISSION;
        boolean isArtifactRequest = plane == PlaneTarget.ARTIFACT;
        String base = resolveBaseUrl(plane, config);

        String fullUrl = base + (path.startsWith("/") ? path : ("/" + path));
        URL url = new URL(fullUrl);
        Network preferredNetwork = LanNetworkRouter.resolvePreferredNetwork(getContext(), url.getHost());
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
        conn.setRequestMethod(method);
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(readTimeoutMs);
        conn.setRequestProperty("Accept", acceptHeader);
        conn.setRequestProperty("Connection", "keep-alive");
        if (isMissionRequest) {
            String corrId = (explicitIdemp != null && !explicitIdemp.trim().isEmpty())
                    ? explicitIdemp.trim()
                    : ("mobile-" + UUID.randomUUID().toString());
            conn.setRequestProperty("X-RoboGuide-Correlation-Id", corrId);
            if ("POST".equals(method)) {
                conn.setRequestProperty("Idempotency-Key", corrId);
            }
        }
        String tenantHeader = resolveTenantHeader(plane, config);
        if (tenantHeader != null) {
            conn.setRequestProperty("X-RoboGuide-Tenant", tenantHeader);
        }

        if (conn instanceof HttpsURLConnection && config.useMtls) {
            String caCert = (!isArtifactRequest && config.operatorCaCertPem != null && !config.operatorCaCertPem.trim().isEmpty())
                    ? config.operatorCaCertPem
                    : config.serverCaCertPem;
            String clientCert = config.operatorCertPem;
            String clientKey = config.operatorKeyPem;
            if (isArtifactRequest) {
                if (config.artifactCertPem != null && !config.artifactCertPem.trim().isEmpty()
                        && config.artifactKeyPem != null && !config.artifactKeyPem.trim().isEmpty()) {
                    clientCert = config.artifactCertPem;
                    clientKey = config.artifactKeyPem;
                } else if (config.nodeCertPem != null && !config.nodeCertPem.trim().isEmpty()
                        && config.nodeKeyPem != null && !config.nodeKeyPem.trim().isEmpty()) {
                    clientCert = config.nodeCertPem;
                    clientKey = config.nodeKeyPem;
                }
            }
            PhoneNodeSecurityHelper.SslBundle bundle = getOrBuildSslBundle(
                    caCert,
                    clientCert,
                    clientKey);
            ((HttpsURLConnection) conn).setSSLSocketFactory(
                    LanNetworkRouter.bindToNetwork(bundle.socketFactory, preferredNetwork));
            String expectedServer = (!isArtifactRequest && config.operatorTlsServerName != null && !config.operatorTlsServerName.trim().isEmpty())
                    ? config.operatorTlsServerName.trim()
                    : config.tlsServerName;
            ((HttpsURLConnection) conn).setHostnameVerifier(
                    PhoneNodeSecurityHelper.createStrictHostnameVerifier(expectedServer));
        }
        return conn;
    }

    @PluginMethod
    public void operatorRequest(PluginCall call) {
        String rawMethod = call.getString("method", "GET");
        String method = (rawMethod != null ? rawMethod : "GET").toUpperCase(Locale.ROOT);
        String rawPath = call.getString("path", "/v1/inventory");
        String path = rawPath != null ? rawPath.trim() : "";
        JSObject bodyObj = call.getObject("body", null);

        if (!OperatorPathPolicy.isAllowed(method, path)) {
            call.reject("Forbidden operator request: " + method + " " + path);
            return;
        }

        executor.submit(() -> {
            HttpURLConnection conn = null;
            boolean shouldDisconnect = false;
            try {
                PhoneNodeConfig config = PhoneNodeConfig.load(getContext());
                PlaneTarget plane = resolvePlaneTarget(path);
                boolean isMissionRequest = plane == PlaneTarget.MISSION;
                boolean isBinaryBlob = isBinaryArtifactBlobPath(path);
                String explicitIdemp = call.getString("idempotencyKey", null);
                conn = openPlaneConnection(
                        plane,
                        config,
                        method,
                        path,
                        isBinaryBlob ? "*/*" : "application/json",
                        isMissionRequest ? 120000 : 15000,
                        explicitIdemp);

                if ("POST".equals(method)) {
                    conn.setRequestProperty("Content-Type", "application/json");
                    conn.setDoOutput(true);
                    byte[] bytes = (bodyObj != null ? bodyObj.toString() : "{}").getBytes(StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(bytes);
                    }
                }

                int code = conn.getResponseCode();
                String contentType = conn.getContentType();
                byte[] respBytes = new byte[0];
                try (InputStream is = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream()) {
                    if (is != null) {
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        byte[] buf = new byte[4096];
                        int n;
                        int total = 0;
                        int maxBytes = 10 * 1024 * 1024; // 10MB limit
                        while ((n = is.read(buf)) != -1) {
                            total += n;
                            if (total > maxBytes) {
                                shouldDisconnect = true;
                                throw new IllegalStateException("Operator response exceeded maximum size limit of 10MB");
                            }
                            baos.write(buf, 0, n);
                        }
                        respBytes = baos.toByteArray();
                    }
                }

                JSObject ret = new JSObject();
                ret.put("status", code);
                if (isBinaryBlob && code >= 200 && code < 300 && respBytes.length > 0
                        && (contentType == null || !contentType.contains("json"))) {
                    ret.put("mimeType", contentType != null ? contentType : "image/jpeg");
                    ret.put("dataBase64", android.util.Base64.encodeToString(respBytes, android.util.Base64.NO_WRAP));
                    ret.put("sizeBytes", respBytes.length);
                    call.resolve(ret);
                    return;
                }

                String respText = new String(respBytes, StandardCharsets.UTF_8);
                ret.put("rawBody", respText);
                try {
                    if (respText.trim().startsWith("{")) {
                        ret.put("data", new JSObject(respText));
                    } else if (respText.trim().startsWith("[")) {
                        ret.put("data", new JSArray(respText));
                    } else {
                        ret.put("data", respText);
                    }
                } catch (Exception ex) {
                    ret.put("data", respText);
                }
                call.resolve(ret);
            } catch (Exception e) {
                shouldDisconnect = true;
                LanNetworkRouter.clearNetworkCache();
                Log.e("PhoneNodePlugin", "operatorRequest failed for " + path + ": " + e.getMessage(), e);
                call.reject("Operator request error: " + e.getMessage(), e);
            } finally {
                if (shouldDisconnect && conn != null) conn.disconnect();
            }
        });
    }

    /**
     * Streams a RoboGuide map artifact (`/v1/artifacts/<digest>`) over the Artifact mTLS plane and
     * extracts only lightweight occupancy metadata + 2D raster, stopping immediately before any
     * multi-gigabyte `rtabmap.db` entry.
     */
    @PluginMethod
    public void fetchClusterMapBundle(PluginCall call) {
        String rawPath = call.getString("path", "");
        String path = rawPath != null ? rawPath.trim() : "";
        if (!OperatorPathPolicy.isAllowed("GET", path) || !isBinaryArtifactBlobPath(path)) {
            call.reject("Forbidden cluster map artifact path: " + path);
            return;
        }

        executor.submit(() -> {
            HttpURLConnection conn = null;
            try {
                PhoneNodeConfig config = PhoneNodeConfig.load(getContext());
                conn = openPlaneConnection(PlaneTarget.ARTIFACT, config, "GET", path, "*/*", 20000, null);
                int code = conn.getResponseCode();
                String contentType = conn.getContentType();
                JSObject ret = new JSObject();
                ret.put("status", code);
                if (contentType != null) {
                    ret.put("contentType", contentType);
                }
                if (code < 200 || code >= 300) {
                    try (InputStream err = conn.getErrorStream()) {
                        if (err != null) {
                            byte[] errBuf = new byte[4096];
                            int n = err.read(errBuf);
                            if (n > 0) {
                                ret.put("rawBody", new String(errBuf, 0, n, StandardCharsets.UTF_8));
                            }
                        }
                    }
                    call.resolve(ret);
                    return;
                }

                try (InputStream is = conn.getInputStream()) {
                    ClusterMapBundleExtractor.ExtractedMapBundle bundle =
                            ClusterMapBundleExtractor.extract(is, contentType);
                    ret.put("kind", bundle.kind);
                    ret.put("bytesRead", bundle.compressedBytesRead);
                    if (bundle.metaYaml != null) ret.put("metaYaml", bundle.metaYaml);
                    if (bundle.occupancyYaml != null) ret.put("occupancyYaml", bundle.occupancyYaml);
                    if (bundle.jsonText != null) ret.put("jsonText", bundle.jsonText);
                    if (bundle.pngBytes != null) {
                        ret.put("pngBase64", android.util.Base64.encodeToString(bundle.pngBytes, android.util.Base64.NO_WRAP));
                    }
                    if (bundle.pgmBytes != null) {
                        ret.put("pgmBase64", android.util.Base64.encodeToString(bundle.pgmBytes, android.util.Base64.NO_WRAP));
                    }
                }
                call.resolve(ret);
            } catch (Exception e) {
                Log.e("PhoneNodePlugin", "fetchClusterMapBundle failed for " + path + ": " + e.getMessage(), e);
                call.reject("Cluster map fetch error: " + e.getMessage(), e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        manager.disconnect();
        JSObject ret = new JSObject();
        ret.put("status", "disconnected");
        call.resolve(ret);
    }

    @PluginMethod
    public void getJournalRecords(PluginCall call) {
        int limit = call.getInt("limit", 50);
        JSONArray arr = journal.listExecutionsAsJson(limit);
        JSObject ret = new JSObject();
        try {
            ret.put("records", new JSArray(arr.toString()));
        } catch (Exception e) {
            ret.put("records", new JSArray());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void requestCameraPermission(PluginCall call) {
        if (getPermissionState("camera") != com.getcapacitor.PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermsCallback");
        } else {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
        }
    }

    @PermissionCallback
    private void cameraPermsCallback(PluginCall call) {
        boolean granted = getPermissionState("camera") == com.getcapacitor.PermissionState.GRANTED;
        if (granted) {
            promoteForegroundService();
        }
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    /**
     * Android 14+ only lets a camera-type foreground service be (re)promoted while the app is
     * visible, so re-assert it whenever the UI is in the foreground and the session is live.
     */
    private void promoteForegroundService() {
        try {
            PhoneNodeManager.NodeState s = manager.getState();
            if (s == PhoneNodeManager.NodeState.STREAMING || s == PhoneNodeManager.NodeState.REGISTERED
                    || s == PhoneNodeManager.NodeState.CONNECTING) {
                PhoneNodeForegroundService.startOrUpdate(getContext(), manager.getNodeId(), s.name(), manager.getDetail());
            }
        } catch (Throwable ignored) {}
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        promoteForegroundService();
    }

    @PluginMethod
    public void readArtifactPreview(PluginCall call) {
        String path = call.getString("path", "");
        executor.submit(() -> {
            try {
                java.io.File root = new java.io.File(getContext().getFilesDir(), "artifacts").getCanonicalFile();
                java.io.File f = new java.io.File(path == null ? "" : path).getCanonicalFile();
                if (!f.getPath().startsWith(root.getPath() + java.io.File.separator) || !f.isFile()) {
                    call.reject("Artifact is outside the local artifact store");
                    return;
                }
                long max = 8L * 1024 * 1024;
                if (f.length() <= 0 || f.length() > max) {
                    call.reject("Artifact size out of preview bounds: " + f.length());
                    return;
                }
                byte[] bytes = new byte[(int) f.length()];
                try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
                    int off = 0;
                    while (off < bytes.length) {
                        int n = in.read(bytes, off, bytes.length - off);
                        if (n < 0) break;
                        off += n;
                    }
                }
                JSObject ret = new JSObject();
                ret.put("mimeType", "image/jpeg");
                ret.put("dataBase64", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP));
                ret.put("sizeBytes", bytes.length);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Artifact preview failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void startCameraStream(PluginCall call) {
        executor.submit(() -> {
            boolean started = CameraStreamManager.getInstance().startStream(getContext());
            JSObject ret = new JSObject();
            ret.put("isStreaming", started);
            ret.put("streamUrl", CameraStreamManager.getInstance().getStreamUrl());
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void stopCameraStream(PluginCall call) {
        executor.submit(() -> {
            CameraStreamManager.getInstance().stopStream();
            JSObject ret = new JSObject();
            ret.put("isStreaming", false);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void manualCapture(PluginCall call) {
        String condition = call.getString("condition", "manual-test");
        String executionId = "manual-" + UUID.randomUUID().toString().substring(0, 8);
        CameraCaptureHelper.CaptureResult capture = CameraCaptureHelper.captureObservation(getContext(), executionId, condition);

        JSObject ret = new JSObject();
        ret.put("success", capture.success);
        if (capture.success) {
            ret.put("filePath", capture.filePath);
            ret.put("digest", capture.sha256Digest);
            ret.put("sizeBytes", capture.sizeBytes);
            ret.put("mimeType", capture.mimeType);
            ret.put("timestampMs", capture.timestampMs);
        } else {
            ret.put("error", capture.errorMessage);
        }
        call.resolve(ret);
    }

    private void triggerHapticAlert() {
        try {
            Context ctx = getContext();
            if (ctx == null) return;
            Vibrator v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createOneShot(200, VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    v.vibrate(200);
                }
            }
        } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void getPendingHumanTasks(PluginCall call) {
        JSArray arr = new JSArray();
        List<PhoneNodeManager.PendingHumanTask> tasks = manager.getPendingHumanTasks();
        for (PhoneNodeManager.PendingHumanTask task : tasks) {
            try {
                arr.put(JSObject.fromJSONObject(task.toJson()));
            } catch (Exception ignored) {}
        }
        JSObject ret = new JSObject();
        ret.put("tasks", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void respondHumanTask(PluginCall call) {
        String executionId = call.getString("executionId", "");
        String decision = call.getString("decision", "confirm");
        String note = call.getString("note", "");
        boolean attachCapture = Boolean.TRUE.equals(call.getBoolean("attachCapture", false));
        executor.submit(() -> {
            try {
                JSONObject resJson = manager.respondHumanTaskSync(executionId, decision, note, attachCapture);
                call.resolve(JSObject.fromJSONObject(resJson));
            } catch (Exception e) {
                call.reject("Failed to respond to human task: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void captureReferencePhoto(PluginCall call) {
        String label = call.getString("label", "target-reference");
        executor.submit(() -> {
            try {
                JSONObject resJson = manager.captureAndUploadReferencePhotoSync(label);
                call.resolve(JSObject.fromJSONObject(resJson));
            } catch (Exception e) {
                call.reject("Reference photo capture failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void pickReferencePhoto(PluginCall call) {
        try {
            CameraStreamManager.getInstance().stopStream();
        } catch (Throwable ignored) {}

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            try {
                Intent photoPicker = new Intent(MediaStore.ACTION_PICK_IMAGES);
                photoPicker.setType("image/*");
                startActivityForResult(call, photoPicker, "handlePickReferencePhotoResult");
                return;
            } catch (ActivityNotFoundException ignored) {
                /* Fall back cleanly to ACTION_GET_CONTENT */
            }
        }
        Intent fallbackIntent = new Intent(Intent.ACTION_GET_CONTENT);
        fallbackIntent.addCategory(Intent.CATEGORY_OPENABLE);
        fallbackIntent.setType("image/*");
        startActivityForResult(call, fallbackIntent, "handlePickReferencePhotoResult");
    }

    @ActivityCallback
    private void handlePickReferencePhotoResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        if (result == null
                || result.getResultCode() != Activity.RESULT_OK
                || result.getData() == null
                || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("success", false);
            ret.put("cancelled", true);
            ret.put("error", "已取消选择图片");
            call.resolve(ret);
            return;
        }
        final Uri sourceUri = result.getData().getData();
        final String label = call.getString("label", "相册参考图");
        executor.submit(() -> {
            try {
                JSONObject resJson = manager.importAndUploadReferencePhotoSync(sourceUri, label);
                call.resolve(JSObject.fromJSONObject(resJson));
            } catch (Exception e) {
                call.reject("Failed to import gallery reference photo: " + e.getMessage(), e);
            }
        });
    }
}
