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

export interface ProviderAdapter {
  provider: string;
  url: string;
  requiredBaseUrl?: string;
  headers?(apiKey: string): Record<string, string>;
  parse(body: unknown): Omit<ProviderQuota, "provider"> | undefined;
}
