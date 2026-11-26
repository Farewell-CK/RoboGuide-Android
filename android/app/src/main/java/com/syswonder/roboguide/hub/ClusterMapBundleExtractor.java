package com.syswonder.roboguide.hub;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.PushbackInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;
import java.util.zip.GZIPInputStream;

/**
 * Streaming extractor for RoboGuide cluster map artifacts served by `/v1/artifacts/<digest>`.
 *
 * <p>RoboGuide `rtabmap-db-occupancy-bundle` archives place tiny metadata (`meta.yaml`,
 * `occupancy.yaml`, `occupancy.png`, `occupancy.pgm`) before the multi-gigabyte `rtabmap.db`.
 * This extractor reads sequentially until the lightweight occupancy assets are collected, then
 * stops immediately so mobile clients only transfer tens of kilobytes instead of gigabytes.
 */
public final class ClusterMapBundleExtractor {
    private static final int MAX_YAML_BYTES = 256 * 1024;
    private static final int MAX_RASTER_BYTES = 8 * 1024 * 1024;
    private static final int MAX_JSON_BYTES = 4 * 1024 * 1024;
    private static final long DEFAULT_MAX_COMPRESSED_BYTES = 24L * 1024 * 1024;

    private ClusterMapBundleExtractor() {}

    public static final class ExtractedMapBundle {
        public final String kind; // "tar_bundle" | "png" | "json" | "unknown"
        public final String metaYaml;
        public final String occupancyYaml;
        public final byte[] pngBytes;
        public final byte[] pgmBytes;
        public final String jsonText;
        public final long compressedBytesRead;

        ExtractedMapBundle(
                String kind,
                String metaYaml,
                String occupancyYaml,
                byte[] pngBytes,
                byte[] pgmBytes,
                String jsonText,
                long compressedBytesRead) {
            this.kind = kind;
            this.metaYaml = metaYaml;
            this.occupancyYaml = occupancyYaml;
            this.pngBytes = pngBytes;
            this.pgmBytes = pgmBytes;
            this.jsonText = jsonText;
            this.compressedBytesRead = compressedBytesRead;
        }

        public boolean hasOccupancyRaster() {
            return (pngBytes != null && pngBytes.length > 0)
                    || (pgmBytes != null && pgmBytes.length > 0)
                    || (jsonText != null && !jsonText.isEmpty());
        }
    }

    private static final class BoundedCountingInputStream extends FilterInputStream {
        private final long maxBytes;
        private long bytesRead;

        BoundedCountingInputStream(InputStream in, long maxBytes) {
            super(in);
            this.maxBytes = maxBytes;
        }

        @Override
        public int read() throws IOException {
            if (bytesRead >= maxBytes) {
                throw new IOException("Cluster map stream exceeded safety cap of " + maxBytes + " bytes");
            }
            int b = super.read();
            if (b >= 0) bytesRead++;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (len <= 0) return 0;
            long remaining = maxBytes - bytesRead;
            if (remaining <= 0) {
                throw new IOException("Cluster map stream exceeded safety cap of " + maxBytes + " bytes");
            }
            int allowed = (int) Math.min(len, remaining);
            int n = super.read(b, off, allowed);
            if (n > 0) bytesRead += n;
            return n;
        }

        long getBytesRead() {
            return bytesRead;
        }
    }

    public static ExtractedMapBundle extract(InputStream rawStream, String contentTypeHint) throws IOException {
        return extract(rawStream, contentTypeHint, DEFAULT_MAX_COMPRESSED_BYTES);
    }

