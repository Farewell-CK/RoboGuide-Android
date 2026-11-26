package com.syswonder.roboguide.hub;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class OperatorPathPolicyTest {

    @Test
    public void relaysRealControllerReadRoutes() {
        for (String p : new String[]{
                "/healthz", "/readyz", "/v1/inventory", "/v1/state/records",
                "/v1/state/records?object_type=device.battery&include_stale=false",
                "/v1/state/providers", "/v1/memory/providers",
                "/v1/maps", "/v1/maps?limit=10",
                "/v1/maps/1101_visual_dog2/revisions/r1",
                "/v1/maps/map-a/revisions/rev_2.1:prod",
                "/v1/maps/map-a/revisions/r1?include=manifest",
                "/v1/memories", "/v1/memories?kind=spatial",
                "/v1/memories/semantic-front-desk/revisions/r1",
                "/v1/memories/1101_visual_dog2/revisions/rev_1.0:a",
                "/v1/node-identities", "/v1/events?after_sequence=3", "/v1/execution-attempts",
                "/v1/missions/mission-phone-1700000000000",
                "/v1/missions/mission-phone-1700000000000/execution-attempts",
                "/v1/mission-requests",
                "/v1/mission-requests?limit=20",
                "/v1/mission-requests/request-123",
                "/v1/mission-requests/by-mission/mission-123",
                "/v1/artifacts/sha256:18c5d871ed4bf7409883f55dbbad327d9354e3cf36868e1c8357ab024af25b48",
                "/v1/executions/exec-1/progress", "/v1/groups/group-1"}) {
            assertTrue(p, OperatorPathPolicy.isAllowed("GET", p));
        }
        assertTrue(OperatorPathPolicy.isAllowed("get", "/v1/maps/1101_visual_dog2/revisions/r1"));
        assertTrue(OperatorPathPolicy.isAllowed("GET", "/v1/maps/" + repeat('m', 128) + "/revisions/" + repeat('r', 128)));
    }

    @Test
    public void relaysOnlyOperatorLevelMutations() {
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/missions"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/mission-requests"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/mission-requests/request-1/messages"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/mission-requests/request-1/execute"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/mission-requests/request-1/approve"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/mission-requests/request-1/cancel"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/http-commands/observe"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/http-commands/reconcile"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/missions/validate-plan"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/missions/assess-initial-support"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/missions/m-1/cancel"));
        assertTrue(OperatorPathPolicy.isAllowed("POST", "/v1/executions/e-1/cancel"));
    }

    @Test
    public void rejectsAdministrativeAndUnknownRoutes() {
        for (String p : new String[]{
                "/v1/missions/m-1/resume", "/v1/missions/m-1/review", "/v1/groups/g/recover",
                "/v1/executions/e/recover", "/v1/node-identities/commands", "/v1/artifact-authorizations",
                "/v1/authority/recover", "/v1/maintenance/archive", "/v1/tenant-migrations",
                "/v1/health", "/v1/clusters/x", "/v1/artifacts/sha256:abc"}) {
            assertFalse(p, OperatorPathPolicy.isAllowed("POST", p));
        }
        assertFalse(OperatorPathPolicy.isAllowed("GET", "/v1/maintenance/archive"));
        assertFalse(OperatorPathPolicy.isAllowed("GET", "/v1/health"));
        assertFalse(OperatorPathPolicy.isAllowed("GET", "/v1/clusters/x"));
    }

    @Test
    public void rejectsMethodsTheControllerDoesNotImplement() {
        assertFalse(OperatorPathPolicy.isAllowed("PUT", "/v1/missions"));
        assertFalse(OperatorPathPolicy.isAllowed("DELETE", "/v1/missions/m-1"));
        assertFalse(OperatorPathPolicy.isAllowed("POST", "/v1/inventory"));
        assertFalse(OperatorPathPolicy.isAllowed("GET", "/v1/missions/m-1/cancel"));
    }

    @Test
    public void rejectsTraversalAndMalformedPaths() {
        for (String p : new String[]{
                null, "", "v1/inventory", "/v1/../v1/inventory", "/v1//inventory", "/v1/inventory/",
                "/v1/missions/m 1", "/v1/missions/m\n1", "/v1\\inventory", "/v1/missions/%2e%2e"}) {
            assertFalse(String.valueOf(p), OperatorPathPolicy.isAllowed("GET", p));
        }
        assertFalse(OperatorPathPolicy.isAllowed("POST", "/v1/missions?x=1"));
        assertFalse(OperatorPathPolicy.isAllowed(null, "/v1/inventory"));
    }

    @Test
    public void rejectsMapAndMemoryMutationsAndUnexposedSubpaths() {
        for (String p : new String[]{
                "/v1/maps", "/v1/maps/map-a/revisions/r1",
                "/v1/maps/map-a/revisions/r1/replicas",
                "/v1/maps/map-a/revisions/r1/localization-evidence",
                "/v1/memories", "/v1/memories/mem-a/revisions/r1",
                "/v1/memories/mem-a/revisions/r1/replicas",
                "/v1/memory/providers",
                "/v1/artifact-uploads"}) {
            assertFalse("POST " + p, OperatorPathPolicy.isAllowed("POST", p));
            assertFalse("PUT " + p, OperatorPathPolicy.isAllowed("PUT", p));
            assertFalse("DELETE " + p, OperatorPathPolicy.isAllowed("DELETE", p));
        }
        assertFalse(OperatorPathPolicy.isAllowed("PUT", "/v1/artifact-uploads/u1/content"));
        assertFalse(OperatorPathPolicy.isAllowed("POST", "/v1/artifact-uploads/u1/finalize"));
        assertFalse(OperatorPathPolicy.isAllowed("DELETE", "/v1/artifact-uploads/u1"));
        assertFalse(OperatorPathPolicy.isAllowed("PATCH", "/v1/maps"));
        assertFalse(OperatorPathPolicy.isAllowed("HEAD", "/v1/memories"));

        for (String p : new String[]{
                "/v1/maps/", "/v1/maps/map-a", "/v1/maps/map-a/revisions", "/v1/maps/map-a/revisions/",
                "/v1/maps/map-a/other/r1", "/v1/maps/map-a/revisions/r1/replicas",
                "/v1/maps/map-a/revisions/r1/localization-evidence", "/v1/maps/map-a/revisions/r1/extra",
                "/v1/memories/", "/v1/memories/mem-a", "/v1/memories/mem-a/revisions", "/v1/memories/mem-a/revisions/",
                "/v1/memories/mem-a/other/r1", "/v1/memories/mem-a/revisions/r1/replicas",
                "/v1/memories/mem-a/revisions/r1/extra", "/v1/memory/providers/extra"}) {
            assertFalse("GET " + p, OperatorPathPolicy.isAllowed("GET", p));
        }
    }

    @Test
    public void rejectsMapAndMemoryTraversalAndUnexpectedCharacters() {
        for (String p : new String[]{
                "/v1/maps/../v1/maps",
                "/v1/maps/../revisions/r1",
                "/v1/maps/map-a/revisions/..",
                "/v1/maps/a..b/revisions/r1",
                "/v1/maps/./revisions/r1",
                "/v1/maps/map-a/revisions/.",
                "/v1/maps/.hidden/revisions/r1",
                "/v1/maps/map-a/revisions/.hidden",
                "/v1/maps/-dash/revisions/r1",
                "/v1/maps/_under/revisions/r1",
                "/v1/maps/:colon/revisions/r1",
                "/v1/maps/%2e%2e/revisions/r1",
                "/v1/maps/map%2fa/revisions/r1",
                "/v1/maps/map-a/revisions/%2E%2E",
                "/v1/maps//revisions/r1",
                "/v1/maps/map-a//revisions/r1",
                "/v1/maps\\map-a/revisions/r1",
                "/v1/maps/map a/revisions/r1",
                "/v1/maps/map-a/revisions/r\n1",
                "/v1/maps/map-a/revisions/r1#frag",
                "/v1/maps#frag",
                "/v1/maps;jsessionid=1",
                "/v1/maps/map-a;x=1/revisions/r1",
                "/v1/maps/" + repeat('m', 129) + "/revisions/r1",
                "/v1/maps/map-a/revisions/" + repeat('r', 129),
                "/v1/memories/./revisions/r1",
                "/v1/memories/mem-a/revisions/.",
                "/v1/memories/../revisions/r1",
                "/v1/memories/.hidden/revisions/r1",
                "/v1/memories/%2e/revisions/r1",
                "/v1/memories/mem-a/revisions/%2f",
                "/v1/memories/mem-a/revisions/r1#frag",
                "/v1/memories/" + repeat('m', 129) + "/revisions/r1"}) {
            assertFalse("GET " + p, OperatorPathPolicy.isAllowed("GET", p));
        }
    }

    @Test
    public void routesArtifactOperatorAndMissionPlanesCorrectly() {
        PhoneNodeConfig cfg = new PhoneNodeConfig();
        cfg.operatorHttpsUrl = "https://192.168.20.113:8080/";
        cfg.missionServiceUrl = "https://192.168.20.113:8073/";
        cfg.artifactHttpsUrl = "https://192.168.20.113:8090/";

        for (String p : new String[]{
                "/v1/maps",
                "/v1/maps?limit=10",
                "/v1/maps/1101_visual_dog2/revisions/r1",
                "/v1/memories",
                "/v1/memories?kind=spatial",
                "/v1/memories/semantic-front-desk/revisions/r1"}) {
            PhoneNodePlugin.PlaneTarget plane = PhoneNodePlugin.resolvePlaneTarget(p);
            assertEquals("Artifact HTTP plane for " + p, PhoneNodePlugin.PlaneTarget.ARTIFACT, plane);
            assertEquals("https://192.168.20.113:8090", PhoneNodePlugin.resolveBaseUrl(plane, cfg));
            assertFalse("Catalog route is JSON not binary blob: " + p, PhoneNodePlugin.isBinaryArtifactBlobPath(p));
        }

        String blobPath = "/v1/artifacts/sha256:18c5d871ed4bf7409883f55dbbad327d9354e3cf36868e1c8357ab024af25b48";
        assertEquals(PhoneNodePlugin.PlaneTarget.ARTIFACT, PhoneNodePlugin.resolvePlaneTarget(blobPath));
        assertEquals("https://192.168.20.113:8090", PhoneNodePlugin.resolveBaseUrl(PhoneNodePlugin.PlaneTarget.ARTIFACT, cfg));
        assertTrue(PhoneNodePlugin.isBinaryArtifactBlobPath(blobPath));

        for (String p : new String[]{
                "/v1/memory/providers",
                "/v1/state/providers",
                "/v1/state/records?include_stale=false",
                "/v1/inventory",
                "/v1/missions/m-1",
                "/v1/executions/e-1/progress",
                "/v1/groups/g-1/recovery"}) {
            PhoneNodePlugin.PlaneTarget plane = PhoneNodePlugin.resolvePlaneTarget(p);
            assertEquals("Controller Operator plane for " + p, PhoneNodePlugin.PlaneTarget.OPERATOR, plane);
            assertEquals("https://192.168.20.113:8080", PhoneNodePlugin.resolveBaseUrl(plane, cfg));
            assertFalse(PhoneNodePlugin.isBinaryArtifactBlobPath(p));
        }

        for (String p : new String[]{
                "/v1/mission-requests",
                "/v1/mission-requests?limit=20",
                "/v1/mission-requests/req-1",
                "/v1/http-commands/observe",
                "/v1/http-commands/reconcile"}) {
            PhoneNodePlugin.PlaneTarget plane = PhoneNodePlugin.resolvePlaneTarget(p);
            assertEquals("Mission service plane for " + p, PhoneNodePlugin.PlaneTarget.MISSION, plane);
            assertEquals("https://192.168.20.113:8073", PhoneNodePlugin.resolveBaseUrl(plane, cfg));
        }

        PhoneNodeConfig emptyCfg = new PhoneNodeConfig();
        emptyCfg.operatorHttpsUrl = "";
        emptyCfg.missionServiceUrl = "";
        emptyCfg.artifactHttpsUrl = "";
        assertEquals("http://127.0.0.1:8080", PhoneNodePlugin.resolveBaseUrl(PhoneNodePlugin.PlaneTarget.ARTIFACT, emptyCfg));
        assertEquals("http://127.0.0.1:8080", PhoneNodePlugin.resolveBaseUrl(PhoneNodePlugin.PlaneTarget.OPERATOR, emptyCfg));
    }

    @Test
    public void resolvesTenantHeaderCleanlyAndExcludesArtifactPlane() throws Exception {
        // Default config sends "local" on Controller (:8080) and Mission (:8073), never on Artifact (:8090)
        PhoneNodeConfig defaultCfg = PhoneNodeConfig.fromJson(new org.json.JSONObject("{}"), null);
        assertEquals("local", defaultCfg.tenantId);
        assertEquals("local", PhoneNodePlugin.resolveTenantHeader(PhoneNodePlugin.PlaneTarget.OPERATOR, defaultCfg));
        assertEquals("local", PhoneNodePlugin.resolveTenantHeader(PhoneNodePlugin.PlaneTarget.MISSION, defaultCfg));
        assertEquals(null, PhoneNodePlugin.resolveTenantHeader(PhoneNodePlugin.PlaneTarget.ARTIFACT, defaultCfg));

        // Explicit blank tenantId suppresses header; whitespace/newline values are rejected
        PhoneNodeConfig customCfg = PhoneNodeConfig.fromJson(new org.json.JSONObject("{\"tenantId\":\"  team-a  \"}"), null);
        assertEquals("team-a", PhoneNodePlugin.resolveTenantHeader(PhoneNodePlugin.PlaneTarget.OPERATOR, customCfg));

        PhoneNodeConfig blankCfg = PhoneNodeConfig.fromJson(new org.json.JSONObject("{\"tenantId\":\"\"}"), null);
        assertEquals("", blankCfg.tenantId);
        assertEquals(null, PhoneNodePlugin.resolveTenantHeader(PhoneNodePlugin.PlaneTarget.OPERATOR, blankCfg));

        blankCfg.tenantId = "bad\r\ntenant";
        assertEquals(null, PhoneNodePlugin.resolveTenantHeader(PhoneNodePlugin.PlaneTarget.OPERATOR, blankCfg));
    }

    @Test
    public void parsesCertificatesWithLeadingOpenSslTextAndRejectsInvalidCa() throws Exception {
        String dummyPem =
                "-----BEGIN CERTIFICATE-----\n"
                + "MIIBTDCB8qADAgECAgkAqYAAayp8SDwwCgYIKoZIzj0EAwMwGjEYMBYGA1UEAxMP\n"
                + "dW5pdC10ZXN0LWR1bW15MB4XDTI2MTExOTA2NDgwMVoXDTM2MTExNjA2NDgwMVow\n"
                + "GjEYMBYGA1UEAxMPdW5pdC10ZXN0LWR1bW15MFkwEwYHKoZIzj0CAQYIKoZIzj0D\n"
                + "AQcDQgAEJIc2OAxfPp5BC5qMakPqBAgAd07ZcCyeTlZ0z7TfeeJy4094DbTZr/ow\n"
                + "8husFYKfoN5g8J2vG2kW7TGmmkJUeKMhMB8wHQYDVR0OBBYEFHQxPCSyGgznmMsx\n"
                + "4oFMbRqqO6z3MAoGCCqGSM49BAMDA0kAMEYCIQDx3k/F+BktvqWcSroDXh2YMbIn\n"
                + "ouseBm3qXJhXgU4k8AIhAMxfKPy7TTehPvog4ufzkclpbpDd6Sb4x/dCS9oGwwXk\n"
                + "-----END CERTIFICATE-----";
        String openSslTextPrefixed =
                "Certificate:\n    Data:\n        Version: 3 (0x2)\n"
                + "        Serial Number: 4096 (0x1000)\n"
                + dummyPem;

        java.util.List<java.security.cert.X509Certificate> parsed =
                PhoneNodeSecurityHelper.parseCertificates(openSslTextPrefixed);
        assertEquals(1, parsed.size());
        assertEquals("CN=unit-test-dummy", parsed.get(0).getSubjectX500Principal().getName());

        PhoneNodeSecurityHelper.SslBundle bundle =
                PhoneNodeSecurityHelper.buildSslBundle(openSslTextPrefixed, null, null);
        assertEquals(1, bundle.trustManager.getAcceptedIssuers().length);

        boolean rejectedEmpty = false;
        try {
            PhoneNodeSecurityHelper.buildSslBundle("Certificate:\n    Data:\n        Version: 3\n", null, null);
        } catch (IllegalArgumentException expected) {
            rejectedEmpty = true;
        }
        assertTrue("Non-empty CA without PEM blocks must fail instead of creating an empty TrustStore", rejectedEmpty);
    }

    private static String repeat(char c, int count) {
        StringBuilder sb = new StringBuilder(count);
        for (int i = 0; i < count; i++) {
            sb.append(c);
        }
        return sb.toString();
    }
}
