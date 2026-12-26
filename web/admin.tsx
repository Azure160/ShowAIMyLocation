import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  Bot,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Unplug,
} from 'lucide-react';
import type { Overview } from '../shared/contracts.ts';
import { api, Failure, age, duration } from './api.ts';
import { Modal } from './ui.tsx';
import './style.css';
import './admin.css';

type Action = { all: true; revision: string; count: number } | { all: false; id: string };
const overview = (key: string, page = 1) => api<Overview>('/admin/overview/' + page, key);

function Dashboard({
  token,
  initial,
  logout,
}: {
  token: string;
  initial: Overview;
  logout: () => void;
}) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<Action>();
  const [confirm, setConfirm] = useState('');
  const generation = useRef(0);
  const page = data.page;
  const now = Date.parse(data.now);
  const refresh = useCallback(
    async (next = page) => {
      const id = ++generation.current;
      try {
        const result = await overview(token, next);
        if (id === generation.current) {
          setData(result);
          setError('');
        }
      } catch (e) {
        if (e instanceof Failure && e.status === 401) logout();
        if (id === generation.current) setError((e as Error).message);
      }
    },
    [page, token, logout],
  );

  useEffect(() => {
    let timer: number;
    function reset() {
      clearTimeout(timer);
      timer = window.setTimeout(logout, 15 * 60_000);
    }
    reset();
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [logout]);
  useEffect(() => {
    if (busy || action) return;
    const tick = () => {
      if (!document.hidden) void refresh();
    };
    const id = setInterval(tick, 15000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh, busy, action]);
  const close = () => {
    setAction(undefined);
    setConfirm('');
  };
  async function change(target?: Action) {
    setBusy(true);
    generation.current++;
    try {
      if (!target) await api('/admin/admission', token, 'PATCH', { paused: !data.paused });
      else if (target.all)
        await api('/admin/sessions', token, 'DELETE', {
          revision: target.revision,
          confirm: 'DISCONNECT ALL',
        });
      else await api('/admin/sessions/' + target.id, token, 'DELETE');
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      close();
      setBusy(false);
    }
  }

  const metrics = [
    {
      icon: Activity,
      name: '活跃会话',
      value: data.active,
      note: '未到期 · 上限 ' + data.capacity,
    },
    { icon: Radio, name: '近期上报', value: data.reporting, note: '最近 5 分钟有采样' },
    { icon: Bot, name: 'AI 授权', value: data.grants, note: '当前有效的读取授权' },
    { icon: Smartphone, name: '已配对设备', value: data.devices, note: '不含创建共享的网页' },
  ];
  return (
    <main className="wrap workspace admin stack">
      <div className="row spread admin-top">
        <div>
          <h1>服务概览</h1>
          <p>更新于 {new Date(data.now).toLocaleTimeString('zh-CN')} · 每 15 秒刷新</p>
        </div>
        <div className="row">
          <button
            className="icon-btn"
            aria-label="刷新数据"
            onClick={() => refresh()}
            disabled={busy}
          >
            <RefreshCw />
          </button>
          <button className="secondary" onClick={logout}>
            <LogOut />
            退出
          </button>
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <section className="metrics">
        {metrics.map(({ icon: Icon, name, value, note }) => (
          <article key={name} className="panel">
            <h3>
              <Icon />
              {name}
            </h3>
            <strong>{value.toLocaleString()}</strong>
            <small>{note}</small>
          </article>
        ))}
      </section>
      <section className="panel row spread admission">
        <div>
          <h2>
            <span className={'dot ' + (data.paused ? 'paused' : '')} />
            {data.paused ? '已暂停新建共享' : '正在接受新共享'}
          </h2>
          <p>
            本次启动以来已创建 {data.totalCreated} 次，共上报 {data.totalUploads} 次、查询{' '}
            {data.totalReads} 次。
          </p>
        </div>
        <div className="actions">
          <button className="secondary" disabled={busy} onClick={() => change()}>
            {data.paused ? (
              <>
                <Play />
                恢复新建
              </>
            ) : (
              <>
                <Pause />
                暂停新建
              </>
            )}
          </button>
          <button
            className="destructive"
            disabled={busy || !data.active}
            onClick={() => setAction({ all: true, revision: data.revision, count: data.active })}
          >
            <Unplug />
            全部断开
          </button>
        </div>
      </section>
      <section className="panel stack">
        <div className="row spread">
          <h2>当前会话</h2>
          <small>不显示坐标、名称与凭证</small>
        </div>
        {!data.active ? (
          <div className="empty">
            <ShieldCheck />
            <strong>当前没有活跃会话</strong>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {['会话 ID', '创建时间', '剩余时间', '最近采样', '助手', '设备', '操作'].map(
                      (x) => (
                        <th scope="col" key={x}>
                          {x}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {data.sessions.map((s) => (
                    <tr key={s.id}>
                      <td title={s.id}>
                        <code>{s.id.slice(0, 8)}</code>
                      </td>
                      <td data-label="创建">{age(s.createdAt, now)}</td>
                      <td data-label="剩余">
                        {duration(Math.max(0, Math.ceil((Date.parse(s.expiresAt) - now) / 1000)))}
                      </td>
                      <td data-label="采样">
                        {s.lastSampledAt ? age(s.lastSampledAt, now) : '暂无'}
                      </td>
                      <td data-label="助手">{s.grantCount}</td>
                      <td data-label="设备">{s.deviceCount}</td>
                      <td>
                        <button
                          className="link danger"
                          aria-label={'断开会话 ' + s.id.slice(0, 8)}
                          disabled={busy}
                          onClick={() => setAction({ all: false, id: s.id })}
                        >
                          断开
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row pagination">
              <button
                className="icon-btn"
                aria-label="上一页"
                disabled={busy || data.page === 1}
                onClick={() => refresh(data.page - 1)}
              >
                <ChevronLeft />
              </button>
              <small>
                {page} / {data.pages}
              </small>
              <button
                className="icon-btn"
                aria-label="下一页"
                disabled={busy || page === data.pages}
                onClick={() => refresh(data.page + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          </>
        )}
      </section>
      <p className="hint">
        暂停新建不影响已有会话，服务重启后恢复。管理密钥仅存在页面内存，刷新或 15
        分钟无操作后需重新输入。
      </p>
      {action && (
        <Modal
          title={action.all ? '断开全部会话？' : '断开此会话？'}
          close={() => {
            if (!busy) close();
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && (!action.all || confirm === '全部断开')) void change(action);
            }}
          >
            <p>
              此操作将清除
              {action.all ? '全部 ' + action.count + ' 个会话' : '会话 ' + action.id}
              的位置并立即撤销相关凭证，无法恢复。
            </p>
            {action.all && (
              <label className="field">
                请输入“全部断开”
                <input
                  autoComplete="off"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </label>
            )}
            <div className="actions">
              <button type="button" className="secondary" disabled={busy} onClick={close}>
                取消
              </button>
              <button
                className="destructive"
                disabled={busy || (action.all && confirm !== '全部断开')}
              >
                确认断开
              </button>
            </div>
          </form>
        </Modal>
      )}
    </main>
  );
}

function Admin() {
  const [auth, setAuth] = useState<{ token: string; initial: Overview }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const logout = useCallback(() => {
    setAuth(undefined);
    setError('');
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const token = String(new FormData(form).get('token')).trim();
    form.reset();
    setBusy(true);
    try {
      setAuth({ token, initial: await overview(token) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header>
        <div className="row spread wrap">
          <div className="brand">
            <img src="/mark.svg" alt="" width="31" height="35" />
            ShowAIMyLocation
          </div>
          <span className="badge">部署者面板</span>
        </div>
      </header>
      {auth ? (
        <Dashboard {...auth} logout={logout} />
      ) : (
        <main className="center">
          <form className="panel single stack" onSubmit={login} autoComplete="off">
            <span className="icon-tile">
              <ShieldCheck />
            </span>
            <h1>部署者登录</h1>
            <p>请使用部署时配置的独立管理密钥。共享凭证无法访问此面板。</p>
            <label className="field">
              部署者密钥
              <input name="token" autoComplete="off" type="password" required maxLength={256} />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              进入面板
            </button>
          </form>
        </main>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Admin />);