    static ExtractedMapBundle extract(
            InputStream rawStream,
            String contentTypeHint,
            long maxCompressedBytes) throws IOException {
        BoundedCountingInputStream counted = new BoundedCountingInputStream(rawStream, maxCompressedBytes);
        PushbackInputStream pb = new PushbackInputStream(counted, 16);
        byte[] probe = new byte[8];
        int probeLen = readUpTo(pb, probe, 0, probe.length);
        if (probeLen <= 0) {
            return new ExtractedMapBundle("unknown", null, null, null, null, null, 0L);
        }
        pb.unread(probe, 0, probeLen);

        // 1. Direct PNG stream
        if (probeLen >= 4
                && (probe[0] & 0xFF) == 0x89
                && probe[1] == 'P'
                && probe[2] == 'N'
                && probe[3] == 'G') {
            byte[] png = readExactBounded(pb, MAX_RASTER_BYTES);
            return new ExtractedMapBundle("png", null, null, png, null, null, counted.getBytesRead());
        }

        // 2. Direct JSON occupancy grid stream
        int firstNonWs = firstNonWhitespace(probe, probeLen);
        if (firstNonWs == '{' || firstNonWs == '[') {
            byte[] jsonBytes = readExactBounded(pb, MAX_JSON_BYTES);
            return new ExtractedMapBundle(
                    "json",
                    null,
                    null,
                    null,
                    null,
                    new String(jsonBytes, StandardCharsets.UTF_8),
                    counted.getBytesRead());
        }

        // 3. GZIP (.tar.gz bundle) or uncompressed TAR stream
        boolean isGzip = probeLen >= 2 && (probe[0] & 0xFF) == 0x1F && (probe[1] & 0xFF) == 0x8B;
        InputStream tarStream = isGzip ? new GZIPInputStream(pb, 8192) : pb;
        return parseTarStream(tarStream, counted);
    }

    private static ExtractedMapBundle parseTarStream(InputStream tarStream, BoundedCountingInputStream counted)
            throws IOException {
        byte[] header = new byte[512];
        String metaYaml = null;
        String occupancyYaml = null;
        byte[] pngBytes = null;
        byte[] pgmBytes = null;
        String pendingLongName = null;

        while (true) {
            int hdrRead = readUpTo(tarStream, header, 0, 512);
            if (hdrRead <= 0) {
                break;
            }
            if (hdrRead < 512 || isAllZero(header)) {
                break;
            }

            char typeFlag = (char) (header[156] & 0xFF);
            if (typeFlag == 0) typeFlag = '0';

            long entrySize = parseTarSize(header, 124, 12);
            String entryName = pendingLongName != null ? pendingLongName : parseTarPath(header);
            pendingLongName = null;

            if (typeFlag == 'L' && entrySize > 0 && entrySize <= 16384) {
                byte[] nameBytes = readExact(tarStream, (int) entrySize);
                skipPadding(tarStream, entrySize);
                pendingLongName = new String(nameBytes, StandardCharsets.UTF_8).replace("\0", "").trim();
                continue;
            }

            if (typeFlag == 'x' || typeFlag == 'g') {
                skipTarEntry(tarStream, entrySize);
                continue;
            }

            String baseName = normalizeBaseName(entryName);
            boolean hasMetadata = metaYaml != null || occupancyYaml != null;
            // rtabmap.db is >1GB and sits after occupancy files; once we already have a raster, stop immediately.
            if (baseName.endsWith(".db") && hasMetadata && (pngBytes != null || pgmBytes != null)) {
                break;
            }

            if (typeFlag == '0' && entrySize >= 0) {
                if ("meta.yaml".equals(baseName) && entrySize <= MAX_YAML_BYTES) {
                    metaYaml = new String(readExact(tarStream, (int) entrySize), StandardCharsets.UTF_8);
                    skipPadding(tarStream, entrySize);
                } else if ("occupancy.yaml".equals(baseName) && entrySize <= MAX_YAML_BYTES) {
                    occupancyYaml = new String(readExact(tarStream, (int) entrySize), StandardCharsets.UTF_8);
                    skipPadding(tarStream, entrySize);
                } else if ("occupancy.png".equals(baseName) && entrySize <= MAX_RASTER_BYTES) {
                    pngBytes = readExact(tarStream, (int) entrySize);
                    skipPadding(tarStream, entrySize);
                } else if ("occupancy.pgm".equals(baseName) && pngBytes == null && entrySize <= MAX_RASTER_BYTES) {
                    pgmBytes = readExact(tarStream, (int) entrySize);
                    skipPadding(tarStream, entrySize);
                } else {
                    if (entrySize > MAX_RASTER_BYTES && (pngBytes != null || pgmBytes != null) && hasMetadata) {
                        break;
                    }
                    skipTarEntry(tarStream, entrySize);
                }
            } else {
                skipTarEntry(tarStream, entrySize);
            }

            // Early exit as soon as we have occupancy PNG + coordinate YAML (no need to pull multi-GB DB!)
            if (pngBytes != null && occupancyYaml != null && metaYaml != null) {
                break;
            }
            if (pngBytes != null && occupancyYaml != null) {
                // Keep reading only if meta.yaml wasn't seen yet; if both YAML or meta+occupancy already collected, break
                // Note: if meta.yaml comes before occupancy.png, we already entered the branch above.
            }
        }

        // Discard pgm bytes if crisp PNG was also present in the bundle
        if (pngBytes != null) {
            pgmBytes = null;
        }
        return new ExtractedMapBundle(
                "tar_bundle",
                metaYaml,
                occupancyYaml,
                pngBytes,
                pgmBytes,
                null,
                counted.getBytesRead());
    }

