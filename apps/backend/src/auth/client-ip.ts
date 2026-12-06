import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** Comma-separated IPs, CIDRs, hostnames, or the token "loopback". Empty = trust no proxy. */
export const TRUST_PROXY_ENV = 'TRUST_PROXY';

const HOST_CACHE_MS = 30_000;
const HOST_CACHE_FAILURE_MS = 5_000;

const hostCache = new Map<string, { ips: Set<string>; expires: number }>();

export interface ClientIpRequest {
  socket?: { remoteAddress?: string };
  headers?: { 'x-forwarded-for'?: string | string[] | undefined; [name: string]: unknown };
}

export interface ClientIpOptions {
  trustedProxies?: readonly string[];
  resolveHost?: (host: string) => Promise<ReadonlySet<string>>;
}

export function parseTrustProxyEnv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function configuredTrustProxy(): string[] {
  return parseTrustProxyEnv(process.env[TRUST_PROXY_ENV]);
}

/** Drops an IPv6 zone id and the :ffff: prefix of a mapped IPv4 address. */
export function normalizeIp(address: string | undefined): string | undefined {
  if (!address) return undefined;
  const bare = address.split('%')[0] ?? address;
  if (bare.startsWith('::ffff:')) {
    const mapped = bare.slice('::ffff:'.length);
    if (isIP(mapped) === 4) return mapped;
  }
  return bare;
}

/**
 * The address the trusted hop appended: the right-most X-Forwarded-For entry.
 * Earlier entries may have been chosen by the client and are ignored.
 */
export function forwardedClientIp(xff: string | string[] | undefined): string | undefined {
  if (!xff) return undefined;
  const value = Array.isArray(xff) ? xff.join(',') : xff;
  const parts = value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) return undefined;
  return normalizeIp(parts[parts.length - 1]);
}

/**
 * Client address for the login rate-limit key. X-Forwarded-For is used only when the
 * immediate peer is a configured trusted proxy; a direct client cannot pick the key
 * by sending that header.
 */
export async function getClientIp(
  req: ClientIpRequest,
  options: ClientIpOptions = {},
): Promise<string | undefined> {
  const remote = normalizeIp(req.socket?.remoteAddress);
  const trusted = options.trustedProxies ?? configuredTrustProxy();
  if (remote && (await isTrustedProxyAddress(remote, trusted, options.resolveHost))) {
    return forwardedClientIp(req.headers?.['x-forwarded-for']) ?? remote;
  }
  return remote;
}

/** For tests: forget resolved hostnames. */
export function clearTrustProxyHostCache(): void {
  hostCache.clear();
}

export async function isTrustedProxyAddress(
  remote: string,
  trustedProxies: readonly string[],
  resolveHost: (host: string) => Promise<ReadonlySet<string>> = resolveTrustProxyHost,
): Promise<boolean> {
  const ip = normalizeIp(remote);
  if (!ip) return false;

  for (const entry of trustedProxies) {
    if (entry === 'loopback') {
      if (isLoopback(ip)) return true;
      continue;
    }
    if (entry.includes('/') || isIP(entry)) {
      if (matchIpOrCidr(ip, entry)) return true;
      continue;
    }
    const resolved = await resolveHost(entry);
    if ([...resolved].some((address) => normalizeIp(address) === ip)) return true;
  }
  return false;
}

async function resolveTrustProxyHost(host: string): Promise<ReadonlySet<string>> {
  const now = Date.now();
  const cached = hostCache.get(host);
  if (cached && cached.expires > now) return cached.ips;

  try {
    const results = await lookup(host, { all: true });
    const ips = new Set(
      results
        .map((result) => normalizeIp(result.address))
        .filter((address): address is string => address !== undefined),
    );
    hostCache.set(host, { ips, expires: now + HOST_CACHE_MS });
    return ips;
  } catch {
    if (cached) return cached.ips;
    hostCache.set(host, { ips: new Set(), expires: now + HOST_CACHE_FAILURE_MS });
    return new Set();
  }
}

function isLoopback(ip: string): boolean {
  if (ip === '::1') return true;
  const parts = ip.split('.');
  return (
    parts.length === 4 &&
    parts[0] === '127' &&
    parts.every((part) => {
      const value = Number(part);
      return Number.isInteger(value) && value >= 0 && value <= 255;
    })
  );
}

function matchIpOrCidr(ip: string, spec: string): boolean {
  const slash = spec.indexOf('/');
  if (slash === -1) return normalizeIp(spec) === ip;

  const base = spec.slice(0, slash);
  const bits = Number(spec.slice(slash + 1));
  const ipInt = ipv4ToInt(ip);
  const baseInt = ipv4ToInt(normalizeIp(base) ?? base);
  if (
    ipInt === undefined ||
    baseInt === undefined ||
    !Number.isInteger(bits) ||
    bits < 0 ||
    bits > 32
  ) {
    return false;
  }
  const mask = bits === 0 ? 0 : (0xffff_ffff << (32 - bits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function ipv4ToInt(ip: string): number | undefined {
  const parts = ip.split('.');
  if (parts.length !== 4) return undefined;
  let value = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return undefined;
    value = (value << 8) + octet;
  }
  return value >>> 0;
}
