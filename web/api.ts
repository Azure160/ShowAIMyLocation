import type { DeviceSession, OwnerSession } from '../shared/contracts.ts';

export type Session = (OwnerSession | DeviceSession) & { ending?: boolean };
export const control = (session: Session) =>
  'manageToken' in session ? session.manageToken : session.deviceToken;

export class Failure extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const messages: Record<string, string> = {
  admin_unauthorized: '部署者密钥无效。',
  sessions_changed: '有新会话加入，请刷新后重新确认。可先暂停新建共享。',
  session_not_found: '该会话已不存在。',
  not_found: '当前服务未启用此接口。',
  stale_sample: '已有更新的位置，本次样本已忽略。',
  invalid_sample_time: '采样时间无效，请检查系统时间后刷新定位。',
  device_limit: '最多配对 4 台设备，请先移除一台。',
  grant_limit: '最多授权 16 个助手，请先撤销一个。',
  invalid_or_expired: '凭证已失效，请检查共享或重新配对。',
  rate_limited: '操作过于频繁，请稍后重试。',
  capacity_reached: '服务器已达到会话上限，请稍后重试。',
  creation_paused: '部署者已暂停创建新共享。',
  history_disabled: '请先开启最近记录。',
  invalid_input: '请检查输入内容。',
  permission_denied: '当前凭证无权进行此操作。',
};

export async function api<T>(
  path: string,
  token?: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = window.setTimeout(cancel, 12000);
  signal?.addEventListener('abort', cancel);
  try {
    const res = await fetch('/api/v1' + path, {
      method,
      credentials: 'omit',
      redirect: 'error',
      headers: {
        ...(token && { Authorization: 'Bearer ' + token }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (res.status === 204) return undefined as T;
    const data = await res.json();
    if (!res.ok) throw new Failure(res.status, messages[data.error] ?? '请求失败，请刷新后重试。');
    return data;
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure(0, '无法连接服务器，请检查网络。');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

const slot = 'sal-session';
export function restore(): Session | null {
  try {
    const data = sessionStorage.getItem(slot);
    return data && JSON.parse(data);
  } catch {
    return null;
  }
}
export function save(session: Session | null) {
  try {
    if (session) sessionStorage.setItem(slot, JSON.stringify(session));
    else sessionStorage.removeItem(slot);
    return true;
  } catch {
    return false;
  }
}

export function duration(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function age(when: string, now: number) {
  const secs = Math.max(0, Math.floor((now - Date.parse(when)) / 1000));
  if (secs < 60) return secs + ' 秒前';
  if (secs < 3600) return Math.floor(secs / 60) + ' 分钟前';
  return Math.floor(secs / 3600) + ' 小时前';
}