    private static int firstNonWhitespace(byte[] buf, int len) {
        for (int i = 0; i < len; i++) {
            int c = buf[i] & 0xFF;
            if (c != ' ' && c != '\t' && c != '\r' && c != '\n') {
                return c;
            }
        }
        return -1;
    }

    private static String normalizeBaseName(String rawPath) {
        if (rawPath == null) return "";
        String cleaned = rawPath.replace('\\', '/').trim();
        int slash = cleaned.lastIndexOf('/');
        String base = slash >= 0 ? cleaned.substring(slash + 1) : cleaned;
        return base.toLowerCase(Locale.ROOT);
    }

    private static String parseTarPath(byte[] header) {
        String name = readNullTerminatedAscii(header, 0, 100);
        boolean isUstar = header[257] == 'u' && header[258] == 's' && header[259] == 't'
                && header[260] == 'a' && header[261] == 'r';
        if (isUstar) {
            String prefix = readNullTerminatedAscii(header, 345, 155);
            if (!prefix.isEmpty()) {
                return prefix + "/" + name;
            }
        }
        return name;
    }

    private static String readNullTerminatedAscii(byte[] buf, int off, int maxLen) {
        int end = off;
        int limit = Math.min(buf.length, off + maxLen);
        while (end < limit && buf[end] != 0) {
            end++;
        }
        return new String(buf, off, end - off, StandardCharsets.UTF_8).trim();
    }

    private static long parseTarSize(byte[] buf, int off, int len) {
        // GNU base-256 extension
        if ((buf[off] & 0x80) != 0) {
            long val = 0;
            for (int i = 1; i < len; i++) {
                val = (val << 8) | (buf[off + i] & 0xFFL);
            }
            return val;
        }
        String raw = readNullTerminatedAscii(buf, off, len).trim();
        if (raw.isEmpty()) return 0L;
        return Long.parseLong(raw, 8);
    }

    private static boolean isAllZero(byte[] buf) {
        for (byte b : buf) {
            if (b != 0) return false;
        }
        return true;
    }

    private static void skipTarEntry(InputStream in, long size) throws IOException {
        if (size <= 0) return;
        skipFully(in, size);
        skipPadding(in, size);
    }

    private static void skipPadding(InputStream in, long size) throws IOException {
        long mod = size % 512L;
        if (mod != 0) {
            skipFully(in, 512L - mod);
        }
    }

    private static void skipFully(InputStream in, long count) throws IOException {
        byte[] scratch = new byte[4096];
        long left = count;
        while (left > 0) {
            int n = in.read(scratch, 0, (int) Math.min(scratch.length, left));
            if (n < 0) break;
            left -= n;
        }
    }

    private static byte[] readExact(InputStream in, int length) throws IOException {
        byte[] out = new byte[length];
        int off = 0;
        while (off < length) {
            int n = in.read(out, off, length - off);
            if (n < 0) {
                return Arrays.copyOf(out, off);
            }
            off += n;
        }
        return out;
    }

    private static byte[] readExactBounded(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while ((n = in.read(buf)) != -1) {
            total += n;
            if (total > maxBytes) {
                throw new IOException("Map artifact exceeded max inline size " + maxBytes);
            }
            baos.write(buf, 0, n);
        }
        return baos.toByteArray();
    }

    private static int readUpTo(InputStream in, byte[] dst, int off, int len) throws IOException {
        int total = 0;
        while (total < len) {
            int n = in.read(dst, off + total, len - total);
            if (n < 0) break;
            total += n;
        }
        return total;
    }
}
