export type Scope = 'latest' | 'recent';
export interface Grant {
  id: string;
  name: string;
  scope: Scope;
}

export interface Sample {
  latitude: number;
  longitude: number;
  coordinateSystem: 'WGS84';
  accuracyMeters: number;
  sampledAt: string;
}

export interface PositionRecord extends Sample {
  ageSeconds: number;
}

export interface ShareStatus {
  shareId: string;
  createdAt: string;
  expiresAt: string;
  historyEnabled: boolean;
  lastSampledAt: string | null;
  grants: Grant[];
  devices: { id: string; name: string }[];
}

export interface OwnerSession extends ShareStatus {
  manageToken: string;
  uploadToken: string;
}

export interface DeviceSession extends ShareStatus {
  deviceToken: string;
  uploadToken: string;
}

export interface Pairing {
  pairToken: string;
  expiresAt: string;
}
