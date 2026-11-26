package com.syswonder.roboguide.hub;

import android.content.Context;
import org.json.JSONObject;

import java.io.File;
import java.security.cert.X509Certificate;
import java.util.List;

/**
 * Structured configuration model for RoboGuide Phone Node & Operator connection.
 * Holds endpoint coordinates, cluster identifier, and PKI mTLS credentials.
 * Preserves private keys natively so that redacted UI configurations and automatic
 * reconnects never overwrite stored keys with empty values.
 */
public class PhoneNodeConfig {

    private static volatile PhoneNodeConfig activeVault = new PhoneNodeConfig();

    public String clusterId = "roboguide-field-cluster";
    public String nodeId = "";
    public String nodeGrpcHost = "192.168.20.113";
    public int nodeGrpcPort = 50051;
    public String operatorHttpsUrl = "https://192.168.20.113:8080";
    public String missionServiceUrl = "https://192.168.20.113:8073";
    public String artifactHttpsUrl = "https://192.168.20.113:8090";
    public String tlsServerName = "localhost";
    public String operatorTlsServerName = "localhost";
    public boolean useMtls = false;
    public boolean enableEdgeNode = false;

    // Certificates and keys (PEM encoded)
    public String serverCaCertPem = "";
    public String operatorCaCertPem = "";
    public String nodeCertPem = "";
    public String nodeKeyPem = "";
    public String operatorCertPem = "";
    public String operatorKeyPem = "";
    public String artifactCertPem = "";
    public String artifactKeyPem = "";
    public String operatorRole = "viewer";
    public String tenantId = "local";

    public PhoneNodeConfig() {}

    public static PhoneNodeConfig getActiveVault() {
        return activeVault;
    }

    public static void setActiveVault(PhoneNodeConfig cfg) {
        if (cfg != null) {
            activeVault = cfg;
        }
    }

    public static PhoneNodeConfig fromJson(JSONObject json) {
        return fromJson(json, activeVault);
    }

    public static PhoneNodeConfig fromJson(JSONObject json, PhoneNodeConfig fallback) {
        PhoneNodeConfig cfg = new PhoneNodeConfig();
        if (json == null) {
            if (fallback != null) {
                cfg.nodeKeyPem = fallback.nodeKeyPem;
                cfg.operatorKeyPem = fallback.operatorKeyPem;
            }
            return cfg;
        }

        cfg.clusterId = json.optString("clusterId", "roboguide-field-cluster");
        cfg.nodeId = json.optString("nodeId", "");
        cfg.nodeGrpcHost = json.optString("nodeGrpcHost", "192.168.20.113");
        cfg.nodeGrpcPort = json.optInt("nodeGrpcPort", 50051);
        cfg.operatorHttpsUrl = json.optString("operatorHttpsUrl", "https://192.168.20.113:8080");
        cfg.missionServiceUrl = json.optString("missionServiceUrl", "https://192.168.20.113:8073");
        cfg.artifactHttpsUrl = json.optString("artifactHttpsUrl", "https://192.168.20.113:8090");
        cfg.tlsServerName = json.optString("tlsServerName", "localhost");
        cfg.operatorTlsServerName = json.optString("operatorTlsServerName", "localhost");
        cfg.useMtls = json.optBoolean("useMtls", false);
        cfg.enableEdgeNode = json.optBoolean("enableEdgeNode", false);

        cfg.serverCaCertPem = json.optString("serverCaCertPem", "");
        cfg.operatorCaCertPem = json.optString("operatorCaCertPem", "");
        cfg.nodeCertPem = json.optString("nodeCertPem", "");
        cfg.operatorCertPem = json.optString("operatorCertPem", "");
        cfg.artifactCertPem = json.optString("artifactCertPem", "");
        cfg.operatorRole = json.optString("operatorRole", "viewer");
        if (json.has("tenantId")) {
            cfg.tenantId = json.optString("tenantId", "").trim();
        } else if (fallback != null && fallback.tenantId != null) {
            cfg.tenantId = fallback.tenantId.trim();
        }

        // Preserve stored keys unless explicitly cleared
        boolean clearNodeKey = json.optBoolean("clearNodeKey", false);
        String inputNodeKey = json.optString("nodeKeyPem", "");
        if (clearNodeKey) {
            cfg.nodeKeyPem = "";
        } else if (!inputNodeKey.trim().isEmpty()) {
            cfg.nodeKeyPem = inputNodeKey.trim();
        } else if (fallback != null && fallback.nodeKeyPem != null && !fallback.nodeKeyPem.trim().isEmpty()) {
            cfg.nodeKeyPem = fallback.nodeKeyPem.trim();
        }

        boolean clearOperatorKey = json.optBoolean("clearOperatorKey", false);
        String inputOpKey = json.optString("operatorKeyPem", "");
        if (clearOperatorKey) {
            cfg.operatorKeyPem = "";
        } else if (!inputOpKey.trim().isEmpty()) {
            cfg.operatorKeyPem = inputOpKey.trim();
        } else if (fallback != null && fallback.operatorKeyPem != null && !fallback.operatorKeyPem.trim().isEmpty()) {
            cfg.operatorKeyPem = fallback.operatorKeyPem.trim();
        }

        boolean clearArtifactKey = json.optBoolean("clearArtifactKey", false);
        String inputArtKey = json.optString("artifactKeyPem", "");
        if (clearArtifactKey) {
            cfg.artifactKeyPem = "";
        } else if (!inputArtKey.trim().isEmpty()) {
            cfg.artifactKeyPem = inputArtKey.trim();
        } else if (fallback != null && fallback.artifactKeyPem != null && !fallback.artifactKeyPem.trim().isEmpty()) {
            cfg.artifactKeyPem = fallback.artifactKeyPem.trim();
        }

        return cfg;
    }

