# ShowAIMyLocation

**把位置临时共享给自己的 AI 助手。** 旅行途中问「下一站怎么走」时，助手可以按需取得最近一次采样的位置、时间和精度。无需注册，也无需地图密钥。

[下载镜像与 APK](https://github.com/Azure160/ShowAIMyLocation/releases/latest) · [部署指南](docs/deployment.md) · [REST 与 MCP](docs/api.md) · [Android](docs/android.md) · [验收记录](docs/testing.md) · [更新记录](CHANGELOG.md)

![选择共享时长，按需保留最近五条位置](docs/assets/home.png)

> [!WARNING]
> 位置属于敏感信息。只共享自己的位置，只使用可信的服务器和助手。本项目未经独立安全审计，使用或部署前请自行检查代码、依赖、权限及配置，先用模拟位置试运行并自行承担风险。详见 [安全说明](SECURITY.md) 和 [MIT 许可及免责条款](LICENSE)。

## 五分钟试用

使用 1.0.0 镜像时，首页和管理面板可能显示空白。请按[更新指南](docs/deployment.md#更新回退与排查)换用 1.0.1 或更高版本。已有 Android 客户端可继续使用。

安装 Docker 后，在本机运行以下命令。镜像支持 Linux AMD64 和 ARM64。

```sh
docker run -d --name showaimylocation --restart unless-stopped \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  -p 127.0.0.1:3000:3000 ghcr.io/azure160/showaimylocation:1.0.1
curl -fsS http://127.0.0.1:3000/healthz
```

在本机浏览器访问 `http://127.0.0.1:3000/`。如果无法访问 GHCR，从 Release 下载对应平台的 `.tar.gz` 和 `SHA256SUMS`，按[离线导入步骤](docs/deployment.md#离线镜像)使用 `docker load`。也可以在仓库根目录执行 `docker compose up -d --build` 自行构建。

**手机扫码、远程 Agent 和正式部署需要可达的 HTTPS 域名。** 给容器设置 `PUBLIC_ORIGIN=https://location.example.com`，由反向代理转发到本机端口。替换为自己的域名，末尾不加斜线。参见[配置与反向代理示例](docs/deployment.md)。

## 从创建共享到助手查询

1. **创建。** 选 1 分钟至 24 小时，默认 4 小时。创建时不会申请定位。保留管理标签页，关闭网页不会撤销共享。
2. **上报。** 点「发送一次」或「持续上报」。网页可见时约每 30 秒采样一次，隐藏后暂停。电脑上可选「手机扫码 / 切换到 Android」让自己的手机接手。二维码最长有效 2 分钟，只能用一次。
3. **授权。** 给每个助手单独命名并选择范围。默认只存最新一条。只有开启「保留最近 5 条」并向该助手授予「最近 5 条」后，它才可以读取历史。关闭记录会删除多余样本并把现有授权降为仅最新，再开启也不会自动恢复历史权限。
4. **接入。** 授权成功后，网页生成完整 Prompt，自动填好当前域名、接口、权限和到期时间。建议将只读密钥保存到客户端的 `SAL_READ_TOKEN` 安全变量后复制 Prompt。可信 Agent 也可勾选「包含只读密钥」直接复制。对话记录和剪贴板可能留存密钥，请谨慎选择。
5. **结束。** 可单独撤销助手、移除设备或结束整次共享。暂停只停止本机采集，助手仍能读取已有样本。断网时先停止采集，保持页面或应用在前台，等服务器确认撤销。

助手须支持带 Bearer 认证的 HTTP 请求或 MCP Streamable HTTP。只读密钥仅在创建授权时显示，遗失后请撤销并重建。服务提供 WGS84 坐标、精度、采样时间和距今秒数。不会调用地图、解析地址、规划路线或生成公开查看链接。请让助手先检查样本是否过时，再决定是否使用另行授权的地图工具。网页版 ChatGPT 的接入条件依账号和平台政策而异。

| 用途         | 接口                                              | 凭证                   |
| ------------ | ------------------------------------------------- | ---------------------- |
| 创建限时共享 | `POST /api/v1/shares`                             | 无                     |
| 上报坐标     | `POST /api/v1/location`                           | 上传密钥               |
| 查询最新位置 | `GET /api/v1/location` 或 `get_latest_location`   | 助手只读密钥           |
| 查询最近五条 | `GET /api/v1/locations` 或 `get_recent_locations` | 获准读取历史的只读密钥 |
| MCP 接入     | `POST /mcp`                                       | 助手只读密钥           |

更多示例见 [API 文档](docs/api.md)。请勿将管理、上传、设备或部署者凭证交给 AI。

## Android 锁屏上报

从 Release 下载并校验 APK，在 Android 8.0 及以上安装。用系统相机扫描网页二维码，选「使用 Android 应用配对」，核对域名并确认。也可粘贴一次性配对链接。授予定位和通知权限后，手动开启锁屏上报。

省电模式目标约每 2 分钟更新，高频模式目标约每 10 秒更新。系统调度、定位信号和厂商策略会影响实际频率。应用提供分品牌的「锁屏与省电设置指南」，支持从通知栏暂停。具体设置、安装签名与源码编译见 [Android 指南](docs/android.md)。

## 部署者面板

![部署者面板展示模拟会话、授权统计与断开操作](docs/assets/admin.png)

默认关闭管理 API。用 `openssl rand -hex 32` 生成独立密钥，按[部署指南](docs/deployment.md#部署者面板)配置 `ADMIN_TOKEN_FILE` 或 `ADMIN_TOKEN`，再访问 `/admin`。可以查看活跃会话、近 5 分钟有采样的会话、设备和助手数量，暂停新建、断开单个会话或二次确认后断开全部。面板不返回坐标、设备名、助手名和用户凭证。

服务采用单进程内存存储，无需数据库或持久卷。**重启、更新镜像或意外退出会结束全部共享。** 同一域名只运行一个实例。部署前请设置访问限制并核对日志策略，撤销无法收回助手已经取得的数据。

## 从源码运行

使用 Node.js 24 和 npm。已有仓库时，直接从仓库根目录执行安装和构建命令。

```sh
git clone https://github.com/Azure160/ShowAIMyLocation.git
cd ShowAIMyLocation
npm ci --ignore-scripts
npm run check
npm test
npm run build
npm start
```

另开终端运行 `npm run smoke` 检查完整链路。开发时可用 `npm run dev` 重新构建并启动。浏览器测试、并发验证和发布流程见 [验证指南](docs/testing.md) 与 [贡献指南](CONTRIBUTING.md)。

## 许可

项目代码采用 [MIT](LICENSE) 许可。第三方组件保留各自许可，浏览器依赖的声明随构建产物一并提供。
