import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowRight,
  Check,
  Clock3,
  LoaderCircle,
  LockKeyhole,
  MapPinPlus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { OwnerSession, ShareStatus } from '../shared/contracts.ts';
import { api, control, Failure, restore, save, type Session } from './api.ts';
import { Header, Claim } from './ui.tsx';
import { HistoryOption, Sharing } from './sharing.tsx';
import './style.css';

function Create({ onCreate }: { onCreate: (s: Session) => void }) {
  const [duration, setDuration] = useState(240);
  const [custom, setCustom] = useState('120');
  const [history, setHistory] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onCreate(
        await api<OwnerSession>('/shares', undefined, 'POST', {
          durationMinutes: duration || Number(custom),
          historyEnabled: history,
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="wrap landing">
      <section className="intro">
        <h1>
          把位置分享给
          <br />
          <em>你的 AI 助手</em>
        </h1>
        <p>
          旅途中问路，不必反复发送地图截图。
          <br />
          授权助手按需获取位置，时间一到自动清除。
        </p>
        <img className="art" src="/signal.svg" alt="" />
      </section>
      <form onSubmit={submit} className="panel create">
        <div className="row">
          <span className="icon-tile">
            <MapPinPlus />
          </span>
          <h2>创建临时共享</h2>
        </div>
        <fieldset>
          <legend>
            <Clock3 />
            共享时长
          </legend>
          <div className="durations">
            {[
              [30, '30 分钟'],
              [60, '1 小时'],
              [240, '4 小时'],
              [0, '自定义'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={duration === value}
                onClick={() => setDuration(Number(value))}
              >
                {label}
              </button>
            ))}
          </div>
          {duration === 0 && (
            <label className="custom">
              自定义时长（1–1440 分钟）
              <input
                type="number"
                inputMode="numeric"
                required
                min={1}
                max={1440}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
            </label>
          )}
        </fieldset>
        <HistoryOption enabled={history} change={setHistory} />
        <div className="notice row top">
          <ShieldCheck />
          <p>创建后不会自动定位。你可以选择何时上报、授权哪些助手，随时结束共享。</p>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary cta" disabled={busy}>
          {busy ? (
            <LoaderCircle className="spin" />
          ) : (
            <>
              创建共享
              <ArrowRight />
            </>
          )}
        </button>
        <div className="subnote">
          <LockKeyhole />
          无需注册 · 凭证仅保存在当前标签页
        </div>
      </form>
    </main>
  );
}

const ticket = new URLSearchParams(location.hash.slice(1)).get('pair');
if (location.hash) history.replaceState(null, '', location.pathname);
const initial = restore();

function App() {
  const [pair, setPair] = useState(ticket);
  const [session, setSession] = useState<Session | null>(initial);
  const [message, setMessage] = useState('');
  const [persisted, setPersisted] = useState(true);
  const [now, setNow] = useState(Date.now);
  const [disconnected, setDisconnected] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const current = useRef(session);
  const generation = useRef(0);

  const replace = useCallback((next: Session | null, reason = '') => {
    generation.current++;
    current.current = next;
    setPersisted(save(next));
    setSession(next);
    setMessage(reason);
    setDisconnected(false);
    setNow(Date.now());
  }, []);
  const refresh = useCallback(async () => {
    const active = current.current;
    if (!active || active.ending) return;
    const request = ++generation.current;
    try {
      const status = await api<ShareStatus>('/share', control(active));
      if (generation.current === request) replace({ ...active, ...status });
    } catch (e) {
      if (generation.current !== request) return;
      if (e instanceof Failure && e.status === 401)
        replace(null, '当前凭证已失效。共享可能已结束，或此设备已被移除或切换。');
      else setDisconnected(true);
    }
  }, [replace]);
  const retry = useCallback(async () => {
    const active = current.current;
    if (!active?.ending) return;
    const request = ++generation.current;
    setWaiting(true);
    try {
      await api('/share', control(active), 'DELETE');
      if (generation.current === request) replace(null, '服务器已确认结束，位置和授权已清除。');
    } catch (e) {
      if (generation.current !== request) return;
      if (e instanceof Failure && e.status === 401)
        replace(null, '本机凭证已失效，无法确认整次共享是否已结束。请在管理端核实。');
      else setDisconnected(true);
    } finally {
      if (current.current === active) setWaiting(false);
    }
  }, [replace]);
  const id = session?.shareId;
  const ending = session?.ending;
  useEffect(() => {
    if (!id) return;
    const apply = () => (ending ? void retry() : void refresh());
    const visible = () => {
      if (!document.hidden) apply();
    };
    apply();
    const statusTimer = setInterval(visible, ending ? 20000 : 10000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener('online', apply);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(clock);
      clearInterval(statusTimer);
      window.removeEventListener('online', apply);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [id, ending, retry, refresh]);
  useEffect(() => {
    if (session && now >= Date.parse(session.expiresAt))
      replace(null, '已到设定的结束时间，本机采集已停止。');
  }, [now, session, replace]);

  return (
    <>
      <Header />
      {!persisted && <p className="notice wrap">浏览器无法保存会话，请保持此页打开。</p>}
      {pair && session ? (
        <main className="center">
          <section className="panel stack single">
            <h1>已有共享</h1>
            <p>请先结束当前共享，或使用另一个标签页配对。</p>
            <button className="primary" onClick={() => setPair(null)}>
              返回当前共享
            </button>
          </section>
        </main>
      ) : pair ? (
        <Claim
          token={pair}
          onClaim={(s) => {
            setPair(null);
            replace(s);
          }}
          cancel={() => setPair(null)}
        />
      ) : session?.ending ? (
        <main className="center">
          <section className="panel stack single">
            <h1>本机采集已停止</h1>
            <p role="status">
              服务器尚未确认撤销。AI 仍可能读取上次位置。请保持此页打开，联网后会自动重试。
            </p>
            <button className="primary" disabled={waiting} onClick={retry}>
              <RefreshCw />
              {waiting ? '正在请求结束…' : '重试结束共享'}
            </button>
          </section>
        </main>
      ) : session ? (
        <Sharing
          session={session}
          now={now}
          disconnected={disconnected}
          refresh={refresh}
          end={() => replace({ ...session, ending: true })}
        />
      ) : message ? (
        <main className="center">
          <section className="panel stack single">
            <span className="icon-tile">
              <Check />
            </span>
            <h1>本机已停止</h1>
            <p role="status">{message}</p>
            <button className="primary" onClick={() => setMessage('')}>
              创建新的共享
              <ArrowRight />
            </button>
          </section>
        </main>
      ) : (
        <Create onCreate={replace} />
      )}
      <footer className="wrap row spread">
        <span>ShowAIMyLocation</span>
        <span>REST API　·　MCP</span>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
