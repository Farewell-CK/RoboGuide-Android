package com.syswonder.roboguide.hub;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.BatteryManager;

import org.json.JSONObject;

/**
 * Reads genuine Android device telemetry (battery, thermal, link quality).
 * Every reader returns null when the platform cannot supply a value, so callers never
 * fabricate numbers: absent data stays absent all the way to the Controller and the UI.
 */
public final class PhoneDeviceTelemetry {
    private PhoneDeviceTelemetry() {}

    /** Point-in-time battery facts from the sticky ACTION_BATTERY_CHANGED broadcast. */
    public static final class Battery {
        public final int percent;
        public final boolean charging;
        public final String plugged;
        public final double temperatureC;
        public final int voltageMv;

        Battery(int percent, boolean charging, String plugged, double temperatureC, int voltageMv) {
            this.percent = percent;
            this.charging = charging;
            this.plugged = plugged;
            this.temperatureC = temperatureC;
            this.voltageMv = voltageMv;
        }

        public JSONObject toJson() throws Exception {
            JSONObject o = new JSONObject();
            o.put("percent", percent);
            o.put("charging", charging);
            o.put("plugged", plugged);
            if (!Double.isNaN(temperatureC)) o.put("temperature_c", temperatureC);
            if (voltageMv > 0) o.put("voltage_mv", voltageMv);
            return o;
        }
    }

    public static Battery readBattery(Context context) {
        if (context == null) return null;
        try {
            Intent i = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (i == null) return null;
            int level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            if (level < 0 || scale <= 0) return null;
            int percent = Math.round(level * 100f / scale);
            int status = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            boolean charging = status == BatteryManager.BATTERY_STATUS_CHARGING
                    || status == BatteryManager.BATTERY_STATUS_FULL;
            int plug = i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
            String plugged = "none";
            if ((plug & BatteryManager.BATTERY_PLUGGED_AC) != 0) plugged = "ac";
            else if ((plug & BatteryManager.BATTERY_PLUGGED_USB) != 0) plugged = "usb";
            else if ((plug & BatteryManager.BATTERY_PLUGGED_WIRELESS) != 0) plugged = "wireless";
            int tempTenths = i.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Integer.MIN_VALUE);
            double temp = tempTenths == Integer.MIN_VALUE ? Double.NaN : tempTenths / 10.0;
            int voltage = i.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0);
            return new Battery(percent, charging, plugged, temp, voltage);
        } catch (Throwable t) {
            return null;
        }
    }

    /** Active transport plus Wi-Fi signal quality when the active link is Wi-Fi. */
    @SuppressWarnings("deprecation")
    public static JSONObject readConnectivity(Context context) {
        if (context == null) return null;
        try {
            JSONObject o = new JSONObject();
            String transport = "none";
            ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) {
                Network n = cm.getActiveNetwork();
                NetworkCapabilities caps = n != null ? cm.getNetworkCapabilities(n) : null;
                if (caps != null) {
                    if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) transport = "wifi";
                    else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) transport = "cellular";
                    else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) transport = "ethernet";
                    else transport = "other";
                }
            }
            o.put("transport", transport);
            if ("wifi".equals(transport)) {
                WifiManager wm = (WifiManager) context.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                WifiInfo info = wm != null ? wm.getConnectionInfo() : null;
                if (info != null) {
                    int rssi = info.getRssi();
                    if (rssi < 0 && rssi > -127) o.put("rssi_dbm", rssi);
                    int speed = info.getLinkSpeed();
                    if (speed > 0) o.put("link_speed_mbps", speed);
                }
            }
            return o;
        } catch (Throwable t) {
            return null;
        }
    }
}
