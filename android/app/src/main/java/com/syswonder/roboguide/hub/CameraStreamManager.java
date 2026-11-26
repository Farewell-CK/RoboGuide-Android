package com.syswonder.roboguide.hub;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.ImageFormat;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.TotalCaptureResult;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Log;
import androidx.annotation.NonNull;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * High-performance, low-latency Camera2 manager for RoboGuide Android Phone Node.
 * Provides:
 * 1. 3A convergence (Auto-Exposure, Auto-Focus, Auto-White-Balance) to eliminate dark/blurry frames.
 * 2. Real-time FPV live MJPEG streaming on 127.0.0.1:8093 with sub-50ms latency.
 * 3. Instantaneous (<10ms) still artifact capture from the converged frame pool.
 */
public class CameraStreamManager {
    private static final String TAG = "CameraStreamManager";
    public static final int MJPEG_PORT = 8093;

    private static volatile CameraStreamManager instance;

    public static CameraStreamManager getInstance() {
        if (instance == null) {
            synchronized (CameraStreamManager.class) {
                if (instance == null) {
                    instance = new CameraStreamManager();
                }
            }
        }
        return instance;
    }

    private final Object cameraLock = new Object();
    private boolean isStreaming = false;

    private HandlerThread cameraThread;
    private Handler cameraHandler;

    private CameraDevice cameraDevice;
    private CameraCaptureSession captureSession;
    private ImageReader streamImageReader;

    private final AtomicReference<byte[]> latestFrame = new AtomicReference<>(null);
    private final AtomicReference<String> latestDigest = new AtomicReference<>("");
    private long latestFrameTimestamp = 0;

    private MjpegServer mjpegServer;

    private CameraStreamManager() {}

    public boolean isStreaming() {
        synchronized (cameraLock) {
            return isStreaming;
        }
    }

    public String getStreamUrl() {
        return "http://127.0.0.1:" + MJPEG_PORT + "/live.mjpg";
    }

    public byte[] getLatestFrameBytes() {
        return latestFrame.get();
    }

    public String getLatestDigest() {
        return latestDigest.get();
    }

