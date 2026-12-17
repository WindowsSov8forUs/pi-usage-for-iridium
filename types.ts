export interface QuotaPayload {
  providers: ProviderQuota[];
}

export interface ProviderQuota {
  provider: string;
  planType?: string;
  partial?: boolean;
  windows?: QuotaWindow[];
  balance?: Balance[];
  credits?: QuotaCredits;
}

export interface QuotaWindow {
  group: string;
  model?: string;
  percent: number;
  resetsAt?: number;
}

export interface Balance {
  currency: string;
  total: number;
  granted: number;
  toppedUp: number;
}

export interface QuotaCredits {
  remaining: number;
  currency?: string;
}

export type Quota = Omit<ProviderQuota, "provider">;

export type Get = (path: string, options?: { auth?: boolean }) => Promise<unknown>;

export interface ProviderAdapter {
  match(baseUrl: string): string | undefined;
  headers?(apiKey: string): Record<string, string>;
  read(get: Get, origin: string): Promise<Quota | undefined>;
}
