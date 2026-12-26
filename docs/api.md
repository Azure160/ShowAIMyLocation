# REST 与 MCP 接入

## 给助手接入位置读取

1. 在网页创建共享并点「授权 AI 助手」。给每个助手单独授权，选择「仅最新位置」或「最近 5 条」。密钥只在创建时显示一次。
2. **优先使用客户端的密钥设置。** 在支持自定义认证头的客户端中，填写服务地址 `https://location.example.com/mcp`，选择 Streamable HTTP，认证类型选择 Bearer，填入只读密钥。客户端若提供密钥环境变量，可命名为 `SAL_READ_TOKEN`。
3. 点「复制接入 Prompt」。提示词包含当前站点地址、到期时间、读取范围、MCP 工具、REST 后备接口和数据过时提醒。变量占位符需要客户端或本地 Agent 主动替换。若已由客户端管理认证头，请让 Agent 使用配置好的连接。
4. 仅在可信且符合位置数据政策的 Agent 中，才考虑选择「包含只读密钥」直接复制。此时密钥将作为明文进入剪贴板和对话。不要贴入工单、共享聊天、截图或代码。用完立即撤销。
5. 先用模拟位置核对返回的时间和精度，再切换真实定位。授权仅限读取，不能修改数据、获取管理权限或延长共享时间。

通用客户端需能访问部署域名并允许精确位置数据。没有内置 OAuth 授权页。只接受 OAuth 的客户端、禁用定位的产品或无法访问该服务器的执行环境，无法靠粘贴提示词完成连接。网页版 ChatGPT 的实际可用性需按账号及当前平台政策确认。

### MCP 工具

| 工具                   | 参数 | 可见范围                  | 结果                     |
| ---------------------- | ---- | ------------------------- | ------------------------ |
| `get_latest_location`  | `{}` | 所有有效只读授权          | `{ "location": ... }`    |
| `get_recent_locations` | `{}` | 允许记录且授权为 `recent` | `{ "locations": [...] }` |

服务使用官方 SDK 的无状态 Streamable HTTP。按标准初始化和发现工具，每个 POST 都携带 `Authorization: Bearer <readToken>`、`Content-Type: application/json` 和 `Accept: application/json, text/event-stream`。调用结果同时提供 `structuredContent` 和 JSON 文本。无会话 ID，无常驻 SSE 流。GET、DELETE 返回 405，不接受 JSON-RPC 批量请求。没有权限的工具不会列出，撤销后已建立的客户端也无法继续读取。示例见 [使用官方客户端的冒烟测试](../scripts/smoke.mjs)。

### 位置结构

```json
{
  "location": {
    "latitude": 1.234,
    "longitude": 2.345,
    "coordinateSystem": "WGS84",
    "accuracyMeters": 12,
    "sampledAt": "2026-01-01T00:00:00.000Z",
    "ageSeconds": 18
  }
}
```

以上为模拟数据。`latitude` 是纬度，`longitude` 是经度。精度单位是米。采样时间统一输出 UTC，`ageSeconds` 在查询时计算，向下取整，最小为 0。历史从新到旧最多 5 条，每条字段相同。无数据时返回 `{"location":null,"message":"暂无位置数据"}` 或 `{"locations":[],"message":"暂无位置数据"}`。

**读取者要判断时效。** 上报中断后，服务器会继续返回最近样本及其年龄。步行转向、长途旅行等场景对精度与延时要求不同。过旧、无数据或精度不足时，请用户刷新，避免把旧样本当作当前位置。位置来源由上报者提供，服务不校验 GPS 真实性。

## REST 最小示例

以下 Bash 示例使用 Node.js 24、curl 和 jq，在本机测试服务上创建 5 分钟共享，发送模拟坐标，为一个助手授权、读取、撤销并结束。请关闭 shell 命令回显。示例通过标准输入传入认证头，避免把凭证写进 URL 和 curl 命令行参数。

