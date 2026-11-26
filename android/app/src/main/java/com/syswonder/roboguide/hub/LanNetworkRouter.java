package com.syswonder.roboguide.hub;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;

import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.Socket;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import javax.net.ssl.SSLSocketFactory;

/**
 * Routes private LAN IPv4 traffic (such as 192.168.x.x / 10.x.x.x robot clusters)
 * over the active Wi-Fi or Ethernet {@link Network} so multi-network dual-SIM / 5G
 * default-route shifts never leak local cluster requests onto cellular interfaces.
 */
final class LanNetworkRouter {

    private LanNetworkRouter() {}

    /**
     * Parses a dotted-quad IPv4 literal (optionally bracketed) into 4 unsigned bytes,
     * returning {@code null} for hostnames, IPv6 addresses, or invalid literals.
     */
    static byte[] parseIpv4Literal(String host) {
        if (host == null) {
            return null;
        }
        String trimmed = host.trim();
        if (trimmed.startsWith("[") && trimmed.endsWith("]") && trimmed.length() >= 2) {
            trimmed = trimmed.substring(1, trimmed.length() - 1).trim();
        }
        if (trimmed.isEmpty()) {
            return null;
        }
        String[] parts = trimmed.split("\\.", -1);
        if (parts.length != 4) {
            return null;
        }
        byte[] octets = new byte[4];
        for (int i = 0; i < 4; i++) {
            String part = parts[i];
            if (part.isEmpty() || part.length() > 3) {
                return null;
            }
            for (int j = 0; j < part.length(); j++) {
                char c = part.charAt(j);
                if (c < '0' || c > '9') {
                    return null;
                }
            }
            int value = Integer.parseInt(part);
            if (value < 0 || value > 255) {
                return null;
            }
            octets[i] = (byte) value;
        }
        return octets;
    }

    /**
     * Returns {@code true} only for RFC1918 private LAN ranges and IPv4 link-local addresses.
     * Deliberately excludes loopback ({@code 127.0.0.0/8}), CGNAT/Tailscale ({@code 100.64.0.0/10}),
     * public IPs, and hostnames so ADB reverse and overlay VPNs keep their normal routes.
     */
    static boolean isPrivateLanIpv4(String host) {
        byte[] ip = parseIpv4Literal(host);
        if (ip == null) {
            return false;
        }
        int b0 = ip[0] & 0xFF;
        int b1 = ip[1] & 0xFF;
        if (b0 == 10) {
            return true;
        }
        if (b0 == 172 && b1 >= 16 && b1 <= 31) {
            return true;
        }
        if (b0 == 192 && b1 == 168) {
            return true;
        }
        return b0 == 169 && b1 == 254;
    }

    /**
     * Checks whether two 4-byte IPv4 addresses share the same leading {@code prefixLength} bits.
     */
    static boolean isInSubnet(byte[] targetIp, byte[] ifaceIp, int prefixLength) {
        if (targetIp == null || ifaceIp == null || targetIp.length != 4 || ifaceIp.length != 4) {
            return false;
        }
        if (prefixLength < 1 || prefixLength > 32) {
            return false;
        }
        int mask = prefixLength == 32 ? 0xFFFFFFFF : (0xFFFFFFFF << (32 - prefixLength));
        int t = toIpv4Int(targetIp);
        int i = toIpv4Int(ifaceIp);
        return (t & mask) == (i & mask);
    }

    private static int toIpv4Int(byte[] ip) {
        return ((ip[0] & 0xFF) << 24)
                | ((ip[1] & 0xFF) << 16)
                | ((ip[2] & 0xFF) << 8)
                | (ip[3] & 0xFF);
    }

    private static final long NETWORK_CACHE_TTL_MS = 3000L;

    private static final class CachedNetwork {
        final Network network;
        final long expiresAtMs;

        CachedNetwork(Network network, long expiresAtMs) {
            this.network = network;
            this.expiresAtMs = expiresAtMs;
        }
    }

    private static final ConcurrentHashMap<String, CachedNetwork> PREFERRED_NETWORK_CACHE =
            new ConcurrentHashMap<>();

    static void clearNetworkCache() {
        PREFERRED_NETWORK_CACHE.clear();
    }

