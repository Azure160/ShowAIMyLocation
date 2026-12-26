import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  ChevronRight,
  Clock,
  History,
  KeyRound,
  LocateFixed,
  Pause,
  Plus,
  QrCode,
  Radio,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
} from 'lucide-react';
import { Prompt } from './prompt.tsx';
import QRCode from 'qrcode';
import type { Grant, Pairing, Scope } from '../shared/contracts.ts';
import { age, api, control, duration, type Session } from './api.ts';
import { appLink, Field, Modal, pairUrl } from './ui.tsx';
import { useLocation } from './location.ts';

export function HistoryOption({
  enabled,
  change,
}: {
  enabled: boolean;
  change?: (v: boolean) => void;
}) {
  return (
    <div className="row top spread history">
      <div>
        <h3>
          <History />
          保留最近 5 条
        </h3>
        <p>
          {enabled
            ? '每个助手仍需单独获得记录读取权限。'
            : '默认仅保留最新位置，新上报会覆盖旧位置。'}
        </p>
      </div>
      {change && (
        <button
          type="button"
          role="switch"
          aria-label="保留最近 5 条"
          aria-checked={enabled}
          onClick={() => change(!enabled)}
          className="switch"
        />
      )}
    </div>
  );
}

function GrantDialog({
  session,
  close,
  refresh,
}: {
  session: Session;
  close: () => void;
  refresh: () => void;
}) {
  const [name, setName] = useState('');
  const [scope, setScope] = useState<Scope>('latest');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const grant = await api<Grant & { readToken: string }>('/grants', control(session), 'POST', {
        name,
        scope,
      });
      setSecret(grant.readToken);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={secret ? '已授权 · ' + name : '授权 AI 助手'}
      close={() => {
        if (!busy) close();
      }}
    >
      {secret ? (
        <div className="stack">
          <Prompt scope={scope} secret={secret} expiresAt={session.expiresAt} />
          <Field label="MCP 服务地址" value={location.origin + '/mcp'} />
          <Field label="只读密钥" value={secret} secret />
          <small>
            密钥仅显示一次。手动接入请选择 Streamable HTTP 和 Bearer 认证，丢失后请撤销并重新授权。
          </small>
          <button className="secondary" onClick={close}>
            <Check />
            完成
          </button>
        </div>
      ) : (
        <form className="stack" onSubmit={submit}>
          <label className="field">
            助手名称
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如，旅行助手"
              required
              maxLength={40}
            />
          </label>
          <fieldset>
            <legend>读取范围</legend>
            <label className="radio">
              <input
                type="radio"
                name="scope"
                checked={scope === 'latest'}
                onChange={() => setScope('latest')}
              />
              仅最新位置
            </label>
            <label className="radio">
              <input
                type="radio"
                name="scope"
                disabled={!session.historyEnabled}
                checked={scope === 'recent'}
                onChange={() => setScope('recent')}
              />
              最近 5 条{!session.historyEnabled && <small>需先开启记录</small>}
            </label>
          </fieldset>
          <p>助手只能读取位置和采样信息，不能更改共享。授权随本次共享到期。</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={!name.trim() || busy}>
            生成只读密钥
            <ArrowRight />
          </button>
        </form>
      )}
    </Modal>
  );
}

