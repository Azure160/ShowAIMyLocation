import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type {
  DeviceSession,
  Grant,
  OwnerSession,
  Overview,
  SessionInfo,
  Pairing,
  PositionRecord,
  Sample,
  Scope,
  ShareStatus,
} from '../shared/contracts.ts';

type Device = { id: string; name: string; controlKey: string; uploadKey: string };
type Pending = { expires: number; deviceId?: string };
type Share = {
  id: string;
  created: number;
  expires: number;
  historyEnabled: boolean;
  samples: Sample[];
  grants: Map<string, Grant>;
  devices: Map<string, Device>;
  pending: Map<string, Pending>;
  keys: Set<string>;
};
type Credential = {
  share: Share;
  role: 'manage' | 'upload' | 'read' | 'device' | 'pair';
  deviceId?: string;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const iso = (time: number) => new Date(time).toISOString();
const invalid = () => new ApiError(401, 'invalid_or_expired');
const forbidden = () => new ApiError(403, 'permission_denied');

// Single-process, synchronous mutations. Bearer values leave the store only at issuance.
export class ShareStore {
  #shares = new Map<string, Share>();
  #index = new Map<string, Credential>();
  #now: () => number;
  #capacity: number;
  #paused = false;
  #revision = randomUUID();
  #totalCreated = 0;
  #totalUploads = 0;
  #totalReads = 0;

  constructor(now = Date.now, capacity = 10_000) {
    this.#now = now;
    this.#capacity = capacity;
  }

  #issue(share: Share, role: Credential['role'], deviceId?: string) {
    const token = 'sal_' + role + '_' + randomBytes(32).toString('base64url');
    const key = digest(token);
    share.keys.add(key);
    this.#index.set(key, { share, role, deviceId });
    return { token, key };
  }

  #remove(share: Share, key: string) {
    this.#index.delete(key);
    share.keys.delete(key);
    share.pending.delete(key);
    share.grants.delete(key);
  }

  #destroy(share: Share) {
    for (const key of share.keys) this.#remove(share, key);
    share.samples.length = 0;
    share.devices.clear();
    this.#shares.delete(share.id);
  }

  #authorize(token: string, ...roles: Credential['role'][]) {
    const key = digest(token);
    const credential = this.#index.get(key);
    if (!credential) throw invalid();
    const { share, role } = credential;
    const now = this.#now();
    if (now >= share.expires) {
      this.#destroy(share);
      throw invalid();
    }
    if (role === 'pair' && now >= share.pending.get(key)!.expires) {
      this.#remove(share, key);
      throw invalid();
    }
    if (!roles.includes(role)) throw forbidden();
    return { ...credential, key, now };
  }

  // The sweep reclaims inactive shares. Authorization checks expiry on every access.
  sweep() {
    const now = this.#now();
    for (const share of this.#shares.values()) {
      if (now >= share.expires) this.#destroy(share);
      else
        for (const [key, pending] of share.pending) {
          if (now >= pending.expires) this.#remove(share, key);
        }
    }
  }

  get size() {
    return this.#shares.size;
  }

  #status(share: Share): ShareStatus {
    return {
      shareId: share.id,
      createdAt: iso(share.created),
      expiresAt: iso(share.expires),
      historyEnabled: share.historyEnabled,
      lastSampledAt: share.samples[0]?.sampledAt ?? null,
      grants: Array.from(share.grants.values(), (grant) => ({ ...grant })),
      devices: Array.from(share.devices.values(), ({ id, name }) => ({ id, name })),
    };
  }

  create(durationMinutes: number, historyEnabled: boolean): OwnerSession {
    if (this.#paused) throw new ApiError(503, 'creation_paused');
    if (this.size >= this.#capacity) throw new ApiError(503, 'capacity_reached');
    const created = this.#now();
    const share: Share = {
      id: randomUUID(),
      created,
      expires: created + durationMinutes * 60_000,
      historyEnabled,
      samples: [],
      grants: new Map(),
      devices: new Map(),
      pending: new Map(),
      keys: new Set(),
    };
    this.#totalCreated++;
    this.#revision = randomUUID();
    this.#shares.set(share.id, share);
    return {
      ...this.#status(share),
      manageToken: this.#issue(share, 'manage').token,
      uploadToken: this.#issue(share, 'upload').token,
    };
  }

  status(token: string) {
    return this.#status(this.#authorize(token, 'manage', 'device').share);
  }

  end(token: string) {
    this.#destroy(this.#authorize(token, 'manage', 'device').share);
  }

  history(token: string, enabled: boolean) {
    const { share } = this.#authorize(token, 'manage');
    share.historyEnabled = enabled;
    if (!enabled) {
      share.samples.splice(1);
      // Re-enabling storage must not silently restore previous read permissions.
      for (const grant of share.grants.values()) grant.scope = 'latest';
    }
    return this.#status(share);
  }

  grant(token: string, name: string, scope: Scope) {
    const { share } = this.#authorize(token, 'manage');
    if (scope === 'recent' && !share.historyEnabled) throw new ApiError(409, 'history_disabled');
    if (share.grants.size >= 16) throw new ApiError(409, 'grant_limit');
    const grant = { id: randomUUID(), name, scope };
    const issued = this.#issue(share, 'read');
    share.grants.set(issued.key, grant);
    return { ...grant, readToken: issued.token };
  }

  revoke(token: string, id: string) {
    const { share } = this.#authorize(token, 'manage');
    for (const [key, grant] of share.grants) {
      if (grant.id === id) return this.#remove(share, key);
    }
    throw new ApiError(404, 'grant_not_found');
  }

  pair(token: string): Pairing {
    const { share, now, deviceId } = this.#authorize(token, 'manage', 'device');
    if (!deviceId && share.devices.size >= 4) throw new ApiError(409, 'device_limit');
    for (const [key, pending] of share.pending) {
      if (pending.deviceId === deviceId) this.#remove(share, key);
    }
    const issued = this.#issue(share, 'pair');
    const expires = Math.min(now + 120_000, share.expires);
    share.pending.set(issued.key, { expires, deviceId });
    return { pairToken: issued.token, expiresAt: iso(expires) };
  }

  cancelPair(token: string, pairToken: string) {
    const { share, deviceId } = this.#authorize(token, 'manage', 'device');
    const key = digest(pairToken);
    const pending = share.pending.get(key);
    if (pending && pending.deviceId === deviceId) this.#remove(share, key);
  }

  claim(token: string, name: string): DeviceSession {
    const { share, key } = this.#authorize(token, 'pair');
    const source = share.pending.get(key)!.deviceId;
    this.#remove(share, key);
    if (source) this.#detach(share, source);
    if (share.devices.size >= 4) throw new ApiError(409, 'device_limit');
    const id = randomUUID();
    const control = this.#issue(share, 'device', id);
    const upload = this.#issue(share, 'upload', id);
    share.devices.set(id, { id, name, controlKey: control.key, uploadKey: upload.key });
    return { ...this.#status(share), deviceToken: control.token, uploadToken: upload.token };
  }

  #detach(share: Share, id: string) {
    const device = share.devices.get(id);
    if (!device) throw new ApiError(404, 'device_not_found');
    for (const [key, pending] of share.pending) {
      if (pending.deviceId === id) this.#remove(share, key);
    }
    this.#remove(share, device.controlKey);
    this.#remove(share, device.uploadKey);
    share.devices.delete(id);
  }

  detach(token: string, id: string) {
    this.#detach(this.#authorize(token, 'manage').share, id);
  }

  upload(token: string, sample: Sample) {
    const { share, now } = this.#authorize(token, 'upload');
    const time = Date.parse(sample.sampledAt);
    if (
      !Number.isFinite(time) ||
      time < share.created ||
      time > now + 30_000 ||
      time >= share.expires
    ) {
      throw new ApiError(422, 'invalid_sample_time');
    }
    if (share.samples[0] && time <= Date.parse(share.samples[0].sampledAt)) {
      throw new ApiError(409, 'stale_sample');
    }
    this.#totalUploads++;
    share.samples.unshift({ ...sample, sampledAt: iso(time) });
    share.samples.splice(share.historyEnabled ? 5 : 1);
  }

  scope(token: string): Scope {
    const { share, key } = this.#authorize(token, 'read');
    return share.grants.get(key)!.scope;
  }

  read(token: string, recent = false) {
    const { share, key, now } = this.#authorize(token, 'read');
    if (recent && (!share.historyEnabled || share.grants.get(key)!.scope !== 'recent'))
      throw forbidden();
    this.#totalReads++;
    const records: PositionRecord[] = share.samples.slice(0, recent ? 5 : 1).map((s) => ({
      ...s,
      ageSeconds: Math.max(0, Math.floor((now - Date.parse(s.sampledAt)) / 1000)),
    }));
    const result = recent ? { locations: records } : { location: records[0] ?? null };
    return records.length ? result : { ...result, message: '暂无位置数据' };
  }

  pauseCreation(paused: boolean) {
    this.#paused = paused;
  }

  disconnect(id: string) {
    const share = this.#shares.get(id);
    if (!share) throw new ApiError(404, 'session_not_found');
    this.#destroy(share);
  }

  disconnectAll(revision: string) {
    // A new session must not be terminated by an old confirmation or retry.
    if (revision !== this.#revision) throw new ApiError(409, 'sessions_changed');
    const count = this.size;
    for (const share of this.#shares.values()) this.#destroy(share);
    return count;
  }

  overview(requestedPage: number): Overview {
    this.sweep();
    const now = this.#now();
    const limit = 20;
    const pages = Math.max(1, Math.ceil(this.size / limit));
    const page = Math.min(requestedPage, pages);
    const start = (page - 1) * limit;
    let i = 0,
      reporting = 0,
      grants = 0,
      devices = 0;
    const sessions: SessionInfo[] = [];
    for (const s of this.#shares.values()) {
      const lastSampledAt = s.samples[0]?.sampledAt ?? null;
      if (lastSampledAt && now - Date.parse(lastSampledAt) < 300_000) reporting++;
      grants += s.grants.size;
      devices += s.devices.size;
      // Explicit allowlist. Never serialize the share, user-supplied labels or samples.
      if (i >= start && i < start + limit)
        sessions.push({
          id: s.id,
          createdAt: iso(s.created),
          expiresAt: iso(s.expires),
          lastSampledAt,
          grantCount: s.grants.size,
          deviceCount: s.devices.size,
        });
      i++;
    }
    return {
      active: this.size,
      reporting,
      grants,
      devices,
      capacity: this.#capacity,
      paused: this.#paused,
      revision: this.#revision,
      now: iso(now),
      totalCreated: this.#totalCreated,
      totalUploads: this.#totalUploads,
      totalReads: this.#totalReads,
      page,
      pages,
      sessions,
    };
  }
}
