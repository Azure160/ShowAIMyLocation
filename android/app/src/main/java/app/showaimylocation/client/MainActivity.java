package app.showaimylocation.client;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

import java.text.DateFormat;
import java.util.Date;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final int BLUE = 0xff285bee, INK = 0xff142449, MUTED = 0xff526682;
    private static final int WHITE = Color.WHITE, SOFT = 0xffedf3ff, RED = 0xffb82941;
    private static final int REQUEST = 47;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private MobileApp app;
    private LinearLayout root;
    private TextView status, countdown, grants, lastFix, guide;
    private Button toggle, refresh, end, claim;
    private Switch fast;
    private EditText link;
    private String pending, incoming;
    private boolean confirmedPermission;
    private Session displayed;
    private boolean active;

    private final Runnable clock =
            new Runnable() {
                @Override
                public void run() {
                    if (!app.expireIfNeeded() && displayed != null) renderCountdown();
                    handler.postDelayed(this, 1000);
                }
            };

    private final Runnable check =
            new Runnable() {
                @Override
                public void run() {
                    app.refresh();
                    handler.postDelayed(this, 15000);
                }
            };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        app = (MobileApp) getApplication();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        root = column(0);
        root.setPadding(dp(20), dp(24), dp(20), dp(32));
        scroll.addView(root);
        if (Build.VERSION.SDK_INT >= 35) {
            scroll.setOnApplyWindowInsetsListener(
                    (v, insets) -> {
                        android.graphics.Insets bars =
                                insets.getInsets(
                                        android.view.WindowInsets.Type.systemBars()
                                                | android.view.WindowInsets.Type.displayCutout());
                        v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                        return insets;
                    });
        }
        setContentView(scroll);
        screen();
        inspect(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        inspect(intent);
    }

    private void inspect(Intent intent) {
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) return;
        incoming = intent.getDataString();
        intent.setData(null);
        inspectWhenReady();
    }

    private void inspectWhenReady() {
        if (incoming == null || !active || app.loading) return;
        String input = incoming;
        incoming = null;
        if (app.session == null) confirmLink(input);
        else
            new AlertDialog.Builder(this)
                    .setMessage("本机已有共享，请先结束后再配对。")
                    .setPositiveButton("知道了", null)
                    .show();
    }

    private void confirmLink(String input) {
        if (app.session != null || app.pairing) return;
        try {
            PairLink pair = PairLink.parse(input, BuildConfig.DEBUG);
            new AlertDialog.Builder(this)
                    .setTitle("确认连接此服务器？")
                    .setMessage(
                            pair.origin + "\n\n请只确认自己生成的链接。开启定位后，本机位置会发送到该服务器及共享已授权的助手。配对不会自动开始定位。")
                    .setPositiveButton(
                            "确认配对",
                            (d, w) -> {
                                link.setText("");
                                app.claim(pair);
                            })
                    .setNegativeButton("取消", null)
                    .show();
        } catch (IllegalArgumentException e) {
            app.update("无效的配对链接。请从 HTTPS 共享页复制完整的一次性配对链接。");
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        app.observer = this::render;
        render();
        clock.run();
        check.run();
    }

    @Override
    protected void onResume() {
        super.onResume();
        active = true;
        inspectWhenReady();
        if (confirmedPermission) launch();
    }

    @Override
    protected void onPause() {
        active = false;
        super.onPause();
    }

    @Override
    protected void onStop() {
        app.observer = null;
        handler.removeCallbacksAndMessages(null);
        super.onStop();
    }

    private void screen() {
        root.removeAllViews();
        displayed = app.session;
        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.mark);
        bar.addView(icon, dp(30), dp(32));
        text(bar, "  ShowAIMyLocation", 20, INK, true);
        root.addView(bar);
        if (displayed == null) {
            LinearLayout card = card(WHITE);
            text(card, "连接临时共享", 23, INK, true);
            text(card, "在共享网页选择「手机扫码 / 切换到 Android」，用手机扫码后打开应用。也可在下方粘贴手动配对链接。", 15, MUTED, false);
            link = new EditText(this);
            link.setSaveEnabled(false);
            link.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            link.setHint("一次性配对链接");
            link.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            link.setSingleLine();
            card.addView(link);
            claim =
                    button(
                            card,
                            "检查配对链接",
                            BLUE,
                            WHITE,
                            v -> confirmLink(link.getText().toString()));
            status = text(card, app.message, 14, MUTED, false);
            text(root, "配对码最多有效 2 分钟，使用后即失效。请勿转发给他人。", 14, MUTED, false);
        } else {
            LinearLayout summary = card(BLUE);
            text(summary, "共享剩余时间", 14, WHITE, true);
            countdown = text(summary, "", 32, WHITE, true);
            text(summary, displayed.origin, 13, WHITE, false);
            LinearLayout card = card(WHITE);
            status = text(card, "", 16, INK, true);
            lastFix = text(card, "", 14, MUTED, false);
            fast = new Switch(this);
            fast.setText("高频模式");
            fast.setTextSize(16);
            fast.setChecked(app.fast);
            fast.setOnCheckedChangeListener((button, checked) -> render());
            fast.setPadding(0, dp(10), 0, dp(10));
            card.addView(fast);
            guide = text(card, "", 14, MUTED, false);
            toggle =
                    button(
                            card,
                            "开启锁屏上报",
                            BLUE,
                            WHITE,
                            v -> {
                                if (app.running || app.once) app.pause("已暂停本机采集，AI 仍可读取之前的位置。");
                                else request(TrackingService.START);
                            });
            refresh = button(card, "立即刷新位置", SOFT, BLUE, v -> request(TrackingService.REFRESH));
            LinearLayout list = card(WHITE);
            text(list, "已授权的 AI", 17, INK, true);
            grants = text(list, "", 15, MUTED, false);
            end =
                    button(
                            root,
                            "结束共享",
                            0xffffebef,
                            RED,
                            v -> {
                                if (app.session == null) return;
                                if (app.session.ending) app.end();
                                else
                                    new AlertDialog.Builder(this)
                                            .setTitle("结束所有设备的共享？")
                                            .setMessage("本机立即停止定位。服务器确认后清除位置，并撤销所有助手和设备的权限。")
                                            .setPositiveButton("确认结束", (d, w) -> app.end())
                                            .setNegativeButton("取消", null)
                                            .show();
                            });
        }
        button(root, "锁屏与省电设置指南", WHITE, BLUE, v -> PowerGuide.open(this));
        render();
    }

    private void renderCountdown() {
        long seconds = Math.max(0, (displayed.expires - System.currentTimeMillis() + 999) / 1000);
        countdown.setText(
                String.format(
                        Locale.ROOT,
                        "%02d:%02d:%02d",
                        seconds / 3600,
                        seconds / 60 % 60,
                        seconds % 60));
    }

    private void render() {
        inspectWhenReady();
        if (app.session != displayed) {
            screen();
            return;
        }
        status.setText(app.message);
        if (displayed == null) {
            claim.setEnabled(!app.loading && !app.pairing);
            return;
        }
        renderCountdown();
        String fix =
                app.lastSample == 0
                        ? "暂无位置"
                        : "最近采样  " + DateFormat.getTimeInstance().format(new Date(app.lastSample));
        lastFix.setText(
                app.connection.isEmpty()
                        ? fix
                        : getString(R.string.sample_status, fix, app.connection));
        grants.setText(app.grants);
        boolean collecting = app.running || app.once;
        fast.setEnabled(!collecting);
        guide.setText(
                getString(
                        R.string.mode_status,
                        fast.isChecked() ? "约每 10 秒更新，可能显著增加耗电。" : "省电模式约每 2 分钟更新。",
                        collecting ? "切换模式请先暂停。" : "首次使用请查看下方省电设置。"));
        toggle.setText(collecting ? "暂停上报" : "开启锁屏上报");
        refresh.setEnabled(!app.once);
        for (View view : new View[] {toggle, refresh, fast, guide}) {
            view.setVisibility(displayed.ending ? View.GONE : View.VISIBLE);
        }
        end.setText(displayed.ending ? "重试结束共享" : "结束共享");
        end.setEnabled(!app.stopping);
    }

    private boolean granted(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void request(String action) {
        pending = action;
        if (!granted(Manifest.permission.ACCESS_COARSE_LOCATION)
                || (Build.VERSION.SDK_INT >= 33
                        && !granted(Manifest.permission.POST_NOTIFICATIONS))) {
            String[] base = {
                Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION
            };
            if (Build.VERSION.SDK_INT >= 33) {
                requestPermissions(
                        new String[] {base[0], base[1], Manifest.permission.POST_NOTIFICATIONS},
                        REQUEST);
            } else requestPermissions(base, REQUEST);
        } else launch();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != REQUEST || pending == null) return;
        if (!granted(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            app.update("未获得定位权限。请在应用信息中允许使用期间访问位置。");
            return;
        }
        if (active) launch();
        else confirmedPermission = true;
    }

    private void launch() {
        confirmedPermission = false;
        if (app.session == null || app.session.ending || app.expireIfNeeded()) return;
        NotificationManager notifications = getSystemService(NotificationManager.class);
        android.app.NotificationChannel channel =
                notifications.getNotificationChannel(TrackingService.CHANNEL);
        if (!notifications.areNotificationsEnabled()
                || (channel != null
                        && channel.getImportance() == NotificationManager.IMPORTANCE_NONE)) {
            app.update("请先在应用信息中开启通知，以便随时查看和暂停定位。");
            return;
        }
        try {
            startForegroundService(
                    new Intent(this, TrackingService.class)
                            .setAction(pending)
                            .putExtra("fast", fast.isChecked()));
        } catch (SecurityException | IllegalStateException e) {
            app.update("系统不允许启动定位服务，请检查权限及电池设置。");
        }
        pending = null;
    }

    private int dp(int value) {
        return Math.round(getResources().getDisplayMetrics().density * value);
    }

    private GradientDrawable background(int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(radius));
        return shape;
    }

    private LinearLayout column(int padding) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(padding), dp(padding), dp(padding), dp(padding));
        return box;
    }

    private LinearLayout card(int color) {
        LinearLayout box = column(18);
        box.setBackground(background(color, 20));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(18);
        root.addView(box, params);
        return box;
    }

    private TextView text(LinearLayout parent, String label, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setText(label);
        view.setLineSpacing(dp(3), 1);
        view.setPadding(0, dp(5), 0, dp(5));
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        parent.addView(view);
        return view;
    }

    private Button button(
            LinearLayout parent, String label, int bg, int fg, View.OnClickListener listener) {
        Button view = new Button(this);
        view.setText(label);
        view.setTextColor(fg);
        view.setAllCaps(false);
        view.setTextSize(16);
        view.setBackground(background(bg, 12));
        view.setOnClickListener(listener);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, dp(50));
        params.topMargin = dp(12);
        parent.addView(view, params);
        return view;
    }
}