```bash
(
  set -euo pipefail
  base=http://127.0.0.1:3000/api/v1
  call_api() {
    local key=$1
    shift
    printf 'Authorization: Bearer %s\n' "$key" |
      curl -fsS -H @- -H 'Content-Type: application/json' "$@"
  }
  share=$(curl -fsS -H 'Content-Type: application/json' \
    -d '{"durationMinutes":5}' "$base/shares")
  owner=$(jq -er .manageToken <<< "$share")
  trap 'call_api "$owner" -X DELETE "$base/share"' EXIT
  uploader=$(jq -er .uploadToken <<< "$share")
  grant=$(call_api "$owner" -d '{"name":"旅行助手","scope":"latest"}' "$base/grants")
  reader=$(jq -er .readToken <<< "$grant")
  id=$(jq -er .id <<< "$grant")
  sample=$(node -p 'JSON.stringify({latitude:1.234,longitude:2.345,accuracyMeters:12,sampledAt:new Date().toISOString()})')
  call_api "$uploader" -d "$sample" "$base/location"
  call_api "$reader" "$base/location" | jq .
  call_api "$owner" -X DELETE "$base/grants/$id"
)
```

## 权限和请求约定

基址为部署域名加 `/api/v1`。除创建与健康检查外，以下 REST 调用使用 `Authorization: Bearer <凭证>`。不要加引号或通过查询参数传密钥。带请求体的接口发送未压缩 JSON，最大 16 KiB，不接受额外字段。助手和设备名为去除首尾空白后的 1–40 个 UTF-16 代码单元，不允许控制和格式字符。

| 凭证字段      | 颁发方式           | 权限                                           |
| ------------- | ------------------ | ---------------------------------------------- |
| `manageToken` | 创建共享           | 查看状态、管理授权与设备、设定记录、配对、结束 |
| `uploadToken` | 创建共享或成功配对 | 仅上报                                         |
| `readToken`   | 创建助手授权       | 仅按范围查询位置和 MCP 工具                    |
| `pairToken`   | 生成配对码         | 仅限一次换取设备凭证                           |
| `deviceToken` | 成功配对           | 查看状态、转移本设备、结束整次共享             |
| 部署者密钥    | 服务端单独配置     | 匿名统计与中断操作，无坐标读取接口             |

共享 ID、授权 ID 和设备 ID 用于标识资源，不能充当凭证。永久丢失管理密钥后无法恢复管理权，可从已配对设备结束共享，或等待到期。持有人可以复制凭证，发给助手的只读密钥与对方身份没有密码学绑定。

### 共享和授权

| 方法与路径            | 权限            | 请求体                                                                    | 成功返回                                |
| --------------------- | --------------- | ------------------------------------------------------------------------- | --------------------------------------- |
| `POST /shares`        | 无              | `{"durationMinutes":240,"historyEnabled":false}`，均可省略，至少发送 `{}` | 201，状态及管理、上传密钥               |
| `GET /share`          | 管理或设备      | 无                                                                        | 200，状态                               |
| `PATCH /share`        | 管理            | `{"historyEnabled":true}`                                                 | 200，更新后的状态                       |
| `DELETE /share`       | 管理或设备      | 无                                                                        | 204，清除位置、凭证和授权               |
| `POST /grants`        | 管理            | `{"name":"旅行助手","scope":"latest"}`                                    | 201，`id`、`name`、`scope`、`readToken` |
| `DELETE /grants/{id}` | 管理            | 无                                                                        | 204，单独撤销                           |
| `POST /location`      | 上传            | 见下文                                                                    | 204                                     |
| `GET /location`       | 只读            | 无                                                                        | 200，最新位置                           |
| `GET /locations`      | 只读，需 recent | 无                                                                        | 200，最近记录                           |

状态含 `shareId`、`createdAt`、`expiresAt`、`historyEnabled`、`lastSampledAt`（可为 null）、`grants`（id、name、scope）和 `devices`（id、name）。查询状态不会返回凭证或坐标。

