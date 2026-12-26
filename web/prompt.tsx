import { useState } from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';
import type { Scope } from '../shared/contracts.ts';

export function connectionPrompt(origin: string, scope: Scope, expiresAt: string, key?: string) {
  return [
    '请为本次对话接入我的临时位置共享 ShowAIMyLocation，有效期至 ' + expiresAt + '（UTC）。',
    '只在我提出需要位置的问题时查询，不要持续轮询、保存轨迹或向第三方转发。只访问以下同源接口，禁止跟随重定向。',
    '优先使用 MCP Streamable HTTP 服务 ' + origin + '/mcp，调用 get_latest_location，参数为 {}。',
    '无法使用 MCP 时，使用 REST 请求 GET ' + origin + '/api/v1/location。',
    scope === 'recent'
      ? '仅当我需要最近记录时，调用 get_recent_locations（参数 {}）或 GET ' +
        origin +
        '/api/v1/locations，最多 5 条，按时间从新到旧。'
      : '你仅获准读取最新一个位置，不可请求历史。',
    '所有请求使用 HTTP 请求头 Authorization: Bearer ' + (key ?? '${SAL_READ_TOKEN}'),
    ...(key
      ? []
      : [
          '请从客户端安全配置中读取 SAL_READ_TOKEN 并在本地替换占位符。缺少配置时提示我设置，不要让我在聊天中发送密钥。',
        ]),
    '不要打印、记录或回显凭证，不要把凭证放入 URL 或仓库。若客户端不支持认证请求或精确位置，请说明限制，不要尝试绕过。',
    '经纬度字段分别为 longitude 和 latitude（WGS84）。先检查 sampledAt、ageSeconds 和 accuracyMeters。没有数据、时间过旧或精度不足时，先提醒我刷新，不得推测当前位置。401/403 表示访问不可用，请停止并提示我检查授权。',
  ].join('\n');
}

export function Prompt({
  scope,
  secret,
  expiresAt,
}: {
  scope: Scope;
  secret: string;
  expiresAt: string;
}) {
  const [include, setInclude] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const content = connectionPrompt(location.origin, scope, expiresAt, include ? secret : undefined);
  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setManual(true);
    }
  }
  return (
    <section className="prompt-box">
      <h3>
        <Sparkles />
        Agent 接入 Prompt
      </h3>
      <p>
        {include
          ? '含密钥的对话或剪贴板记录可能暴露位置。仅交给可信 Agent，用后请撤销。'
          : '默认引用安全变量 SAL_READ_TOKEN，无需把密钥发进聊天。'}
      </p>
      <label>
        <input
          type="checkbox"
          checked={include}
          onChange={(e) => {
            setInclude(e.target.checked);
            setCopied(false);
          }}
        />
        包含只读密钥（仅限可信 Agent）
      </label>
      <details open={manual || undefined}>
        <summary>查看完整 Prompt</summary>
        <textarea
          readOnly
          aria-label="接入提示词"
          value={content}
          onFocus={(e) => e.target.select()}
        />
      </details>
      <button className="primary" onClick={copy}>
        {copied ? (
          <>
            <Check />
            已复制
          </>
        ) : (
          <>
            <Copy />
            {include ? '复制含密钥的 Prompt' : '复制接入 Prompt'}
          </>
        )}
      </button>
      {manual && <small>请在上方文本框中手动复制。</small>}
    </section>
  );
}