function PairDialog({
  session,
  close,
  now,
  refresh,
}: {
  session: Session;
  close: () => void;
  now: number;
  refresh: () => void;
}) {
  const [original] = useState(() => new Set(session.devices.map((d) => d.id)));
  const linked = session.devices.find((d) => !original.has(d.id));
  const [pair, setPair] = useState<Pairing>();
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');
  const [keep, setKeep] = useState(false);
  const key = control(session);
  useEffect(() => {
    let active = true;
    api<Pairing>('/pairings', key, 'POST', {})
      .then(async (ticket) => {
        if (!active) {
          void api('/pairings', key, 'DELETE', { pairToken: ticket.pairToken }).catch(() => {});
          return;
        }
        setPair(ticket);
        const url = await QRCode.toDataURL(pairUrl(ticket.pairToken), {
          width: 280,
          margin: 3,
          color: { dark: '#102145' },
        });
        setQr(url);
      })
      .catch((e) => setError(e.message));
    return () => {
      active = false;
    };
  }, [key]);
  const left = pair ? Math.ceil((Date.parse(pair.expiresAt) - now) / 1000) : 0;
  const watching = pair && !linked && left > 0;
  useEffect(() => {
    if (!watching) return;
    const poll = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 2500);
    return () => window.clearInterval(poll);
  }, [watching, refresh]);
  function dismiss() {
    if (pair && !keep)
      void api('/pairings', key, 'DELETE', { pairToken: pair.pairToken }).catch(() => {});
    close();
  }
  return (
    <Modal title="连接手机" close={dismiss}>
      <div className="stack center-text">
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : linked ? (
          <>
            <div className="empty">
              <ShieldCheck />
              <strong>设备已配对</strong>
              <p>{linked.name} 已连接。请在手机上手动开始上报。</p>
            </div>
            <button className="primary" onClick={close}>
              <Check />
              完成
            </button>
          </>
        ) : !pair ? (
          <p>正在生成一次性配对码…</p>
        ) : left <= 0 ? (
          <p>配对码已过期，请关闭后重新生成。</p>
        ) : (
          <>
            <p>
              用自己的手机相机扫码并确认，或在本机打开 Android 应用。配对后可上报位置和结束共享。
            </p>
            {qr && <img className="qr" src={qr} alt="一次性设备配对二维码" />}
            <small>仅限一次 · {left} 秒后失效 · 请勿转发</small>
            {location.protocol !== 'https:' && (
              <p className="notice">本机开发地址仅用于测试，跨设备使用请先部署 HTTPS。</p>
            )}
            <a
              className="button secondary"
              href={appLink(pair.pairToken)}
              onClick={() => setKeep(true)}
            >
              <Smartphone />
              打开 Android 应用
            </a>
            <details>
              <summary>手动配对</summary>
              <Field label="一次性配对链接" value={pairUrl(pair.pairToken)} />
            </details>
            {!('manageToken' in session) && (
              <p>切换成功后，本页的设备凭证会失效，已授权的 AI 保持不变。</p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

type Dialog = 'pair' | 'grant' | 'keys' | 'end' | 'history' | { path: string; name: string };
type Props = {
  session: Session;
  now: number;
  disconnected: boolean;
  refresh: () => void;
  end: () => void;
};

export function Sharing({ session, now, disconnected, refresh, end }: Props) {
  const [dialog, setDialog] = useState<Dialog>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const geo = useLocation(session.uploadToken, refresh);
  const owner = 'manageToken' in session;
  const left = Math.max(0, Math.ceil((Date.parse(session.expiresAt) - now) / 1000));
  const close = () => {
    if (!busy) {
      setDialog(undefined);
      setError('');
    }
  };
  async function update(path: string, method: string, body?: unknown) {
    setBusy(true);
    try {
      await api(path, control(session), method, body);
      setDialog(undefined);
      setError('');
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="wrap workspace stack">
      <section className="session-bar row spread">
        <div>
          <h1>
            <span className="dot" />
            共享已创建
          </h1>
          <p>
            {new Date(session.expiresAt).toLocaleString('zh-CN', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })}{' '}
            结束 · {owner ? '管理端' : '已配对设备'}
          </p>
        </div>
        <div className="row time">
          <Clock />
          {duration(left)}
        </div>
        <button className="end" onClick={() => setDialog('end')}>
          <Square />
          结束共享
        </button>
      </section>
      {disconnected && (
        <div className="notice" role="alert">
          暂时无法确认服务器状态。AI 可能只能读到旧位置，请检查网络。
        </div>
      )}
      {error && !dialog && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="columns">
        <div className="stack">
          <section className="panel stack">
            <div className="row spread">
              <h2>
                <LocateFixed />
                位置上报
              </h2>
              <span className={'badge ' + (geo.continuous ? 'good' : '')}>
                {geo.hidden ? '后台暂停' : geo.continuous ? '持续上报中' : '未持续上报'}
              </span>
            </div>
            <div className="fix">
              <strong>
                {session.lastSampledAt
                  ? '最近采样 · ' + age(session.lastSampledAt, now)
                  : '还没有位置'}
              </strong>
              <p>
                {geo.busy
                  ? '正在定位并发送…'
                  : session.lastSampledAt
                    ? new Date(session.lastSampledAt).toLocaleTimeString('zh-CN') +
                      (geo.accuracy !== undefined ? ' · 本机上次精度 ±' + geo.accuracy + ' 米' : '')
                    : '请选择下方方式，首次发送时需允许定位。'}
              </p>
            </div>
            <div className="actions">
              <button className="secondary" disabled={geo.busy} onClick={geo.send}>
                <LocateFixed />
                {session.lastSampledAt ? '立即刷新' : '发送一次'}
              </button>
              {geo.continuous ? (
                <button className="primary" onClick={geo.pause}>
                  <Pause />
                  暂停上报
                </button>
              ) : (
                <button className="primary" onClick={geo.start}>
                  <Radio />
                  持续上报
                </button>
              )}
            </div>
            {geo.error && (
              <p className="error" role="alert">
                {geo.error}
              </p>
            )}
            <p className="hint">
              持续上报时约每 30 秒采样一次，页面隐藏时自动暂停。锁屏上报请使用 Android 应用。
            </p>
          </section>
          <section className="panel stack">
            <h2>
              <Smartphone />
              上报设备
            </h2>
            {owner &&
              session.devices.map((device) => (
                <div className="row spread item" key={device.id}>
                  <strong>{device.name}</strong>
                  <button
                    className="link danger"
                    onClick={() => setDialog({ path: '/devices/' + device.id, name: device.name })}
                  >
                    移除
                  </button>
                </div>
              ))}
            <button
              className="secondary"
              onClick={() => {
                geo.pause();
                setDialog('pair');
              }}
            >
              <QrCode />
              {owner ? '手机扫码 / 切换到 Android' : '切换到 Android'}
            </button>
            <p className="hint">切换设备时会暂停本页上报，无需重新授权 AI。</p>
          </section>
        </div>
        <div className="stack">
          <section className="panel stack">
            <h2>
              <Bot />
              已授权的 AI <span className="count">{session.grants.length}</span>
            </h2>
            {session.grants.length === 0 && (
              <div className="empty">
                <ShieldCheck />
                <strong>暂无助手可以读取位置</strong>
                <p>每个助手单独授权，随时可以撤销。</p>
              </div>
            )}
            {session.grants.map((g) => (
              <div key={g.id} className="item row spread">
                <div>
                  <strong>{g.name}</strong>
                  <p>{g.scope === 'latest' ? '仅最新位置' : '最近 5 条'}</p>
                </div>
                {owner && (
                  <button
                    className="link danger"
                    onClick={() => setDialog({ path: '/grants/' + g.id, name: g.name })}
                  >
                    <Trash2 />
                    撤销
                  </button>
                )}
              </div>
            ))}
            {owner && (
              <button className="secondary" onClick={() => setDialog('grant')}>
                <Plus />
                授权 AI 助手
              </button>
            )}
          </section>
          {owner && (
            <section className="panel stack">
              <HistoryOption
                enabled={session.historyEnabled}
                change={(v) => {
                  if (!busy) {
                    if (v) void update('/share', 'PATCH', { historyEnabled: true });
                    else setDialog('history');
                  }
                }}
              />
              <button className="link credentials" onClick={() => setDialog('keys')}>
                <KeyRound />
                管理与上传凭证
                <ChevronRight />
              </button>
            </section>
          )}
          <p className="hint">
            此页的凭证仅保存在当前标签页。关闭前请先结束共享，关闭页面不会自动撤销授权。
          </p>
        </div>
      </div>
      {dialog === 'grant' && <GrantDialog session={session} close={close} refresh={refresh} />}
      {dialog === 'pair' && (
        <PairDialog session={session} close={close} now={now} refresh={refresh} />
      )}
      {dialog === 'keys' && owner && (
        <Modal title="管理与上传凭证" close={close}>
          <div className="stack">
            <p className="notice">
              仅供本人通过 API 管理和上报。不要交给 AI，助手应使用单独授权的只读密钥。
            </p>
            <Field label="管理密钥" value={session.manageToken} secret />
            <Field label="上传密钥" value={session.uploadToken} secret />
            <Field label="共享 ID" value={session.shareId} />
          </div>
        </Modal>
      )}
      {(dialog === 'end' || dialog === 'history' || typeof dialog === 'object') && (
        <Modal
          title={
            dialog === 'end'
              ? '结束本次共享？'
              : dialog === 'history'
                ? '关闭最近记录？'
                : '撤销访问权限？'
          }
          close={close}
        >
          <div className="stack">
            <p>
              {dialog === 'end'
                ? '立即停止本机采集。服务器确认后将清除全部位置并撤销所有设备和助手的权限。'
                : dialog === 'history'
                  ? '将删除最新一条之外的记录，并把现有助手永久降为仅可读取最新位置。'
                  : '将立即移除「' + dialog.name + '」的访问权限。'}
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <button className="secondary" disabled={busy} onClick={close}>
                取消
              </button>
              <button
                className="destructive"
                disabled={busy}
                onClick={() => {
                  if (dialog === 'end') {
                    geo.pause();
                    end();
                  } else if (dialog === 'history')
                    void update('/share', 'PATCH', { historyEnabled: false });
                  else void update(dialog.path, 'DELETE');
                }}
              >
                确认{dialog === 'end' ? '结束' : dialog === 'history' ? '关闭' : '撤销'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}