    /**
     * Starts continuous Camera2 preview stream with 3A convergence and local MJPEG server.
     */
    @SuppressLint("MissingPermission")
    public boolean startStream(Context context) {
        synchronized (cameraLock) {
            if (isStreaming) {
                return true;
            }

            CameraManager manager = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
            if (manager == null) return false;

            try {
                String targetId = selectBackCameraId(manager);
                if (targetId == null) return false;

                CameraCharacteristics characteristics = manager.getCameraCharacteristics(targetId);
                Integer sensorOrientation = characteristics.get(CameraCharacteristics.SENSOR_ORIENTATION);
                final int jpegOrientation = sensorOrientation != null ? sensorOrientation : 90;

                cameraThread = new HandlerThread("CameraStreamThread");
                cameraThread.start();
                cameraHandler = new Handler(cameraThread.getLooper());

                // 1280x720 JPEG stream for high clarity and low latency
                streamImageReader = ImageReader.newInstance(1280, 720, ImageFormat.JPEG, 3);
                streamImageReader.setOnImageAvailableListener(reader -> {
                    Image image = null;
                    try {
                        image = reader.acquireLatestImage();
                        if (image != null) {
                            ByteBuffer buffer = image.getPlanes()[0].getBuffer();
                            byte[] bytes = new byte[buffer.remaining()];
                            buffer.get(bytes);
                            latestFrame.set(bytes);
                            latestFrameTimestamp = System.currentTimeMillis();
                            if (mjpegServer != null) {
                                mjpegServer.broadcastFrame(bytes);
                            }
                        }
                    } catch (Throwable t) {
                        Log.w(TAG, "Error acquiring stream image", t);
                    } finally {
                        if (image != null) {
                            try { image.close(); } catch (Exception ignored) {}
                        }
                    }
                }, cameraHandler);

                final CountDownLatch openLatch = new CountDownLatch(1);
                final AtomicBoolean opened = new AtomicBoolean(false);

                manager.openCamera(targetId, new CameraDevice.StateCallback() {
                    @Override
                    public void onOpened(@NonNull CameraDevice camera) {
                        cameraDevice = camera;
                        try {
                            camera.createCaptureSession(
                                    Collections.singletonList(streamImageReader.getSurface()),
                                    new CameraCaptureSession.StateCallback() {
                                        @Override
                                        public void onConfigured(@NonNull CameraCaptureSession session) {
                                            captureSession = session;
                                            try {
                                                CaptureRequest.Builder builder = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                                                builder.addTarget(streamImageReader.getSurface());
                                                // Enable full 3A (Auto Exposure, Auto Focus, Auto White Balance)
                                                builder.set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO);
                                                builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
                                                builder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON);
                                                builder.set(CaptureRequest.CONTROL_AWB_MODE, CaptureRequest.CONTROL_AWB_MODE_AUTO);
                                                builder.set(CaptureRequest.JPEG_ORIENTATION, jpegOrientation);

                                                session.setRepeatingRequest(builder.build(), null, cameraHandler);
                                                opened.set(true);
                                            } catch (CameraAccessException e) {
                                                Log.e(TAG, "Failed to start repeating preview request", e);
                                            } finally {
                                                openLatch.countDown();
                                            }
                                        }

                                        @Override
                                        public void onConfigureFailed(@NonNull CameraCaptureSession session) {
                                            openLatch.countDown();
                                        }
                                    },
                                    cameraHandler
                            );
                        } catch (CameraAccessException e) {
                            Log.e(TAG, "Failed to create capture session", e);
                            openLatch.countDown();
                        }
                    }

                    @Override
                    public void onDisconnected(@NonNull CameraDevice camera) {
                        try { camera.close(); } catch (Exception ignored) {}
                        cameraDevice = null;
                        openLatch.countDown();
                    }

                    @Override
                    public void onError(@NonNull CameraDevice camera, int error) {
                        try { camera.close(); } catch (Exception ignored) {}
                        cameraDevice = null;
                        openLatch.countDown();
                    }
                }, cameraHandler);

                if (!openLatch.await(3000, TimeUnit.MILLISECONDS) || !opened.get()) {
                    Log.w(TAG, "Camera open/configure timed out");
                    stopStream();
                    return false;
                }

                // Start local MJPEG HTTP server
                mjpegServer = new MjpegServer(MJPEG_PORT);
                mjpegServer.start();

                isStreaming = true;
                Log.i(TAG, "Camera stream successfully started on " + getStreamUrl());
                return true;

            } catch (Throwable t) {
                Log.e(TAG, "Exception while starting camera stream", t);
                stopStream();
                return false;
            }
        }
    }

    /**
     * Stops continuous stream and releases hardware camera and MJPEG server.
     */
    public void stopStream() {
        synchronized (cameraLock) {
            isStreaming = false;

            if (mjpegServer != null) {
                mjpegServer.stop();
                mjpegServer = null;
            }

            if (captureSession != null) {
                try { captureSession.stopRepeating(); captureSession.close(); } catch (Exception ignored) {}
                captureSession = null;
            }

            if (cameraDevice != null) {
                try { cameraDevice.close(); } catch (Exception ignored) {}
                cameraDevice = null;
            }

            if (streamImageReader != null) {
                try { streamImageReader.close(); } catch (Exception ignored) {}
                streamImageReader = null;
            }

            if (cameraThread != null) {
                cameraThread.quitSafely();
                try { cameraThread.join(500); } catch (InterruptedException ignored) {}
                cameraThread = null;
                cameraHandler = null;
            }

            Log.i(TAG, "Camera stream stopped");
        }
    }

    /**
     * Captures a still observation artifact:
     * - If stream is live, grabs the latest 3A-converged frame in < 10ms.
     * - If stream is cold, opens camera with 3A warmup (12 frames) to ensure crisp focus and metering.
     */
    public CameraCaptureHelper.CaptureResult captureArtifact(Context context, String executionId, String condition) {
        CameraCaptureHelper.CaptureResult result = new CameraCaptureHelper.CaptureResult();
        result.timestampMs = System.currentTimeMillis();
        result.mimeType = "image/jpeg";

        byte[] photoBytes = null;

        synchronized (cameraLock) {
            if (isStreaming && latestFrame.get() != null) {
                // Instantaneous capture from live converged session
                photoBytes = latestFrame.get();
                Log.i(TAG, "Captured instant artifact from live stream: " + photoBytes.length + " bytes");
            }
        }

        if (photoBytes == null) {
            // Cold capture: run 3A warmup sequence
            photoBytes = performWarmupStillCapture(context);
        }

        if (photoBytes == null || photoBytes.length == 0) {
            result.success = false;
            result.errorMessage = "E_CAPTURE_FAILED: Camera hardware failed to produce valid JPEG frame";
            return result;
        }

        try {
            File artifactDir = new File(context.getFilesDir(), "artifacts");
            if (!artifactDir.exists()) artifactDir.mkdirs();

            String fileName = "obs_" + executionId + "_" + result.timestampMs + ".jpg";
            File outputFile = new File(artifactDir, fileName);

            try (FileOutputStream fos = new FileOutputStream(outputFile)) {
                fos.write(photoBytes);
                fos.flush();
            }

            // Compute SHA-256
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(photoBytes);
            StringBuilder sb = new StringBuilder();
            for (byte b : hash) {
                sb.append(String.format("%02x", b));
            }

            result.success = true;
            result.filePath = outputFile.getAbsolutePath();
            result.sizeBytes = outputFile.length();
            result.sha256Digest = "sha256:" + sb.toString();
            latestDigest.set(result.sha256Digest);
            return result;

        } catch (Exception e) {
            result.success = false;
            result.errorMessage = "E_CAPTURE_FAILED: " + e.getMessage();
            return result;
        }
    }

    @SuppressLint("MissingPermission")
    private byte[] performWarmupStillCapture(Context context) {
        CameraManager manager = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
        if (manager == null) return null;

        HandlerThread bgThread = new HandlerThread("CameraWarmup");
        bgThread.start();
        Handler bgHandler = new Handler(bgThread.getLooper());

        CameraDevice[] devHolder = new CameraDevice[1];
        CameraCaptureSession[] sessHolder = new CameraCaptureSession[1];
        ImageReader[] readerHolder = new ImageReader[1];

        final AtomicReference<byte[]> capturedBytes = new AtomicReference<>(null);
        final CountDownLatch latch = new CountDownLatch(1);

        try {
            String targetId = selectBackCameraId(manager);
            if (targetId == null) return null;

            CameraCharacteristics characteristics = manager.getCameraCharacteristics(targetId);
            Integer sensorOrientation = characteristics.get(CameraCharacteristics.SENSOR_ORIENTATION);
            final int jpegOrientation = sensorOrientation != null ? sensorOrientation : 90;

            final ImageReader reader = ImageReader.newInstance(1920, 1080, ImageFormat.JPEG, 2);
            readerHolder[0] = reader;

            reader.setOnImageAvailableListener(r -> {
                Image img = null;
                try {
                    img = r.acquireLatestImage();
                    if (img != null) {
                        ByteBuffer buf = img.getPlanes()[0].getBuffer();
                        byte[] b = new byte[buf.remaining()];
                        buf.get(b);
                        capturedBytes.set(b);
                    }
                } catch (Exception e) {
                    Log.w(TAG, "Warmup acquire error", e);
                } finally {
                    if (img != null) try { img.close(); } catch (Exception ignored) {}
                    latch.countDown();
                }
            }, bgHandler);

            final CountDownLatch sessionLatch = new CountDownLatch(1);

            manager.openCamera(targetId, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(@NonNull CameraDevice camera) {
                    devHolder[0] = camera;
                    try {
                        camera.createCaptureSession(
                                Collections.singletonList(reader.getSurface()),
                                new CameraCaptureSession.StateCallback() {
                                    @Override
                                    public void onConfigured(@NonNull CameraCaptureSession session) {
                                        sessHolder[0] = session;
                                        sessionLatch.countDown();
                                    }

                                    @Override
                                    public void onConfigureFailed(@NonNull CameraCaptureSession session) {
                                        sessionLatch.countDown();
                                    }
                                },
                                bgHandler
                        );
                    } catch (CameraAccessException e) {
                        sessionLatch.countDown();
                    }
                }

                @Override
                public void onDisconnected(@NonNull CameraDevice camera) {
                    sessionLatch.countDown();
                }

                @Override
                public void onError(@NonNull CameraDevice camera, int error) {
                    sessionLatch.countDown();
                }
            }, bgHandler);

            if (!sessionLatch.await(3000, TimeUnit.MILLISECONDS) || sessHolder[0] == null) {
                return null;
            }

            CameraCaptureSession session = sessHolder[0];
            CameraDevice camera = devHolder[0];

            // Run 3A warmup: repeating preview request for 12 frames to let AE/AF converge
            CaptureRequest.Builder previewBuilder = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            previewBuilder.addTarget(reader.getSurface());
            previewBuilder.set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO);
            previewBuilder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
            previewBuilder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON);
            previewBuilder.set(CaptureRequest.CONTROL_AWB_MODE, CaptureRequest.CONTROL_AWB_MODE_AUTO);
            previewBuilder.set(CaptureRequest.JPEG_ORIENTATION, jpegOrientation);

            final CountDownLatch warmupLatch = new CountDownLatch(1);
            final int[] frameCount = {0};

            session.setRepeatingRequest(previewBuilder.build(), new CameraCaptureSession.CaptureCallback() {
                @Override
                public void onCaptureCompleted(@NonNull CameraCaptureSession session, @NonNull CaptureRequest request, @NonNull TotalCaptureResult result) {
                    frameCount[0]++;
                    Integer aeState = result.get(CaptureResult.CONTROL_AE_STATE);
                    // If AE converged or we reached 12 frames (~400ms)
                    if ((aeState != null && (aeState == CaptureResult.CONTROL_AE_STATE_CONVERGED || aeState == CaptureResult.CONTROL_AE_STATE_LOCKED))
                            || frameCount[0] >= 12) {
                        warmupLatch.countDown();
                    }
                }
            }, bgHandler);

            warmupLatch.await(800, TimeUnit.MILLISECONDS);
            session.stopRepeating();

            // Trigger Still Capture on converged 3A state
            CaptureRequest.Builder stillBuilder = camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
            stillBuilder.addTarget(reader.getSurface());
            stillBuilder.set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO);
            stillBuilder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
            stillBuilder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON);
            stillBuilder.set(CaptureRequest.CONTROL_AWB_MODE, CaptureRequest.CONTROL_AWB_MODE_AUTO);
            stillBuilder.set(CaptureRequest.JPEG_ORIENTATION, jpegOrientation);

            session.capture(stillBuilder.build(), null, bgHandler);

            latch.await(3000, TimeUnit.MILLISECONDS);
            return capturedBytes.get();

        } catch (Throwable t) {
            Log.e(TAG, "performWarmupStillCapture error", t);
            return null;
        } finally {
            if (sessHolder[0] != null) try { sessHolder[0].close(); } catch (Exception ignored) {}
            if (devHolder[0] != null) try { devHolder[0].close(); } catch (Exception ignored) {}
            if (readerHolder[0] != null) try { readerHolder[0].close(); } catch (Exception ignored) {}
            bgThread.quitSafely();
            try { bgThread.join(500); } catch (Exception ignored) {}
        }
    }

    private static String selectBackCameraId(CameraManager manager) throws CameraAccessException {
        String[] ids = manager.getCameraIdList();
        if (ids.length == 0) return null;
        for (String id : ids) {
            CameraCharacteristics c = manager.getCameraCharacteristics(id);
            Integer facing = c.get(CameraCharacteristics.LENS_FACING);
            if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                return id;
            }
        }
        return ids[0];
    }

    /**
     * Embedded HTTP server streaming multipart/x-mixed-replace MJPEG on loopback 127.0.0.1.
     */
    private static class MjpegServer {
        private final int port;
        private ServerSocket serverSocket;
        private Thread serverThread;
        private volatile boolean running = false;
        private final Object clientLock = new Object();
        private OutputStream activeClientOut;

        public MjpegServer(int port) {
            this.port = port;
        }

        public void start() {
            running = true;
            serverThread = new Thread(() -> {
                try {
                    serverSocket = new ServerSocket(port, 2, InetAddress.getByName("127.0.0.1"));
                    serverSocket.setReuseAddress(true);
                    while (running) {
                        Socket socket = serverSocket.accept();
                        handleClient(socket);
                    }
                } catch (IOException e) {
                    if (running) Log.w(TAG, "MjpegServer accept error", e);
                }
            }, "MjpegServerThread");
            serverThread.start();
        }

        private void handleClient(Socket socket) {
            new Thread(() -> {
                try {
                    socket.setTcpNoDelay(true);
                    InputStream in = socket.getInputStream();
                    byte[] req = new byte[1024];
                    int r = in.read(req);
                    if (r <= 0) {
                        socket.close();
                        return;
                    }

                    OutputStream out = new BufferedOutputStream(socket.getOutputStream());
                    String header = "HTTP/1.0 200 OK\r\n" +
                            "Server: RoboGuideMjpeg/1.0\r\n" +
                            "Connection: close\r\n" +
                            "Cache-Control: no-cache, no-store, must-revalidate\r\n" +
                            "Pragma: no-cache\r\n" +
                            "Access-Control-Allow-Origin: *\r\n" +
                            "Content-Type: multipart/x-mixed-replace; boundary=--frame\r\n\r\n";
                    out.write(header.getBytes());
                    out.flush();

                    synchronized (clientLock) {
                        if (activeClientOut != null) {
                            try { activeClientOut.close(); } catch (Exception ignored) {}
                        }
                        activeClientOut = out;
                    }
                } catch (Exception e) {
                    try { socket.close(); } catch (Exception ignored) {}
                }
            }, "MjpegClientThread").start();
        }

        public void broadcastFrame(byte[] jpegBytes) {
            if (jpegBytes == null) return;
            synchronized (clientLock) {
                if (activeClientOut == null) return;
                try {
                    String partHeader = "--frame\r\nContent-Type: image/jpeg\r\nContent-Length: " + jpegBytes.length + "\r\n\r\n";
                    activeClientOut.write(partHeader.getBytes());
                    activeClientOut.write(jpegBytes);
                    activeClientOut.write("\r\n".getBytes());
                    activeClientOut.flush();
                } catch (IOException e) {
                    activeClientOut = null;
                }
            }
        }

        public void stop() {
            running = false;
            synchronized (clientLock) {
                if (activeClientOut != null) {
                    try { activeClientOut.close(); } catch (Exception ignored) {}
                    activeClientOut = null;
                }
            }
            if (serverSocket != null) {
                try { serverSocket.close(); } catch (Exception ignored) {}
                serverSocket = null;
            }
            if (serverThread != null) {
                serverThread.interrupt();
                serverThread = null;
            }
        }
    }
}