    public JSONObject toJson(boolean includePrivateKeys) {
        // Record current instance in active vault so subsequent conversions retain credentials
        if (includePrivateKeys || (nodeKeyPem != null && !nodeKeyPem.isEmpty()) || (operatorKeyPem != null && !operatorKeyPem.isEmpty())) {
            activeVault = this;
        }

        JSONObject obj = new JSONObject();
        try {
            obj.put("clusterId", clusterId);
            obj.put("nodeId", nodeId);
            obj.put("nodeGrpcHost", nodeGrpcHost);
            obj.put("nodeGrpcPort", nodeGrpcPort);
            obj.put("operatorHttpsUrl", operatorHttpsUrl);
            obj.put("missionServiceUrl", missionServiceUrl);
            obj.put("artifactHttpsUrl", artifactHttpsUrl);
            obj.put("tlsServerName", tlsServerName);
            obj.put("operatorTlsServerName", operatorTlsServerName);
            obj.put("useMtls", useMtls);
            obj.put("enableEdgeNode", enableEdgeNode);

            obj.put("serverCaCertPem", serverCaCertPem);
            obj.put("operatorCaCertPem", operatorCaCertPem);
            obj.put("nodeCertPem", nodeCertPem);
            obj.put("operatorCertPem", operatorCertPem);
            obj.put("artifactCertPem", artifactCertPem);
            obj.put("operatorRole", operatorRole);
            obj.put("tenantId", tenantId != null ? tenantId : "");

            // Compute fingerprints for quick UI audit and server whitelist registration
            String nodeFp = "";
            if (!nodeCertPem.isEmpty()) {
                try {
                    List<X509Certificate> certs = PhoneNodeSecurityHelper.parseCertificates(nodeCertPem);
                    if (!certs.isEmpty()) {
                        nodeFp = PhoneNodeSecurityHelper.computeCertSha256Digest(certs.get(0));
                    }
                } catch (Exception ignored) {}
            }
            obj.put("nodeCertFingerprint", nodeFp);

            String operFp = "";
            if (!operatorCertPem.isEmpty()) {
                try {
                    List<X509Certificate> certs = PhoneNodeSecurityHelper.parseCertificates(operatorCertPem);
                    if (!certs.isEmpty()) {
                        operFp = PhoneNodeSecurityHelper.computeCertSha256Digest(certs.get(0));
                    }
                } catch (Exception ignored) {}
            }
            obj.put("operatorCertFingerprint", operFp);

            obj.put("hasNodeKey", nodeKeyPem != null && !nodeKeyPem.trim().isEmpty());
            obj.put("hasOperatorKey", operatorKeyPem != null && !operatorKeyPem.trim().isEmpty());
            obj.put("hasArtifactKey", artifactKeyPem != null && !artifactKeyPem.trim().isEmpty());

            if (includePrivateKeys) {
                obj.put("nodeKeyPem", nodeKeyPem);
                obj.put("operatorKeyPem", operatorKeyPem);
                obj.put("artifactKeyPem", artifactKeyPem);
            }
        } catch (Exception ignored) {}
        return obj;
    }

