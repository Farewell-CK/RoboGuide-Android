package com.syswonder.roboguide.hub;

import android.media.ExifInterface;
import org.junit.Test;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.SSLSocketFactory;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

public class LanNetworkRouterTest {

    @Test
    public void parseIpv4LiteralValidatesDottedQuadOnly() {
        assertArrayEquals(
                new byte[]{(byte) 192, (byte) 168, 20, 113},
                LanNetworkRouter.parseIpv4Literal("192.168.20.113")
        );
        assertArrayEquals(
                new byte[]{10, 0, 0, 1},
                LanNetworkRouter.parseIpv4Literal(" [10.0.0.1] ")
        );

        assertNull(LanNetworkRouter.parseIpv4Literal(null));
        assertNull(LanNetworkRouter.parseIpv4Literal(""));
        assertNull(LanNetworkRouter.parseIpv4Literal("thinkpad.local"));
        assertNull(LanNetworkRouter.parseIpv4Literal("256.168.20.1"));
        assertNull(LanNetworkRouter.parseIpv4Literal("192.168.20"));
        assertNull(LanNetworkRouter.parseIpv4Literal("192.168.20.1.2"));
        assertNull(LanNetworkRouter.parseIpv4Literal("192.168.20."));
        assertNull(LanNetworkRouter.parseIpv4Literal("192.168.-1.1"));
        assertNull(LanNetworkRouter.parseIpv4Literal("::1"));
    }

    @Test
    public void isPrivateLanIpv4IncludesRfc1918AndExcludesTailscaleAndLoopback() {
        assertTrue(LanNetworkRouter.isPrivateLanIpv4("192.168.20.113"));
        assertTrue(LanNetworkRouter.isPrivateLanIpv4("192.168.0.1"));
        assertTrue(LanNetworkRouter.isPrivateLanIpv4("10.0.0.1"));
        assertTrue(LanNetworkRouter.isPrivateLanIpv4("172.16.0.1"));
        assertTrue(LanNetworkRouter.isPrivateLanIpv4("172.31.255.254"));
        assertTrue(LanNetworkRouter.isPrivateLanIpv4("169.254.12.34"));

        assertFalse(LanNetworkRouter.isPrivateLanIpv4("172.15.255.254"));
        assertFalse(LanNetworkRouter.isPrivateLanIpv4("172.32.0.1"));
        // Tailscale / CGNAT must stay on its overlay/default route
        assertFalse(LanNetworkRouter.isPrivateLanIpv4("100.100.10.20"));
        assertFalse(LanNetworkRouter.isPrivateLanIpv4("100.64.0.1"));
        // Loopback / ADB reverse must stay untouched
        assertFalse(LanNetworkRouter.isPrivateLanIpv4("127.0.0.1"));
        // Public IPs and hostnames must stay untouched
        assertFalse(LanNetworkRouter.isPrivateLanIpv4("8.8.8.8"));
        assertFalse(LanNetworkRouter.isPrivateLanIpv4("roboguide.example.com"));
        assertFalse(LanNetworkRouter.isPrivateLanIpv4(null));
    }

    @Test
    public void isInSubnetMatchesAndRejectsPrefixesCleanly() {
        byte[] targetSame24 = LanNetworkRouter.parseIpv4Literal("192.168.20.113");
        byte[] targetOther24 = LanNetworkRouter.parseIpv4Literal("192.168.21.113");
        byte[] iface = LanNetworkRouter.parseIpv4Literal("192.168.20.232");

        assertTrue(LanNetworkRouter.isInSubnet(targetSame24, iface, 24));
        assertFalse(LanNetworkRouter.isInSubnet(targetOther24, iface, 24));
        assertTrue(LanNetworkRouter.isInSubnet(targetOther24, iface, 16));

        byte[] a1 = LanNetworkRouter.parseIpv4Literal("10.1.2.3");
        byte[] a2 = LanNetworkRouter.parseIpv4Literal("10.200.9.9");
        assertTrue(LanNetworkRouter.isInSubnet(a1, a2, 8));
        assertTrue(LanNetworkRouter.isInSubnet(targetSame24, targetSame24, 32));
        assertFalse(LanNetworkRouter.isInSubnet(targetSame24, iface, 32));

        assertFalse(LanNetworkRouter.isInSubnet(targetSame24, iface, 0));
        assertFalse(LanNetworkRouter.isInSubnet(targetSame24, iface, -1));
        assertFalse(LanNetworkRouter.isInSubnet(targetSame24, iface, 33));
        assertFalse(LanNetworkRouter.isInSubnet(null, iface, 24));
        assertFalse(LanNetworkRouter.isInSubnet(targetSame24, new byte[]{1, 2, 3}, 24));
    }

