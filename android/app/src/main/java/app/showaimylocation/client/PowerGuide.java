package app.showaimylocation.client;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.widget.Toast;

import java.util.Locale;

final class PowerGuide {
    static String steps(String vendor) {
        String id = vendor.toLowerCase(Locale.ROOT);
        if (id.contains("xiaomi") || id.contains("redmi") || id.contains("poco")) {
            return "小米 / Redmi：应用管理 → 本应用 → 省电策略，选择「无限制」。若有后台自启动选项，可按需允许，并在最近任务中锁定应用。";
        }
        if (id.contains("honor") || id.contains("huawei")) {
            return "华为 / 荣耀：设置 → 应用启动管理，找到本应用，按需改为手动管理，允许后台活动。检查电池优化是否限制本应用。";
        }
        if (id.contains("oppo") || id.contains("oneplus") || id.contains("realme")) {
            return "OPPO / 一加 / realme：应用信息 → 耗电管理，允许后台运行。若有「优化电池使用」选项，为本应用选择不优化。";
        }
        if (id.contains("vivo") || id.contains("iqoo")) {
            return "vivo / iQOO：设置 → 电池 → 后台耗电管理，为本应用允许后台高耗电。若仍会中断，可在最近任务中锁定。";
        }
        if (id.contains("samsung")) {
            return "三星：应用信息 → 电池 → 不受限制。在设备维护 → 电池 → 后台使用限制中，检查本应用没有被列入休眠应用。";
        }
        if (id.contains("meizu")) {
            return "魅族：手机管家 → 权限管理 → 后台管理，按需允许本应用后台运行。";
        }
        return "设置 → 应用 → ShowAIMyLocation → 电池，允许后台使用，必要时选择「不受限制」或「不优化」。";
    }

    static void open(Activity activity) {
        PowerManager power = activity.getSystemService(PowerManager.class);
        boolean unrestricted = power.isIgnoringBatteryOptimizations(activity.getPackageName());
        String text =
                (unrestricted ? "系统电池优化已豁免。" : "系统电池优化可能影响锁屏上报。")
                        + "\n\n"
                        + steps(Build.MANUFACTURER + " " + Build.BRAND)
                        + "\n\n菜单随系统版本变化。请打开定位和通知，避免强制停止、清理后台或开启超级省电。"
                        + "仅按需调整本应用，可能增加耗电，无法保证系统始终保活。结束旅程后可恢复原设置。";
        new AlertDialog.Builder(activity)
                .setTitle("锁屏上报设置")
                .setMessage(text)
                .setPositiveButton(
                        "应用信息",
                        (d, w) ->
                                launch(
                                        activity,
                                        new Intent(
                                                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                                Uri.parse("package:" + activity.getPackageName()))))
                .setNeutralButton(
                        "电池优化",
                        (d, w) ->
                                launch(
                                        activity,
                                        new Intent(
                                                Settings
                                                        .ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)))
                .setNegativeButton("知道了", null)
                .show();
    }

    private static void launch(Activity activity, Intent intent) {
        try {
            activity.startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException e) {
            Toast.makeText(activity, "请手动打开系统设置 → 应用 → ShowAIMyLocation", Toast.LENGTH_LONG).show();
        }
    }
}