    /**
     * Finds the best local {@link Network} for reaching a private LAN IPv4 host.
     * Prioritizes an exact Wi-Fi/Ethernet IPv4 subnet match; otherwise falls back to
     * an active IPv4 Wi-Fi/Ethernet network when no VPN is active.
     */
    static Network resolvePreferredNetwork(Context context, String host) {
        if (context == null || !isPrivateLanIpv4(host)) {
            return null;
        }
        String cacheKey = host.trim();
        long nowMs = System.currentTimeMillis();
        CachedNetwork cached = PREFERRED_NETWORK_CACHE.get(cacheKey);
        if (cached != null && nowMs < cached.expiresAtMs) {
            return cached.network;
        }
        byte[] targetIp = parseIpv4Literal(host);
        if (targetIp == null) {
            return null;
        }
        try {
            ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) {
                return null;
            }
            Network[] networks = cm.getAllNetworks();
            if (networks == null) {
                return null;
            }

            boolean hasActiveVpn = false;
            Network fallbackWifiNetwork = null;

            for (Network network : networks) {
                if (network == null) {
                    continue;
                }
                NetworkCapabilities caps = cm.getNetworkCapabilities(network);
                if (caps == null) {
                    continue;
                }
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
                    hasActiveVpn = true;
                }
                boolean isLanTransport = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                        || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET);
                if (!isLanTransport) {
                    continue;
                }
                LinkProperties lp = cm.getLinkProperties(network);
                if (lp == null) {
                    continue;
                }
                List<LinkAddress> addresses = lp.getLinkAddresses();
                if (addresses == null) {
                    continue;
                }
                for (LinkAddress linkAddr : addresses) {
                    if (linkAddr == null) {
                        continue;
                    }
                    InetAddress addr = linkAddr.getAddress();
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress()) {
                        continue;
                    }
                    if (fallbackWifiNetwork == null) {
                        fallbackWifiNetwork = network;
                    }
                    if (isInSubnet(targetIp, addr.getAddress(), linkAddr.getPrefixLength())) {
                        PREFERRED_NETWORK_CACHE.put(
                                cacheKey, new CachedNetwork(network, System.currentTimeMillis() + NETWORK_CACHE_TTL_MS));
                        return network;
                    }
                }
            }

            Network resolved = hasActiveVpn ? null : fallbackWifiNetwork;
            if (resolved != null) {
                PREFERRED_NETWORK_CACHE.put(
                        cacheKey, new CachedNetwork(resolved, System.currentTimeMillis() + NETWORK_CACHE_TTL_MS));
            }
            return resolved;
        } catch (Throwable ignored) {
            return null;
        }
    }

    /**
     * Wraps an {@link SSLSocketFactory} so newly created sockets are bound to {@code network}.
     */
    static SSLSocketFactory bindToNetwork(SSLSocketFactory delegate, Network network) {
        if (network == null || delegate == null) {
            return delegate;
        }
        return new NetworkBoundSSLSocketFactory(delegate, network);
    }

    private static final class NetworkBoundSSLSocketFactory extends SSLSocketFactory {
        private final SSLSocketFactory delegate;
        private final Network network;

        NetworkBoundSSLSocketFactory(SSLSocketFactory delegate, Network network) {
            this.delegate = delegate;
            this.network = network;
        }

        @Override
        public String[] getDefaultCipherSuites() {
            return delegate.getDefaultCipherSuites();
        }

        @Override
        public String[] getSupportedCipherSuites() {
            return delegate.getSupportedCipherSuites();
        }

        @Override
        public Socket createSocket(Socket s, String host, int port, boolean autoClose) throws IOException {
            if (s != null && !s.isConnected()) {
                network.bindSocket(s);
            }
            return delegate.createSocket(s, host, port, autoClose);
        }

        @Override
        public Socket createSocket() throws IOException {
            Socket s = delegate.createSocket();
            network.bindSocket(s);
            return s;
        }

        @Override
        public Socket createSocket(String host, int port) throws IOException {
            Socket raw = network.getSocketFactory().createSocket(host, port);
            return wrapRawSocket(raw, host, port);
        }

        @Override
        public Socket createSocket(String host, int port, InetAddress localHost, int localPort) throws IOException {
            Socket raw = network.getSocketFactory().createSocket(host, port, localHost, localPort);
            return wrapRawSocket(raw, host, port);
        }

        @Override
        public Socket createSocket(InetAddress host, int port) throws IOException {
            Socket raw = network.getSocketFactory().createSocket(host, port);
            return wrapRawSocket(raw, host.getHostAddress(), port);
        }

        @Override
        public Socket createSocket(InetAddress address, int port, InetAddress localAddress, int localPort)
                throws IOException {
            Socket raw = network.getSocketFactory().createSocket(address, port, localAddress, localPort);
            return wrapRawSocket(raw, address.getHostAddress(), port);
        }

        private Socket wrapRawSocket(Socket raw, String hostName, int port) throws IOException {
            try {
                return delegate.createSocket(raw, hostName, port, true);
            } catch (IOException | RuntimeException e) {
                try {
                    raw.close();
                } catch (IOException ignored) {
                }
                throw e;
            }
        }

        @Override
        public boolean equals(Object obj) {
            if (this == obj) {
                return true;
            }
            if (!(obj instanceof NetworkBoundSSLSocketFactory)) {
                return false;
            }
            NetworkBoundSSLSocketFactory other = (NetworkBoundSSLSocketFactory) obj;
            return Objects.equals(delegate, other.delegate) && Objects.equals(network, other.network);
        }

        @Override
        public int hashCode() {
            return Objects.hash(delegate, network);
        }
    }
}