    @Test
    public void strictHostnameVerifierSharesValueEqualityAndHashCode() {
        HostnameVerifier v1 = PhoneNodeSecurityHelper.createStrictHostnameVerifier("localhost");
        HostnameVerifier v2 = PhoneNodeSecurityHelper.createStrictHostnameVerifier(" localhost ");
        HostnameVerifier v3 = PhoneNodeSecurityHelper.createStrictHostnameVerifier("other");

        assertEquals(v1, v2);
        assertEquals(v1.hashCode(), v2.hashCode());
        assertNotEquals(v1, v3);
    }

    @Test
    public void bindToNetworkReturnsDelegateWhenNetworkIsNull() {
        SSLSocketFactory defaultFactory = (SSLSocketFactory) SSLSocketFactory.getDefault();
        assertSame(defaultFactory, LanNetworkRouter.bindToNetwork(defaultFactory, null));
    }

    @Test
    public void imageNormalizationHelpersComputeDownsampleAndExifRotation() {
        assertEquals(2, PhoneNodeManager.computeDownsampleFactor(4000, 3000, 1600));
        assertEquals(1, PhoneNodeManager.computeDownsampleFactor(1200, 900, 1600));
        assertEquals(4, PhoneNodeManager.computeDownsampleFactor(8000, 6000, 1600));

        assertEquals(90, PhoneNodeManager.exifOrientationToDegrees(ExifInterface.ORIENTATION_ROTATE_90));
        assertEquals(180, PhoneNodeManager.exifOrientationToDegrees(ExifInterface.ORIENTATION_ROTATE_180));
        assertEquals(270, PhoneNodeManager.exifOrientationToDegrees(ExifInterface.ORIENTATION_ROTATE_270));
        assertEquals(0, PhoneNodeManager.exifOrientationToDegrees(ExifInterface.ORIENTATION_NORMAL));

        assertEquals(0, PhoneNodeManager.exifOrientationToDegrees(ExifInterface.ORIENTATION_FLIP_HORIZONTAL));
        assertEquals(180, PhoneNodeManager.exifOrientationToDegrees(ExifInterface.ORIENTATION_FLIP_VERTICAL));
        assertEquals(90, PhoneNodeManager.exifOrientationToDegrees(ExifInterface.ORIENTATION_TRANSPOSE));
        assertEquals(270, PhoneNodeManager.exifOrientationToDegrees(ExifInterface.ORIENTATION_TRANSVERSE));

        assertTrue(PhoneNodeManager.exifOrientationNeedsHorizontalFlip(ExifInterface.ORIENTATION_FLIP_HORIZONTAL));
        assertTrue(PhoneNodeManager.exifOrientationNeedsHorizontalFlip(ExifInterface.ORIENTATION_FLIP_VERTICAL));
        assertTrue(PhoneNodeManager.exifOrientationNeedsHorizontalFlip(ExifInterface.ORIENTATION_TRANSPOSE));
        assertTrue(PhoneNodeManager.exifOrientationNeedsHorizontalFlip(ExifInterface.ORIENTATION_TRANSVERSE));
        assertFalse(PhoneNodeManager.exifOrientationNeedsHorizontalFlip(ExifInterface.ORIENTATION_ROTATE_90));
        assertFalse(PhoneNodeManager.exifOrientationNeedsHorizontalFlip(ExifInterface.ORIENTATION_NORMAL));
    }
}
