# 自行部署

服务在一个 Node.js 进程中提供网页、管理面板、REST 和 MCP。无需数据库、存储卷或地图密钥。请只运行一个实例，使用专用域名根路径。多副本或多进程的凭证和位置互不共享。

## 准备

- Linux AMD64 或 ARM64 服务器，Docker Engine 和可选的 Docker Compose v2。建议使用仍受支持的 Docker 版本。
- 将自己的域名指向服务器，准备有效的 TLS 证书。下文的 `location.example.com` 仅作示例。
- 防火墙只开放必要端口。将容器端口绑定到本机，反向代理在同一主机终止 TLS。切勿把管理密钥写入镜像、仓库、URL 或命令行参数。
- 保持服务端与手机自动校时。时间差会影响采样时间校验、倒计时和到期。

## 直接运行镜像

先选择镜像来源。默认可用 GHCR 路径拉取，若包可见性或网络限制导致拉取失败，请使用下方离线包或源码构建。

```sh
IMAGE=ghcr.io/azure160/showaimylocation:1.0.1
docker pull "$IMAGE"
```

下面的示例假设只经过一层可信反向代理，并且已按[反向代理](#反向代理)覆盖转发头。若只在本机试用，移除 `PUBLIC_ORIGIN` 和 `TRUST_PROXY` 两项，使用 `http://127.0.0.1:3000`。

```sh
docker run -d --name showaimylocation --restart unless-stopped \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --pids-limit 100 -p 127.0.0.1:3000:3000 \
  -e PUBLIC_ORIGIN=https://location.example.com -e TRUST_PROXY=1 \
  "$IMAGE"
curl -fsS http://127.0.0.1:3000/healthz
```

健康检查应返回 `{"status":"ok"}`。它只检查服务进程。再用浏览器打开首页和 `/admin`，分别确认能看到「创建共享」和「进入面板」。配置域名后，直接用本机地址访问其他接口会返回 403，请从 HTTPS 域名访问。可用 `docker logs --tail 20 showaimylocation` 检查启动错误。

## 离线镜像

从[同一版本的 Release](https://github.com/Azure160/ShowAIMyLocation/releases/tag/v1.0.1) 下载 `SHA256SUMS` 和一个对应平台的镜像。执行 `uname -m`，`x86_64` 选 `amd64`，`aarch64` 选 `arm64`。把两个文件放在同一空目录，以下命令适用于 Linux。

```sh
ARCH=amd64
ARCHIVE="showaimylocation-1.0.1-linux-$ARCH.tar.gz"
grep -F "  $ARCHIVE" SHA256SUMS | sha256sum --check - &&
  docker load --input "$ARCHIVE"
IMAGE=showaimylocation:1.0.1
docker image inspect "$IMAGE" --format '{{.Os}}/{{.Architecture}}'
```

确认校验通过且架构正确，再用上面的 `docker run` 启动，跳过 `docker pull`。校验和用于发现文件损坏，请从可信渠道获取。两种平台的离线文件使用相同的本地标签，按目标机器选择一种即可。

## 源码与 Compose

```sh
git clone https://github.com/Azure160/ShowAIMyLocation.git
cd ShowAIMyLocation
cp -n .env.example .env
chmod 600 .env
```

编辑 `.env` 设置 `PUBLIC_ORIGIN`，按需设置 `TRUST_PROXY` 和管理密钥。文件只供 Compose 读取，直接启动 Node.js 时需要用环境变量传入。选择一种方式启动。

```sh
# 方式一，在目标服务器自行构建
docker compose config --quiet
docker compose up -d --build
docker compose ps

# 方式二，已导入离线包时，使用本地镜像
SAL_IMAGE=showaimylocation:1.0.1 docker compose up -d --no-build --pull never

# 方式三，使用仓库镜像
SAL_IMAGE=ghcr.io/azure160/showaimylocation:1.0.1 docker compose up -d --no-build --pull always
```

选用预构建镜像时，建议把选定的 `SAL_IMAGE` 写入 `.env` 以便以后重复操作。避免把渲染后的完整 Compose 配置贴到日志或工单中，输出可能包含管理密钥。

也可以使用 BuildKit 单独构建和导出。以下命令针对当前主机架构。

```sh
docker build --pull -t showaimylocation:local .
docker image save showaimylocation:local | gzip -n > showaimylocation.tar.gz
```

跨架构构建可执行 `docker buildx build --platform linux/arm64 -t showaimylocation:local --load .`。基础镜像按摘要固定，前端构建使用构建机架构，运行时只携带生产依赖。

## 反向代理

可将 [deploy/nginx.conf](../deploy/nginx.conf) 放入 Nginx 的 `http` 配置块中（通常为 `/etc/nginx/conf.d/`），替换域名和证书路径。若调整了宿主端口，一并修改 `proxy_pass`。确认配置没有与现有站点冲突后执行以下命令。

```sh
sudo nginx -t && sudo nginx -s reload
curl -fsS https://location.example.com/healthz
curl -fsSI https://location.example.com/
```

- 保留外部 Host 和 Authorization，直接透传 `/mcp`，允许 POST、GET、PATCH、DELETE 和带 JSON 的 DELETE。禁用请求体、授权头和响应体日志，关掉缓存和第三方分析。
- 只有代理独占上游且用实际来源覆盖 `X-Forwarded-For` 时才设 `TRUST_PROXY=1`。多级代理需先在最后一层校验来源并归一化。若保持 0，经过代理的请求可能共享同一 IP 配额。
- `PUBLIC_ORIGIN` 要与浏览器地址栏来源完全一致。例如使用非默认端口时填 `https://location.example.com:8443`。标准 443 端口无需显式填写。不支持子目录部署。配置后返回 HSTS，请确保 TLS 可持续使用。
- 代理本身的日志、错误追踪、主机内存转储和流量检查也可能接触隐私数据。建议将管理路径和管理 API 限制在内网或 VPN 内。反向代理应拒绝意外的域名并限制连接数和慢请求，尤其是公开部署。
- 本机 HTTP 仅限开发。手机或云端 Agent 上的 `localhost` 指向它自己，无法靠扫描电脑的本机链接跨设备访问。

## 部署者面板

默认访问 `/admin` 只会显示登录页，未配置密钥时管理 API 返回 404。请在创建容器前启用以下两种方式之一。

**挂载密钥文件。** 使用独立目录生成新密钥，保护好宿主目录，并确保容器的非 root 用户能读取文件。以下示例适用于普通 Linux Docker，使用只读挂载，目录仅部署者可进入。

```sh
install -d -m 700 "$HOME/.config/showaimylocation"
KEY_FILE="$HOME/.config/showaimylocation/admin-token"
(umask 077 && set -C && openssl rand -hex 32 > "$KEY_FILE")
chmod 444 "$KEY_FILE"
```

把下列两个选项放在 `docker run` 的镜像名之前。在多用户主机上可用专用组和 0440 文件权限，也可使用容器平台的 secrets 挂载功能。SELinux 环境需配置适当的只读标签。

```sh
--mount "type=bind,src=$KEY_FILE,dst=/run/secrets/admin,readonly" \
-e ADMIN_TOKEN_FILE=/run/secrets/admin
```

**环境变量。** 使用 `openssl rand -hex 32` 生成并保存到密码管理器。Compose 可把该值填入权限为 0600 的 `.env` 中的 `ADMIN_TOKEN`。Docker 管理员能通过容器配置读取环境变量。

在 `https://location.example.com/admin` 输入密钥。页面可见时每 15 秒刷新，密钥仅存页面内存，刷新页面或 15 分钟无操作后需重新输入。「活跃」表示尚未结束或过期，「近期上报」按最近 5 分钟内有采样统计。总数从进程启动时计算。

维护时可先暂停新建，让已有共享自然结束。紧急情况可断开单个会话，或输入「全部断开」确认批量操作。确认期间有新共享创建会触发 409，请刷新后重新核对。**断开不可恢复。** 暂停状态和统计在进程重启后重置。

## 配置项

| 变量               | 默认值                           | 作用                                                |
| ------------------ | -------------------------------- | --------------------------------------------------- |
| `HOST`             | 源码 `127.0.0.1`，容器 `0.0.0.0` | 进程监听地址，容器对外范围由端口映射控制            |
| `PORT`             | `3000`                           | 服务内部端口，1–65535                               |
| `SAL_PORT`         | `3000`                           | Compose 宿主端口，只绑定回环地址                    |
| `SAL_IMAGE`        | `showaimylocation:local`         | Compose 镜像名和标签                                |
| `PUBLIC_ORIGIN`    | 空                               | 空时只允许本机 Host，外部部署填规范的 HTTPS 来源    |
| `TRUST_PROXY`      | `0`                              | 设为 1 后信任一跳代理产生的客户端地址               |
| `ADMIN_TOKEN`      | 空                               | 独立随机 Bearer 密钥，32–256 字符，不可用共享凭证   |
| `ADMIN_TOKEN_FILE` | 空                               | 容器内密钥文件路径，与上项互斥，默认 Compose 未挂载 |
| `MAX_SHARES`       | `10000`                          | 同时存在的共享上限                                  |
| `CREATE_LIMIT`     | `30`                             | 每来源 IP 每分钟新建请求数                          |
| `REQUEST_LIMIT`    | `600`                            | 每来源 IP 每分钟总请求数，不含健康检查              |

三项限额取 1–100000 的整数。管理 API 另限每 IP 每分钟 60 次。应用限流使用固定时间窗口，429 响应包含 `Retry-After`。多个用户共用出口可能共用配额。实例容量为保护上限，实际吞吐请按[验证指南](testing.md)实测。

## 更新、回退与排查

1. 提前拉取并校验目标版本。保留旧版本镜像和配置，通知使用者，暂停新建并等待活跃会话归零。
2. Compose 部署更新 `SAL_IMAGE` 后执行 `docker compose up -d --no-build`。独立容器依次执行 `docker stop showaimylocation`、`docker rm showaimylocation`，再用目标镜像和原配置重新启动。
3. 检查健康接口和网页，再用模拟坐标完成一次授权、查询和撤销。回退时换回旧镜像重建。会话数据无法随版本回退而恢复。

| 现象                                           | 排查                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| 白屏，控制台报 `React is not defined`          | 1.0.0 镜像缺少 JSX 配置。更换为 1.0.1 或更高版本并重建容器，若有代理缓存需清理旧脚本 |
| 首页能打开，`/app.js` 返回 403 `origin_denied` | 设置正确的 `PUBLIC_ORIGIN` 并确保反向代理保留外部 Host，参见[反向代理](#反向代理)    |
| 脚本请求返回 HTML 或 404                       | 检查代理是否把根路径下的 JS、CSS 等静态文件请求也转发给了容器                        |
| 主页 403                                       | 核对 `PUBLIC_ORIGIN`、外部端口、代理保留的 Host 和客户端 Origin                      |
| 手机无法定位                                   | 检查有效 HTTPS、系统定位和浏览器站点权限                                             |
| 请求 401                                       | 令牌可能过期、撤销、被转移或随服务重启失效                                           |
| 上报 409 或 422                                | 检查采样时间、系统自动校时和其他正在上报的设备                                       |
| MCP 405 或 406                                 | 选择 Streamable HTTP，使用 POST 和正确的 Accept 头，参见 [API](api.md)               |
| 新建 503                                       | 管理面板检查暂停状态和容量上限                                                       |
| 容器反复退出                                   | 检查域名格式、数字限额、管理密钥长度和文件权限，切勿把密钥贴进问题报告               |