    private static final class CachedLoad {
        final String path;
        final long lastModified;
        final long length;
        final PhoneNodeConfig snapshot;

        CachedLoad(String path, long lastModified, long length, PhoneNodeConfig snapshot) {
            this.path = path;
            this.lastModified = lastModified;
            this.length = length;
            this.snapshot = snapshot;
        }
    }

    private static volatile CachedLoad cachedLoad = null;

    static void clearLoadCache() {
        cachedLoad = null;
    }

    public PhoneNodeConfig copy() {
        PhoneNodeConfig clone = new PhoneNodeConfig();
        clone.clusterId = this.clusterId;
        clone.nodeId = this.nodeId;
        clone.nodeGrpcHost = this.nodeGrpcHost;
        clone.nodeGrpcPort = this.nodeGrpcPort;
        clone.operatorHttpsUrl = this.operatorHttpsUrl;
        clone.missionServiceUrl = this.missionServiceUrl;
        clone.artifactHttpsUrl = this.artifactHttpsUrl;
        clone.tlsServerName = this.tlsServerName;
        clone.operatorTlsServerName = this.operatorTlsServerName;
        clone.useMtls = this.useMtls;
        clone.enableEdgeNode = this.enableEdgeNode;
        clone.serverCaCertPem = this.serverCaCertPem;
        clone.operatorCaCertPem = this.operatorCaCertPem;
        clone.nodeCertPem = this.nodeCertPem;
        clone.nodeKeyPem = this.nodeKeyPem;
        clone.operatorCertPem = this.operatorCertPem;
        clone.operatorKeyPem = this.operatorKeyPem;
        clone.artifactCertPem = this.artifactCertPem;
        clone.artifactKeyPem = this.artifactKeyPem;
        clone.operatorRole = this.operatorRole;
        clone.tenantId = this.tenantId;
        return clone;
    }

    public void save(Context context) {
        activeVault = this;
        PhoneNodeSecurityHelper.saveCredentialsToSecureStorage(context, toJson(true));
        if (context != null) {
            File credFile = new File(new File(context.getFilesDir(), "security"), "credentials.json");
            if (credFile.exists()) {
                cachedLoad = new CachedLoad(
                        credFile.getAbsolutePath(), credFile.lastModified(), credFile.length(), this.copy());
            } else {
                cachedLoad = null;
            }
        } else {
            cachedLoad = null;
        }
    }

    public static PhoneNodeConfig load(Context context) {
        if (context != null) {
            File credFile = new File(new File(context.getFilesDir(), "security"), "credentials.json");
            if (!credFile.exists()) {
                cachedLoad = null;
                return new PhoneNodeConfig();
            }
            String absPath = credFile.getAbsolutePath();
            long mod = credFile.lastModified();
            long len = credFile.length();
            CachedLoad cur = cachedLoad;
            if (cur != null && cur.path.equals(absPath) && cur.lastModified == mod && cur.length == len) {
                return cur.snapshot.copy();
            }
            JSONObject json = PhoneNodeSecurityHelper.loadCredentialsFromSecureStorage(context);
            PhoneNodeConfig loaded = fromJson(json, null);
            if ((loaded.nodeKeyPem != null && !loaded.nodeKeyPem.isEmpty())
                    || (loaded.operatorKeyPem != null && !loaded.operatorKeyPem.isEmpty())) {
                activeVault = loaded;
            }
            cachedLoad = new CachedLoad(absPath, credFile.lastModified(), credFile.length(), loaded.copy());
            return loaded;
        }
        JSONObject json = PhoneNodeSecurityHelper.loadCredentialsFromSecureStorage(null);
        return fromJson(json, null);
    }
}
