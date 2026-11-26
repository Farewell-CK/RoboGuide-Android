package com.syswonder.roboguide.hub;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Pure allowlist for HTTP requests the JS layer may relay to the RoboGuide Controller Operator
 * and Artifact HTTP planes. Only routes implemented by RoboGuide are listed, each bound to its
 * exact HTTP method. Administrative mutations and artifact/map/memory publication or replica
 * writes are deliberately not relayable from the phone UI.
 */
public final class OperatorPathPolicy {
    private OperatorPathPolicy() {}

    private static final String ID = "[A-Za-z0-9._:\\-]{1,128}";
    private static final String CATALOG_ID = "[A-Za-z0-9][A-Za-z0-9._:\\-]{0,127}";
    private static final Pattern MISSION_SUBPATH_GET = Pattern.compile("^/v1/missions/" + ID + "(/[A-Za-z0-9\\-]{1,64})?$");
    private static final Pattern MISSION_REQUEST_GET = Pattern.compile("^/v1/mission-requests/" + ID + "(/[A-Za-z0-9\\-]{1,64}(/" + ID + ")?)?$");
    private static final Pattern MISSION_REQUEST_BY_MISSION_GET = Pattern.compile("^/v1/mission-requests/by-mission/" + ID + "$");
    private static final Pattern MISSION_REQUEST_CMD_POST = Pattern.compile("^/v1/mission-requests/" + ID + "/(messages|execute|approve|retry|cancel)$");
    private static final Pattern ARTIFACT_GET = Pattern.compile("^/v1/artifacts/" + ID + "(/[A-Za-z0-9\\-]{1,64})?$");
    private static final Pattern MAP_REVISION_GET = Pattern.compile("^/v1/maps/" + CATALOG_ID + "/revisions/" + CATALOG_ID + "$");
    private static final Pattern MEMORY_REVISION_GET = Pattern.compile("^/v1/memories/" + CATALOG_ID + "/revisions/" + CATALOG_ID + "$");
    private static final Pattern EXECUTION_GET = Pattern.compile("^/v1/executions/" + ID + "(/[A-Za-z0-9\\-]{1,64})?$");
    private static final Pattern GROUP_GET = Pattern.compile("^/v1/groups/" + ID + "(/[A-Za-z0-9\\-]{1,64})?$");
    private static final Pattern MISSION_CANCEL = Pattern.compile("^/v1/missions/" + ID + "/cancel$");
    private static final Pattern EXECUTION_CANCEL = Pattern.compile("^/v1/executions/" + ID + "/cancel$");

    private static final java.util.Set<String> GET_EXACT = new java.util.HashSet<>(java.util.Arrays.asList(
            "/healthz", "/readyz",
            "/v1/inventory",
            "/v1/mission-requests",
            "/v1/state/records", "/v1/state/providers",
            "/v1/memory/providers",
            "/v1/maps",
            "/v1/memories",
            "/v1/node-identities",
            "/v1/resource-allocations",
            "/v1/scheduling-reservations",
            "/v1/execution-attempts",
            "/v1/events",
            "/v1/artifact-authorizations"));

    private static final java.util.Set<String> POST_EXACT = new java.util.HashSet<>(java.util.Arrays.asList(
            "/v1/missions",
            "/v1/mission-requests",
            "/v1/http-commands/observe",
            "/v1/http-commands/reconcile",
            "/v1/missions/validate-plan",
            "/v1/missions/assess-initial-support"));

    /** Returns the path without its query string, or null if the path is structurally unsafe. */
    static String cleanPath(String path) {
        if (path == null) return null;
        String trimmed = path.trim();
        if (trimmed.isEmpty() || !trimmed.startsWith("/")) return null;
        if (trimmed.contains("..") || trimmed.contains("//") || trimmed.contains("\\")) return null;
        for (int i = 0; i < trimmed.length(); i++) {
            char c = trimmed.charAt(i);
            if (c <= 0x20 || c == 0x7f) return null;
        }
        int q = trimmed.indexOf('?');
        String clean = q >= 0 ? trimmed.substring(0, q) : trimmed;
        if (clean.length() > 1 && clean.endsWith("/")) return null;
        return clean;
    }

    public static boolean isAllowed(String method, String path) {
        if (method == null) return false;
        String clean = cleanPath(path);
        if (clean == null) return false;
        boolean hasQuery = path.indexOf('?') >= 0;
        switch (method.toUpperCase(Locale.ROOT)) {
            case "GET":
                return GET_EXACT.contains(clean)
                        || MISSION_SUBPATH_GET.matcher(clean).matches() && !MISSION_CANCEL.matcher(clean).matches()
                        || MISSION_REQUEST_GET.matcher(clean).matches() && !MISSION_REQUEST_CMD_POST.matcher(clean).matches()
                        || MISSION_REQUEST_BY_MISSION_GET.matcher(clean).matches()
                        || ARTIFACT_GET.matcher(clean).matches()
                        || MAP_REVISION_GET.matcher(clean).matches()
                        || MEMORY_REVISION_GET.matcher(clean).matches()
                        || EXECUTION_GET.matcher(clean).matches()
                        || GROUP_GET.matcher(clean).matches();
            case "POST":
                if (hasQuery) return false;
                return POST_EXACT.contains(clean)
                        || MISSION_REQUEST_CMD_POST.matcher(clean).matches()
                        || MISSION_CANCEL.matcher(clean).matches()
                        || EXECUTION_CANCEL.matcher(clean).matches();
            default:
                return false;
        }
    }
}
