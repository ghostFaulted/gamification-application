import {
  LOGIN_MAX_ATTEMPTS,
  LOGIN_WINDOW_MS,
  LoginRateLimiter,
  loginRateLimitKey,
} from './login-rate-limiter';

describe('loginRateLimitKey', () => {
  it('treats case and surrounding spaces of the login as the same bucket', () => {
    expect(loginRateLimitKey(' Student1 ', '10.0.0.1')).toBe(
      loginRateLimitKey('student1', '10.0.0.1'),
    );
  });

  it('separates different logins and different IPs', () => {
    const key = loginRateLimitKey('student1', '10.0.0.1');
    expect(loginRateLimitKey('student2', '10.0.0.1')).not.toBe(key);
    expect(loginRateLimitKey('student1', '10.0.0.2')).not.toBe(key);
  });

  it('does not fail without an IP', () => {
    expect(loginRateLimitKey('student1', undefined)).toBe('student1|unknown');
  });
});

describe('LoginRateLimiter', () => {
  const key = loginRateLimitKey('student1', '10.0.0.1');
  let limiter: LoginRateLimiter;

  beforeEach(() => {
    jest.useFakeTimers();
    limiter = new LoginRateLimiter();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const allowed = { allowed: true, reservationId: expect.any(Number) };

  function fail(count: number, target = key): void {
    for (let i = 0; i < count; i += 1) {
      expect(limiter.consume(target)).toEqual(allowed);
    }
  }

  it('allows 5 attempts per minute and blocks the 6th', () => {
    expect(LOGIN_MAX_ATTEMPTS).toBe(5);
    expect(LOGIN_WINDOW_MS).toBe(60_000);

    fail(5);

    expect(limiter.consume(key)).toEqual({ allowed: false, retryAfterSeconds: 60 });
  });

  it('locks for a full 60 s from the 5th attempt, even if earlier attempts are old', () => {
    fail(1);
    jest.advanceTimersByTime(50_000);
    fail(4);

    expect(limiter.consume(key)).toEqual({ allowed: false, retryAfterSeconds: 60 });

    jest.advanceTimersByTime(LOGIN_WINDOW_MS - 1);
    expect(limiter.consume(key)).toEqual({ allowed: false, retryAfterSeconds: 1 });

    jest.advanceTimersByTime(1);
    expect(limiter.consume(key)).toEqual(allowed);
  });

  it('allows attempts again once the window has passed', () => {
    fail(5);
    expect(limiter.consume(key).allowed).toBe(false);

    jest.advanceTimersByTime(LOGIN_WINDOW_MS);

    expect(limiter.consume(key)).toEqual(allowed);
  });

  it('keeps blocking while the window has not passed', () => {
    fail(5);

    jest.advanceTimersByTime(LOGIN_WINDOW_MS - 1);

    expect(limiter.consume(key)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it('does not extend the lockout with attempts that were refused', () => {
    fail(5);
    jest.advanceTimersByTime(30_000);
    expect(limiter.consume(key).allowed).toBe(false);

    jest.advanceTimersByTime(30_000);

    expect(limiter.consume(key)).toEqual(allowed);
  });

  it('does not free a slot when a refused attempt happens after the oldest would have expired', () => {
    fail(5);
    jest.advanceTimersByTime(50_000);
    expect(limiter.consume(key)).toEqual({ allowed: false, retryAfterSeconds: 10 });

    // Under a sliding window the first attempt would already have left, so this
    // consume would have been allowed. The lockout must still hold.
    expect(limiter.consume(key).allowed).toBe(false);
  });

  it('counts every key separately', () => {
    fail(5);

    expect(limiter.consume(loginRateLimitKey('student2', '10.0.0.1'))).toEqual(allowed);
    expect(limiter.consume(loginRateLimitKey('student1', '10.0.0.2'))).toEqual(allowed);
  });

  it('clears the counter of a key after a successful sign-in', () => {
    fail(4);
    limiter.reset(key);

    fail(5);
    expect(limiter.consume(key).allowed).toBe(false);
  });

  it('gives back only the reservation of the request that proved nothing', () => {
    const reserved = Array.from({ length: 5 }, () => limiter.consume(key));
    expect(reserved.every((decision) => decision.allowed)).toBe(true);
    const last = reserved[4];
    if (!last.allowed) throw new Error('expected a reservation');

    limiter.release(key, last.reservationId);

    expect(limiter.consume(key)).toEqual(allowed);
    expect(limiter.consume(key).allowed).toBe(false);
  });

  it('releases only its own reservation and leaves later ones in place', () => {
    const first = limiter.consume(key);
    const second = limiter.consume(key);
    if (!first.allowed || !second.allowed) throw new Error('expected reservations');

    limiter.release(key, first.reservationId);

    fail(4);
    expect(limiter.consume(key).allowed).toBe(false);
  });

  it('leaves the state unchanged when release runs after reset or expiry', () => {
    const beforeReset = limiter.consume(key);
    if (!beforeReset.allowed) throw new Error('expected a reservation');
    limiter.reset(key);
    limiter.release(key, beforeReset.reservationId);
    fail(5);
    expect(limiter.consume(key).allowed).toBe(false);

    limiter.reset(key);
    const beforeExpiry = limiter.consume(key);
    if (!beforeExpiry.allowed) throw new Error('expected a reservation');
    jest.advanceTimersByTime(LOGIN_WINDOW_MS);
    fail(1);
    limiter.release(key, beforeExpiry.reservationId);
    fail(4);
    expect(limiter.consume(key).allowed).toBe(false);
  });

  it('ignores release and reset for an unknown key', () => {
    expect(() => {
      limiter.release('unknown|ip', 1);
      limiter.reset('unknown|ip');
    }).not.toThrow();
  });

  it('drops expired keys so the maps do not grow without bound', () => {
    const oldKey = loginRateLimitKey('old-user', '10.0.0.9');
    fail(5, oldKey);
    jest.advanceTimersByTime(LOGIN_WINDOW_MS * 2);

    limiter.consume(key);

    const internal = limiter as unknown as {
      attempts: Map<string, Array<{ id: number; at: number }>>;
      lockedUntil: Map<string, number>;
    };
    expect([...internal.attempts.keys()]).toEqual([key]);
    expect([...internal.lockedUntil.keys()]).toEqual([]);
  });
});
