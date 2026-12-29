declare module '*probe.mjs' {
  export function isBlockedIp(ip: string): boolean;

  export interface ProbeDnsRecord {
    address: string;
    family?: number;
  }

  export interface ValidatedProbeTargetOk {
    ok: true;
    url: string;
    hostname: string;
    pinnedIp: string;
    family: number;
  }

  export interface ValidatedProbeTargetErr {
    ok: false;
    error: string;
  }

  export type ValidatedProbeTarget = ValidatedProbeTargetOk | ValidatedProbeTargetErr;

  export function validateProbeTarget(
    rawUrl: string,
    dnsLookup?: (hostname: string) => Promise<ProbeDnsRecord[]>,
  ): Promise<ValidatedProbeTarget>;

  export function createRateLimiter(options?: {
    max?: number;
    windowMs?: number;
    now?: () => number;
  }): {
    check(key?: string): { allowed: boolean; retryAfterSeconds: number };
  };

  export interface ProbeDeps {
    dnsLookup?: (hostname: string) => Promise<ProbeDnsRecord[]>;
    requestFn?: (
      target: ValidatedProbeTargetOk,
      method: string,
      timeoutMs: number,
    ) => Promise<{ status: number; location?: string }>;
    maxHops?: number;
    perHopTimeoutMs?: number;
    totalTimeoutMs?: number;
    now?: () => number;
  }

  export function probeUrlChain(
    rawUrl: string,
    deps?: ProbeDeps,
  ): Promise<import('../types').ProbeResult>;
}
