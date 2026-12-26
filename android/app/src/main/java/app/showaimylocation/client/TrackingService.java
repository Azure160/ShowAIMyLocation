package app.showaimylocation.client;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;

public final class TrackingService extends Service implements LocationListener {
    static final String REFRESH = "refresh";
    static final String START = "start";
    private static final String PAUSE = "pause";
    static final String CHANNEL = "visible-sharing";
    private static final int NOTIFICATION = 10;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private MobileApp app;
    private LocationManager manager;
    private long lastElapsed;
    private long epoch;
    private long interval;
    private boolean waiting;

    private final Runnable timeout =
            () -> {
                if (!waiting || app.generation != epoch) return;
                if (app.once) app.pause("定位超时，请确认系统定位已开启。");
                else app.update("暂未获取新位置。请检查系统定位与后台限制。");
            };

    @Override
    public void onCreate() {
        super.onCreate();
        app = (MobileApp) getApplication();
        manager = getSystemService(LocationManager.class);
        getSystemService(NotificationManager.class)
                .createNotificationChannel(
                        new NotificationChannel(
                                CHANNEL, "锁屏定位", NotificationManager.IMPORTANCE_LOW));
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (PAUSE.equals(action)) {
            app.pause("已暂停本机采集，助手仍可读取之前的位置。");
            return START_NOT_STICKY;
        }
        Session session = app.session;
        if (session == null
                || session.ending
                || app.expireIfNeeded()
                || !(START.equals(action) || REFRESH.equals(action))) {
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            app.once = REFRESH.equals(action) && !app.running;
            if (START.equals(action)) app.fast = intent.getBooleanExtra("fast", false);
            Notification notification = notification(session.expires);
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(
                        NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION, notification);
            }
            epoch = ++app.generation;
            app.running = !app.once;
            interval = app.fast ? 10_000 : 120_000;
            lastElapsed = 0;
            waiting = true;
            handler.removeCallbacksAndMessages(null);
            handler.postDelayed(
                    () -> app.expireIfNeeded(),
                    Math.max(0, session.expires - System.currentTimeMillis()));
            subscribe();
            handler.postDelayed(timeout, 45_000);
        } catch (SecurityException | IllegalStateException | IllegalArgumentException e) {
            app.pause("无法启动前台定位，请检查定位权限、系统定位服务和通知设置。");
        }
        return START_NOT_STICKY;
    }

    private Notification notification(long expires) {
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open =
                PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), flags);
        PendingIntent pause =
                PendingIntent.getService(
                        this, 1, new Intent(this, TrackingService.class).setAction(PAUSE), flags);
        String title = app.once ? "正在刷新位置" : "正在共享位置 · " + (app.fast ? "高频" : "省电");
        return new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.mark)
                .setContentTitle(title)
                .setContentText("点按查看授权或结束共享")
                .setOngoing(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(open)
                .setOnlyAlertOnce(true)
                .setWhen(expires)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .addAction(new Notification.Action.Builder(null, "暂停上报", pause).build())
                .build();
    }

    @SuppressLint("MissingPermission")
    private void subscribe() {
        manager.removeUpdates(this);
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
            throw new SecurityException();
        }
        boolean precise =
                checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
        boolean gps = manager.isProviderEnabled(LocationManager.GPS_PROVIDER);
        boolean net = manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        if (!gps && !net) {
            app.pause("请开启系统定位服务后重试。");
            return;
        }
        // Let Android schedule and batch the low-frequency updates. No wake lock.
        if (net)
            manager.requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER, interval, 0f, this, Looper.getMainLooper());
        if (gps && (!net || (precise && (app.fast || app.once)))) {
            manager.requestLocationUpdates(
                    LocationManager.GPS_PROVIDER, interval, 0f, this, Looper.getMainLooper());
        }
        app.update("正在等待新的定位…");
    }

    @Override
    public void onLocationChanged(Location location) {
        if (app.generation != epoch || app.expireIfNeeded() || !location.hasAccuracy()) return;
        if (app.once && !waiting) return;
        long elapsed = SystemClock.elapsedRealtime();
        long age = elapsed - location.getElapsedRealtimeNanos() / 1_000_000;
        if (age > 30_000 || (lastElapsed != 0 && elapsed - lastElapsed < interval * 9 / 10)) return;
        lastElapsed = elapsed;
        waiting = false;
        handler.removeCallbacks(timeout);
        if (app.once) manager.removeUpdates(this);
        app.send(
                location.getLatitude(),
                location.getLongitude(),
                location.getAccuracy(),
                location.getTime(),
                app.once);
    }

    @Override
    public void onProviderDisabled(String provider) {
        if (epoch == app.generation) app.pause("定位来源已关闭，请检查系统定位设置后重新开启。");
    }

    @Override
    public void onProviderEnabled(String provider) {}

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {}

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        manager.removeUpdates(this);
        if (app.generation == epoch && (app.running || app.once)) {
            app.generation++;
            app.once = app.running = false;
            app.update("定位服务已停止，需手动重新开启。");
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