- 有效期 1–1440 分钟，默认 240，不可续期。每个共享最多 16 个助手和 4 台已配对设备。
- `scope` 默认 `latest`。只在开启记录时才能授权 `recent`。关闭记录立即删除旧样本并降级所有已有授权。重新开启后如需历史权限，必须重新授权。新授权可读取当前仍保留的记录。
- 上报字段为 `latitude`（−90 至 90）、`longitude`（−180 至 180）、`accuracyMeters`（0 至 100000）、`sampledAt`（ISO 8601，带时区）和可省略的 `coordinateSystem`（固定 WGS84）。请使用定位源给出的真实采样时间。
- 样本必须在共享创建之后或同一时刻，早于到期时间，最多领先服务器时钟 30 秒。所有设备按采样时间排序，等于或早于已有最新样本的上报均被拒绝。

### 设备配对与切换

| 方法与路径             | 权限       | 请求体                | 成功返回                        |
| ---------------------- | ---------- | --------------------- | ------------------------------- |
| `POST /pairings`       | 管理或设备 | `{}`                  | 201，`pairToken` 和 `expiresAt` |
| `DELETE /pairings`     | 原生成者   | `{"pairToken":"…"}`   | 204，取消待用配对码             |
| `POST /pairings/claim` | 配对码     | `{"name":"手机网页"}` | 201，状态、设备和上传密钥       |
| `DELETE /devices/{id}` | 管理       | 无                    | 204，移除设备及其待用配对码     |

网页将票据放在 `https://location.example.com/#pair=<pairToken>` 的片段中，读取后从地址栏移除。扫码或打开链接需要用户确认，随后才可手动开启定位。新票据取代同一生成者的旧票据，有效期不超过 120 秒或共享剩余时间。由管理端发起时添加设备，由设备发起时替换该设备并使旧设备的上传和控制密钥失效。助手授权保持不变。

### 部署者 API

只有配置部署者密钥后才启用，使用独立 Bearer 认证。

| 方法与路径                    | 说明                                                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/overview/{page}`  | 从第 1 页开始，每页 20 个会话。返回 `active`、`reporting`、`grants`、`devices`、`capacity`、`paused`、`revision`、`now`、累计计数和分页信息 |
| `PATCH /admin/admission`      | 发送 `{"paused":true}` 暂停创建，false 恢复，返回 204                                                                                       |
| `DELETE /admin/sessions/{id}` | 断开指定共享，返回 204                                                                                                                      |
| `DELETE /admin/sessions`      | 发送 `{"confirm":"DISCONNECT ALL","revision":"概览返回的版本 UUID"}`，返回 `{"disconnected":数量}`                                          |

批量断开前建议先暂停创建并再次获取概览。若概览后出现新会话，接口会拒绝旧确认。管理操作均不可恢复已删除的样本。响应的完整类型见 [shared/contracts.ts](../shared/contracts.ts)。

## 常见错误

REST 错误通常形如 `{"error":"invalid_or_expired"}`，MCP 协议错误遵循 SDK 返回格式。

| HTTP            | 原因与处理                                                     |
| --------------- | -------------------------------------------------------------- |
| 400 / 413 / 415 | 输入不符合约定、请求体过大、类型或编码不支持                   |
| 401             | 缺少、撤销、到期或无效的凭证，停止重试并检查授权               |
| 403             | 角色或范围不足、Host 或 Origin 不匹配                          |
| 404             | 未启用管理接口，或指定的授权或设备不存在                       |
| 409             | 重复或过旧采样、未开启记录、数量达到上限、批量操作的概览已变化 |
| 422             | 采样时间越界，请检查设备时钟                                   |
| 429             | 请求过多，按 `Retry-After` 等待                                |
| 503             | 暂停创建或达到容量上限                                         |

断网或失去凭证时，客户端只能确认本地已停止。撤销请求未得到成功响应前，不应把整次共享标为已清除。
