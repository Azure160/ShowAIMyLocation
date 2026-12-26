package app.showaimylocation.client;

import android.app.Application;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** State changes and UI notifications run on the main thread. Network I/O never does. */
public final class MobileApp extends Application {
    final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newFixedThreadPool(2);
    // Serialize reads, writes and deletes. A delayed save must never resurrect a cleared device.
    private final ExecutorService storage = Executors.newSingleThreadExecutor();
    private Vault vault;
    boolean loading = true;
    Session session;
    Runnable observer;
    boolean pairing, checking, stopping, running, once, fast;
    String message = "正在检查本机连接状态…";
    String grants = "正在获取授权列表…";
    String connection = "";
    long lastSample;
    volatile long generation;

    @Override
    public void onCreate() {
        super.onCreate();
        storage.execute(
                () -> {
                    vault = new Vault(this);
                    try {
                        Session saved = vault.load();
                        main.post(
                                () -> {
                                    loading = false;
                                    session = saved;
                                    if (saved == null) {
                                        update("请从自己的共享网页发起配对。");
                                    } else if (!expireIfNeeded()) {
                                        update(saved.ending ? "本机已停止，服务器尚未确认撤销。" : "未启动定位");
                                        if (observer != null) refresh();
                                    }
                                });
                    } catch (Exception e) {
                        vault.clear();
                        main.post(
                                () -> {
                                    loading = false;
                                    update("无法恢复设备凭证，请在网页移除旧设备并重新配对。");
                                });
                    }
                });
    }

    private void persist(Session active) {
        storage.execute(
                () -> {
                    try {
                        vault.save(active);
                    } catch (Exception e) {
                        vault.clear();
                        main.post(
                                () -> {
                                    if (session != active) return;
                                    connection =
                                            active.ending
                                                    ? "请保持页面打开，若退出请改用网页确认撤销。"
                                                    : "凭证无法保存，请在退出前结束共享。";
                                    update(message);
                                });
                    }
                });
    }

    void update(String status) {
        message = status;
        if (observer != null) observer.run();
    }

    private static int code(Exception error) {
        return error instanceof MobileApi.Failure ? ((MobileApi.Failure) error).status : 0;
    }

    void claim(PairLink pair) {
        if (loading || session != null || pairing) return;
        pairing = true;
        update("正在配对…");
        network.execute(
                () -> {
                    try {
                        JSONObject result = MobileApi.claim(pair);
                        Session linked = new Session(pair.origin, result);
                        main.post(
                                () -> {
                                    pairing = false;
                                    session = linked;
                                    persist(linked);
                                    try {
                                        applyStatus(result);
                                        update("已配对，尚未启动定位");
                                    } catch (Exception e) {
                                        update("已配对，尚未启动定位。授权信息暂时不可用。");
                                    }
                                });
                    } catch (Exception e) {
                        main.post(
                                () -> {
                                    pairing = false;
                                    update(code(e) == 401 ? "配对码失效，请重新生成。" : "配对失败，请检查网络及服务地址。");
                                });
                    }
                });
    }

    private void applyStatus(JSONObject status) throws Exception {
        JSONArray list = status.getJSONArray("grants");
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < Math.min(16, list.length()); i++) {
            JSONObject grant = list.getJSONObject(i);
            if (i > 0) text.append("\n");
            text.append(grant.getString("name"))
                    .append("  ·  ")
                    .append("recent".equals(grant.getString("scope")) ? "最近 5 条" : "仅最新位置");
        }
        grants = text.length() > 0 ? text.toString() : "暂无授权，请在创建共享的网页添加。";
        connection = "";
        if (!status.isNull("lastSampledAt")) {
            lastSample =
                    Math.max(
                            lastSample,
                            Instant.parse(status.getString("lastSampledAt")).toEpochMilli());
        }
    }

    void refresh() {
        Session s = session;
        if (s == null || expireIfNeeded()) return;
        if (s.ending) {
            end();
            return;
        }
        if (checking) return;
        checking = true;
        network.execute(
                () -> {
                    try {
                        JSONObject result = MobileApi.status(s);
                        main.post(
                                () -> {
                                    if (session != s || s.ending) return;
                                    checking = false;
                                    try {
                                        applyStatus(result);
                                    } catch (Exception e) {
                                        connection = "服务返回异常，授权信息未更新。";
                                    }
                                    update(message);
                                });
                    } catch (Exception e) {
                        main.post(
                                () -> {
                                    if (session != s || s.ending) return;
                                    checking = false;
                                    if (code(e) == 401) clear("共享已结束或本机已被移除。");
                                    else {
                                        connection = "无法确认服务器状态，授权列表可能已过时。";
                                        update(message);
                                    }
                                });
                    }
                });
    }

    void send(double lat, double lon, float accuracy, long timestamp, boolean single) {
        Session s = session;
        long attempt = generation;
        if (s == null || s.ending || expireIfNeeded()) return;
        network.execute(
                () -> {
                    if (generation != attempt || System.currentTimeMillis() >= s.expires) return;
                    int status = 204;
                    try {
                        MobileApi.send(s, lat, lon, accuracy, timestamp);
                    } catch (Exception e) {
                        status = code(e);
                    }
                    int result = status;
                    main.post(
                            () -> {
                                if (generation != attempt || s != session || s.ending) return;
                                if (result == 401) {
                                    clear("上传凭证已失效，本机已停止。");
                                    return;
                                }
                                String note;
                                if (result == 204) {
                                    lastSample = Math.max(lastSample, timestamp);
                                    note = "已上报 · 本机精度 ±" + (int) Math.ceil(accuracy) + " 米";
                                } else if (result == 409) {
                                    note = "已有更新位置，本次采样已忽略。";
                                } else if (result == 422) {
                                    note = "采样时间异常，请检查系统时间。";
                                } else {
                                    note = "上报失败，请检查网络。未缓存位置。";
                                }
                                if (single) pause(note);
                                else update(note);
                            });
                });
    }

    void pause(String reason) {
        generation++;
        running = false;
        once = false;
        stopService(new Intent(this, TrackingService.class));
        update(reason);
    }

    boolean expireIfNeeded() {
        if (session != null && System.currentTimeMillis() >= session.expires) {
            clear("已到设定的结束时间，本机采集已停止。");
            return true;
        }
        return false;
    }

    void end() {
        Session s = session;
        if (s == null || stopping) return;
        stopping = true;
        if (!s.ending) {
            s.ending = true;
            pause("本机已停止，正在请求服务器撤销…");
            persist(s);
        }
        network.execute(
                () -> {
                    try {
                        MobileApi.end(s);
                        main.post(
                                () -> {
                                    if (session == s) clear("服务器已确认结束，位置和授权已清除。");
                                });
                    } catch (Exception e) {
                        main.post(
                                () -> {
                                    if (session != s) return;
                                    stopping = false;
                                    if (code(e) == 401) {
                                        clear("本机凭证已失效，无法确认整次共享是否已结束。请在管理端核实。");
                                    } else {
                                        update("本机已停止，服务器尚未确认撤销。AI 仍可能读到上次位置，保持本页打开会自动重试。");
                                    }
                                });
                    }
                });
    }

    private void clear(String reason) {
        session = null;
        checking = stopping = false;
        grants = "正在获取授权列表…";
        lastSample = 0;
        connection = "";
        storage.execute(() -> vault.clear());
        pause(reason);
    }
}
