import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BookOpen, Check, Copy, Eye, EyeOff, ShieldCheck, X } from 'lucide-react';
import { api } from './api.ts';
import type { DeviceSession } from '../shared/contracts.ts';

export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="row spread">
        <h2>{title}</h2>
        <button type="button" className="icon-btn" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Field({
  label,
  value,
  secret = false,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
  const [reveal, setReveal] = useState(!secret);
  const [result, setResult] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setResult('已复制');
    } catch {
      setResult('请手动复制');
    }
    setTimeout(() => setResult(''), 2500);
  }
  return (
    <div className="field">
      <span>{label}</span>
      <div className="input-row">
        <input
          readOnly
          autoComplete="off"
          aria-label={label}
          type={reveal ? 'text' : 'password'}
          value={value}
          onFocus={(e) => e.target.select()}
        />
        {secret && (
          <button
            className="icon-btn"
            aria-label={(reveal ? '隐藏' : '显示') + label}
            onClick={() => setReveal(!reveal)}
          >
            {reveal ? <EyeOff /> : <Eye />}
          </button>
        )}
        <button className="icon-btn" aria-label={'复制' + label} onClick={copy}>
          {result === '已复制' ? <Check /> : <Copy />}
        </button>
      </div>
      {result && <small role="status">{result}</small>}
    </div>
  );
}

export function Header() {
  const [modal, setModal] = useState<'help' | 'privacy'>();
  return (
    <header>
      <div className="wrap row spread">
        <div className="brand">
          <img src="/mark.svg" alt="" width="31" height="35" />
          ShowAIMyLocation
        </div>
        <nav>
          <button className="link" onClick={() => setModal('help')}>
            <BookOpen />
            使用指南
          </button>
          <button className="link" onClick={() => setModal('privacy')}>
            <ShieldCheck />
            隐私说明
          </button>
        </nav>
        {modal && (
          <Modal
            title={modal === 'help' ? '使用指南' : '隐私说明'}
            close={() => setModal(undefined)}
          >
            {modal === 'help' ? (
              <div className="prose">
                <h3>1　创建限时共享</h3>
                <p>选择有效期。创建后凭证仅保存在此标签页，关闭前请先结束共享。</p>
                <h3>2　用随身设备发送位置</h3>
                <p>
                  点击发送后再允许定位。可以用自己的手机扫码配对，也可以切到 Android 应用锁屏上报。
                </p>
                <h3>3　单独授权 AI 助手</h3>
                <p>
                  在支持自定义认证的 MCP
                  客户端配置服务地址和只读密钥。请勿把密钥发到对话中。助手能读取采样时间和精度，地图查询需另行授权。
                </p>
                <h3>4　随时撤销</h3>
                <p>
                  暂停只停止本机采集。要停止 AI 访问，请撤销授权或结束共享，确认服务器已收到请求。
                </p>
              </div>
            ) : (
              <div className="prose">
                <h3>你决定何时定位</h3>
                <p>
                  创建共享不会采集位置。点击上报后，坐标、精度与采样时间会发送到当前服务器。请仅使用可信的部署，并只共享自己的位置。
                </p>
                <h3>限时保存</h3>
                <p>
                  服务器在内存中保留最新 1 条或最多 5
                  条记录。共享结束、到期或服务重启后清除。服务不调用第三方地图，不提供公开查看链接。
                </p>
                <h3>已读取的数据</h3>
                <p>
                  持有读取密钥的人都能访问授权范围内的位置。撤销不能收回已发送给客户端或模型的数据，请检查其隐私政策。
                </p>
              </div>
            )}
          </Modal>
        )}
      </div>
    </header>
  );
}

export function Claim({
  token,
  onClaim,
  cancel,
}: {
  token: string;
  onClaim: (s: DeviceSession) => void;
  cancel: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    try {
      const session = await api<DeviceSession>('/pairings/claim', token, 'POST', {
        name: '手机网页',
      });
      onClaim(session);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="center">
      <section className="panel single stack">
        <h1>连接这台手机</h1>
        <p>
          你将把位置发送给 <b>{location.host}</b>{' '}
          上的共享及其授权助手。配对后可查看助手名单、上报或结束共享。
        </p>
        <p className="notice">仅确认由自己生成的二维码。确认配对后，仍需手动开始定位。</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy} onClick={confirm}>
          确认配对
        </button>
        <a className="button secondary" href={appLink(token)}>
          使用 Android 应用配对
        </a>
        <button className="link" onClick={cancel}>
          取消
        </button>
      </section>
    </main>
  );
}

export function pairUrl(token: string) {
  return location.origin + '/#pair=' + token;
}
export function appLink(token: string) {
  return 'showaimylocation://pair#' + encodeURIComponent(pairUrl(token));
}
