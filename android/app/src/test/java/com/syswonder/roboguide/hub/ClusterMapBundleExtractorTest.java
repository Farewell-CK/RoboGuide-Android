package com.syswonder.roboguide.hub;

import org.junit.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPOutputStream;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

public class ClusterMapBundleExtractorTest {

    private static void writeTarEntry(ByteArrayOutputStream tarOut, String name, byte[] content) throws Exception {
        byte[] hdr = new byte[512];
        byte[] nameBytes = name.getBytes(StandardCharsets.UTF_8);
        System.arraycopy(nameBytes, 0, hdr, 0, Math.min(nameBytes.length, 100));
        System.arraycopy("0000644\0".getBytes(StandardCharsets.US_ASCII), 0, hdr, 100, 8);
        System.arraycopy("0000000\0".getBytes(StandardCharsets.US_ASCII), 0, hdr, 108, 8);
        System.arraycopy("0000000\0".getBytes(StandardCharsets.US_ASCII), 0, hdr, 116, 8);
        String sizeOct = String.format("%011o\0", content.length);
        System.arraycopy(sizeOct.getBytes(StandardCharsets.US_ASCII), 0, hdr, 124, 12);
        System.arraycopy("00000000000\0".getBytes(StandardCharsets.US_ASCII), 0, hdr, 136, 12);
        hdr[156] = '0';
        System.arraycopy("ustar\0".getBytes(StandardCharsets.US_ASCII), 0, hdr, 257, 6);
        System.arraycopy("00".getBytes(StandardCharsets.US_ASCII), 0, hdr, 263, 2);
        for (int i = 148; i < 156; i++) hdr[i] = ' ';
        int sum = 0;
        for (byte b : hdr) sum += (b & 0xFF);
        String cksum = String.format("%06o\0 ", sum);
        System.arraycopy(cksum.getBytes(StandardCharsets.US_ASCII), 0, hdr, 148, 8);
        tarOut.write(hdr);
        tarOut.write(content);
        int rem = content.length % 512;
        if (rem != 0) {
            tarOut.write(new byte[512 - rem]);
        }
    }

    @Test
    public void extractsOccupancyMetadataAndPngAndStopsBeforeLargeDb() throws Exception {
        ByteArrayOutputStream tar = new ByteArrayOutputStream();
        String meta = "map_id: explore-1116-0939\nresolution: 0.05\norigin: [-16.6, -22.2, 0.0]\n";
        byte[] fakePgm = "P5\n2 2\n255\n\u0000\u00cd\u00fe\u00fe".getBytes(StandardCharsets.ISO_8859_1);
        byte[] fakePng = new byte[] { (byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n', 1, 2, 3 };
        String occYaml = "image: occupancy.pgm\nresolution: 0.05\norigin: [-16.6139, -22.1862, 0.0]\nnegate: 0\n";
        byte[] hugeDb = new byte[512 * 1024];
        new java.util.Random(42).nextBytes(hugeDb);

        writeTarEntry(tar, "meta.yaml", meta.getBytes(StandardCharsets.UTF_8));
        writeTarEntry(tar, "./occupancy.pgm", fakePgm);
        writeTarEntry(tar, "nested/occupancy.png", fakePng);
        writeTarEntry(tar, "occupancy.yaml", occYaml.getBytes(StandardCharsets.UTF_8));
        writeTarEntry(tar, "rtabmap.db", hugeDb);
        tar.write(new byte[1024]);

        ByteArrayOutputStream gz = new ByteArrayOutputStream();
        try (GZIPOutputStream gzos = new GZIPOutputStream(gz)) {
            gzos.write(tar.toByteArray());
        }
        byte[] archiveBytes = gz.toByteArray();

        ClusterMapBundleExtractor.ExtractedMapBundle res = ClusterMapBundleExtractor.extract(
                new ByteArrayInputStream(archiveBytes),
                "application/gzip");

        assertEquals("tar_bundle", res.kind);
        assertEquals(meta, res.metaYaml);
        assertEquals(occYaml, res.occupancyYaml);
        assertArrayEquals(fakePng, res.pngBytes);
        assertNull("PGM backup should be omitted when crisp PNG is present", res.pgmBytes);
        assertTrue(res.hasOccupancyRaster());
        assertTrue(
                "Should stop early before reading 512KB random rtabmap.db entry (read="
                        + res.compressedBytesRead + ", total=" + archiveBytes.length + ")",
                res.compressedBytesRead < archiveBytes.length / 4);
    }

    @Test
    public void fallsBackToPgmWhenPngMissingInTarBundle() throws Exception {
        ByteArrayOutputStream tar = new ByteArrayOutputStream();
        String occYaml = "resolution: 0.05\norigin: [-5.0, -5.0, 0.0]\n";
        byte[] fakePgm = new byte[] { 'P', '5', '\n', '2', ' ', '2', '\n', '2', '5', '5', '\n', 0, (byte) 205, (byte) 254, 0 };
        writeTarEntry(tar, "occupancy.yaml", occYaml.getBytes(StandardCharsets.UTF_8));
        writeTarEntry(tar, "occupancy.pgm", fakePgm);
        writeTarEntry(tar, "rtabmap.db", new byte[4096]);
        tar.write(new byte[1024]);

        ByteArrayOutputStream gz = new ByteArrayOutputStream();
        try (GZIPOutputStream gzos = new GZIPOutputStream(gz)) {
            gzos.write(tar.toByteArray());
        }

        ClusterMapBundleExtractor.ExtractedMapBundle res = ClusterMapBundleExtractor.extract(
                new ByteArrayInputStream(gz.toByteArray()),
                "application/gzip");

        assertEquals(occYaml, res.occupancyYaml);
        assertNull(res.pngBytes);
        assertArrayEquals(fakePgm, res.pgmBytes);
        assertTrue(res.hasOccupancyRaster());
    }

    @Test
    public void handlesDirectPngAndDirectJsonStreams() throws Exception {
        byte[] rawPng = new byte[] { (byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n', 9, 8 };
        ClusterMapBundleExtractor.ExtractedMapBundle pngRes = ClusterMapBundleExtractor.extract(
                new ByteArrayInputStream(rawPng),
                "image/png");
        assertEquals("png", pngRes.kind);
        assertArrayEquals(rawPng, pngRes.pngBytes);

        String gridJson = "{\"schema_version\":\"roboguide.occupancy-grid/v0.1\",\"width\":2,\"height\":2,\"resolution\":0.05,\"origin\":[0,0,0],\"cells\":[0,0,100,-1]}";
        ClusterMapBundleExtractor.ExtractedMapBundle jsonRes = ClusterMapBundleExtractor.extract(
                new ByteArrayInputStream(gridJson.getBytes(StandardCharsets.UTF_8)),
                "application/json");
        assertEquals("json", jsonRes.kind);
        assertEquals(gridJson, jsonRes.jsonText);
        assertNotNull(jsonRes.jsonText);
    }
}
