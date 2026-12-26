# Android 安装与锁屏上报

Android 8.0（API 26）及以上。原生 Java 客户端，无运行时地图或分析 SDK。需要可用的系统定位服务、通知和网络。

## 安装与配对

1. 在[发布页](https://github.com/Azure160/ShowAIMyLocation/releases/latest)下载对应版本的 APK 和 `SHA256SUMS`。在电脑上执行下列校验，或用可信工具在手机核对文件摘要。只安装可信来源的文件。
2. Android 提示时仅为当前文件管理器或浏览器临时允许「安装未知应用」，安装后可以关闭该权限。若签名不同，先结束旧共享并在网页移除旧设备，再卸载旧应用并重新安装。
3. 在电脑或手机的 HTTPS 网页创建共享，点「手机扫码 / 切换到 Android」。手机用系统相机扫码，在确认页选择「使用 Android 应用配对」。同一台手机也可直接点「打开 Android 应用」。
4. 若浏览器拦截跳转，展开「手动配对」，复制完整一次性链接，打开应用粘贴后点「检查配对链接」。核对服务器域名和端口，仅确认自己生成的链接。使用后清理剪贴板。
5. 确认配对后仍需手动启动上报。先检查终止时间、服务器和已授权的 AI，再点「立即刷新位置」或「开启锁屏上报」。配对成功后凭证由 Android Keystore 保护，不保存位置历史。
6. 允许使用应用时访问位置，并允许通知。需要更精确定位时在系统权限页选择「精确位置」。首次启动请在应用可见时操作，看到常驻通知后再锁屏。

```sh
grep -F '  ShowAIMyLocation-1.0.0.apk' SHA256SUMS | sha256sum --check -
# 已安装 Android SDK 时还可核对 APK 签名及证书
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --verbose --print-certs ShowAIMyLocation-1.0.0.apk
```

二维码和链接最长有效 120 秒，过期请重新生成。网页管理端可保留管理权。从已配对的手机网页切到应用时，旧手机网页的设备和上传凭证会失效，AI 无需重新连接。应用没有管理密钥，不能新增助手或开通历史权限。

## 模式和停止方式

| 操作         | 行为                                                                                   |
| ------------ | -------------------------------------------------------------------------------------- |
| 立即刷新位置 | 未持续上报时只请求一次新定位，完成或超时后停止。上报中点击会重新请求定位并保留当前模式 |
| 省电         | 目标间隔 120 秒，优先网络定位，系统没有可用网络定位源时尝试 GPS                        |
| 高频         | 目标间隔 10 秒，精确定位获准时可同时使用 GPS，通常更耗电                               |
| 暂停         | 从通知栏或应用停止本机定位。既有数据和 AI 读取授权仍有效                               |
| 结束共享     | 本机先停采，再请求服务器撤销整次共享。确认后清除设备凭证和服务器上的共享               |
| 结束时断网   | 不再采集，显示服务器未确认。在应用前台约每 15 秒重试，也可手动重试或到原管理网页核实   |

切换模式先暂停，再调整「高频模式」并重新开启。请勿把定位间隔视为固定承诺。手机没有新定位、处于省电限制或网络中断时，助手只能读到之前的样本。应用不将失败的采样写入磁盘补传。系统强行终止应用或手机重启后，不会自动恢复定位。

## 锁屏与省电设置

打开应用下方「锁屏与省电设置指南」。应用按厂商显示建议，并可打开本应用详情和系统电池优化列表。先保持默认策略锁屏试用，发现上报中断时再逐项调整。菜单名称和可用选项随地区、系统和厂商版本变化。

| 设备               | 可以检查的入口                                                              |
| ------------------ | --------------------------------------------------------------------------- |
| 小米、Redmi、POCO  | 应用管理 → 本应用 → 省电策略 → 无限制。按需允许后台自启动，在最近任务中锁定 |
| 华为、荣耀         | 应用启动管理 → 手动管理 → 允许后台活动。检查电池优化                        |
| OPPO、一加、realme | 应用信息 → 耗电管理 → 允许后台运行，按需关闭应用电池优化                    |
| vivo、iQOO         | 电池 → 后台耗电管理 → 允许后台高耗电。必要时锁定最近任务                    |
| 三星               | 应用信息 → 电池 → 不受限制。检查后台使用限制和休眠应用列表                  |
| 魅族               | 手机管家 → 权限管理 → 后台管理，允许后台运行                                |
| Pixel 及其他       | 设置 → 应用 → ShowAIMyLocation → 电池 → 允许后台使用，按需选择不受限制      |

只调整本应用，结束旅程后可恢复默认策略。禁用全局省电或强制保持屏幕常亮都没有必要。应用不请求「始终允许」后台定位、直接豁免系统电池优化、开机自启或常驻唤醒锁。Android 会限制前台服务和后台进程，设置后仍可能中断。另见 [Android 位置前台服务](https://developer.android.com/develop/background-work/services/fgs/service-types#location) 和 [Doze 说明](https://developer.android.com/training/monitoring-device-state/doze-standby)。

## 自行编译

准备 JDK 21、Android SDK 命令行工具和 Platform Tools。通过 SDK Manager 阅读并接受适用的 Google SDK 条款。项目自带可校验的 Gradle Wrapper，版本号从仓库根目录 `package.json` 读取。以下命令适用于已设置 `ANDROID_HOME` 和 `JAVA_HOME` 的 Linux 或 macOS。

```sh
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" \
  "platforms;android-36" "build-tools;35.0.0" "platform-tools"
cd android
./gradlew --no-daemon testDebugUnitTest lintDebug lintRelease assembleDebug assembleRelease
cd ..
```

| 文件                                                             | 用途                                                     |
| ---------------------------------------------------------------- | -------------------------------------------------------- |
| `android/app/build/outputs/apk/debug/app-debug.apk`              | 本地测试，包名带 `.debug`，允许本机回环 HTTP             |
| `android/app/build/outputs/apk/release/app-release-unsigned.apk` | 开启 R8 和资源裁剪的未签名包，仅允许 HTTPS，安装前需签名 |

### 调试本机服务器

开启自己的测试手机 USB 调试，确认连接电脑，在仓库根目录运行 `npm run dev`。另开终端执行以下命令。

```sh
"$ANDROID_HOME/platform-tools/adb" install -r android/app/build/outputs/apk/debug/app-debug.apk
"$ANDROID_HOME/platform-tools/adb" reverse tcp:3000 tcp:3000
```

在电脑浏览器通过 `http://127.0.0.1:3000/` 创建共享，在设备上打开生成的配对链接。调试结束后执行 `adb reverse --remove tcp:3000` 并关闭不再需要的 USB 调试。正式版不会接受 HTTP 链接。

### 签名和更新

推荐为自己的发布渠道长期保管一把独立签名密钥，放在仓库外并安全备份。以下命令在仓库根目录的 Bash 中执行。需要 JDK 自带的 keytool 和 SDK Build Tools 35.0.0。

```bash
mkdir -p "$HOME/.config/showaimylocation"
export ANDROID_KEYSTORE_PATH="$HOME/.config/showaimylocation/release.p12"
export ANDROID_KEY_ALIAS=release
# 仅首次生成。按提示设置密码，不要覆盖已有密钥
keytool -genkeypair -keystore "$ANDROID_KEYSTORE_PATH" -storetype PKCS12 \
  -alias "$ANDROID_KEY_ALIAS" -keyalg RSA -keysize 3072 -validity 10000 \
  -dname 'CN=ShowAIMyLocation'
read -rsp 'Keystore password ' ANDROID_KEYSTORE_PASSWORD
export ANDROID_KEYSTORE_PASSWORD
scripts/sign-apk.sh android/app/build/outputs/apk/release/app-release-unsigned.apk \
  dist/ShowAIMyLocation-1.0.0.apk
unset ANDROID_KEYSTORE_PASSWORD
```

签名脚本拒绝覆盖已有输出。密钥密码与密钥库密码不同时用 `ANDROID_KEY_PASSWORD` 单独提供。GitHub Actions 可使用仓库 Secrets 配置 `ANDROID_KEYSTORE_BASE64`（密钥库的 Base64 内容）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS` 和可选的 `ANDROID_KEY_PASSWORD`。不要将其写进提交、日志或聊天。

未配置发布密钥时，发布流程显式允许使用一次性签名并在 Release 中标注。可安装此 APK，但后续用不同密钥构建的 APK 无法直接覆盖安装。卸载会删除本机凭证，操作前请先结束或移除设备。模拟器验证记录和真机复测方法见[验证指南](testing.md)。
