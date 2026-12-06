import {
  clearTrustProxyHostCache,
  forwardedClientIp,
  getClientIp,
  normalizeIp,
  parseTrustProxyEnv,
} from './client-ip';

afterEach(() => {
  clearTrustProxyHostCache();
});

function req(
  remote: string | undefined,
  xff?: string | string[],
): Parameters<typeof getClientIp>[0] {
  return {
    socket: { remoteAddress: remote },
    headers: xff === undefined ? {} : { 'x-forwarded-for': xff },
  };
}

describe('parseTrustProxyEnv', () => {
  it('treats a missing or empty value as no trusted proxies', () => {
    expect(parseTrustProxyEnv(undefined)).toEqual([]);
    expect(parseTrustProxyEnv('')).toEqual([]);
    expect(parseTrustProxyEnv('  ')).toEqual([]);
  });

  it('splits a comma-separated list and trims entries', () => {
    expect(parseTrustProxyEnv('web, 10.0.0.2, loopback')).toEqual(['web', '10.0.0.2', 'loopback']);
  });
});

describe('normalizeIp', () => {
  it('unwraps IPv4-mapped IPv6 addresses', () => {
    expect(normalizeIp('::ffff:10.0.0.2')).toBe('10.0.0.2');
  });
});

describe('forwardedClientIp', () => {
  it('uses the right-most entry, which the trusted hop appended', () => {
    expect(forwardedClientIp('203.0.113.9, 203.0.113.10')).toBe('203.0.113.10');
    expect(forwardedClientIp(['203.0.113.9', '203.0.113.10'])).toBe('203.0.113.10');
  });
});

describe('getClientIp', () => {
  it('uses the socket address and ignores X-Forwarded-For for a direct client', async () => {
    await expect(
      getClientIp(req('192.0.2.10', '203.0.113.1'), { trustedProxies: [] }),
    ).resolves.toBe('192.0.2.10');
    await expect(
      getClientIp(req('192.0.2.10', '203.0.113.1'), { trustedProxies: ['10.0.0.2'] }),
    ).resolves.toBe('192.0.2.10');
  });

  it('uses the forwarded client address when the peer is a trusted proxy', async () => {
    await expect(
      getClientIp(req('10.0.0.2', '203.0.113.10'), { trustedProxies: ['10.0.0.2'] }),
    ).resolves.toBe('203.0.113.10');
  });

  it('ignores a spoofed left-hand X-Forwarded-For entry on a trusted hop', async () => {
    await expect(
      getClientIp(req('10.0.0.2', '198.51.100.1, 203.0.113.10'), { trustedProxies: ['10.0.0.2'] }),
    ).resolves.toBe('203.0.113.10');
  });

  it('falls back to the proxy address when the trusted hop sent no X-Forwarded-For', async () => {
    await expect(getClientIp(req('10.0.0.2'), { trustedProxies: ['10.0.0.2'] })).resolves.toBe(
      '10.0.0.2',
    );
  });

  it('recognises an IPv4-mapped socket address of a trusted proxy', async () => {
    await expect(
      getClientIp(req('::ffff:10.0.0.2', '203.0.113.10'), { trustedProxies: ['10.0.0.2'] }),
    ).resolves.toBe('203.0.113.10');
  });

  it('trusts loopback peers when the loopback token is configured', async () => {
    await expect(
      getClientIp(req('127.0.0.1', '203.0.113.10'), { trustedProxies: ['loopback'] }),
    ).resolves.toBe('203.0.113.10');
    await expect(
      getClientIp(req('::1', '203.0.113.10'), { trustedProxies: ['loopback'] }),
    ).resolves.toBe('203.0.113.10');
  });

  it('matches a trusted IPv4 CIDR', async () => {
    await expect(
      getClientIp(req('10.0.0.8', '203.0.113.10'), { trustedProxies: ['10.0.0.0/24'] }),
    ).resolves.toBe('203.0.113.10');
    await expect(
      getClientIp(req('10.0.1.8', '203.0.113.10'), { trustedProxies: ['10.0.0.0/24'] }),
    ).resolves.toBe('10.0.1.8');
  });

  it('resolves a trusted proxy hostname', async () => {
    const resolveHost = jest.fn(async () => new Set(['10.0.0.2']));
    await expect(
      getClientIp(req('10.0.0.2', '203.0.113.10'), { trustedProxies: ['web'], resolveHost }),
    ).resolves.toBe('203.0.113.10');
    expect(resolveHost).toHaveBeenCalledWith('web');
  });
});
