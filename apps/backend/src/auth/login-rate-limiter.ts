import { Injectable } from '@nestjs/common';

/** Failed sign-in attempts allowed per login + IP before a lockout starts (SCRUM-63). */
export const LOGIN_MAX_ATTEMPTS = 5;
/** How long the login + IP stays locked after the threshold is reached. */
export const LOGIN_WINDOW_MS = 60_000;

export type LoginReservation = { allowed: true; reservationId: number };
export type LoginAttemptDecision = LoginReservation | { allowed: false; retryAfterSeconds: number };

/**
 * Bucket key of one sign-in target: the login as the app and LDAP see it (trimmed, lower case,
 * so "Student1" and "student1 " share a bucket) plus the client IP. Another user, or the same
 * login from another address, has its own counter and is never blocked by these attempts.
 */
export function loginRateLimitKey(login: string, ip: string | undefined): string {
  return `${login.trim().toLowerCase()}|${ip ?? 'unknown'}`;
}

/**
 * In-memory limiter for POST /api/auth/login. After 5 counted attempts for a login + IP,
 * that key is locked for a fixed 60 s from the moment the threshold is reached, even if the
 * earlier attempts would already have left a sliding window. Attempts made during the lockout
 * are not recorded as new window slots, so they cannot free a place and they do not extend
 * the lock. State lives in the API process: enough for the single API container of this
 * project, lost on restart, not shared between several instances (that would need Redis,
 * which the architecture deliberately leaves out).
 *
 * An attempt is counted when it starts (`consume`) and forgiven when it succeeds (`reset`) or
 * ends without a verdict on the password (`release`, e.g. LDAP down). `release` takes the
 * reservation id returned by `consume` and removes only that attempt, so a later in-flight
 * request is not dropped by mistake. If `reset` or expiry already removed it, the state is
 * left unchanged. Counting up front means parallel requests cannot all slip through before
 * the first failure is recorded.
 */
@Injectable()
export class LoginRateLimiter {
  private readonly attempts = new Map<string, Array<{ id: number; at: number }>>();
  private readonly lockedUntil = new Map<string, number>();
  private nextReservationId = 1;
  private lastSweep = Date.now();

  consume(key: string): LoginAttemptDecision {
    const now = Date.now();
    this.sweep(now);

    const blocked = this.lockDecision(key, now);
    if (blocked) return blocked;

    const recent = this.recentAttempts(key, now);
    const reservationId = this.nextReservationId;
    this.nextReservationId += 1;
    recent.push({ id: reservationId, at: now });
    this.attempts.set(key, recent);

    if (recent.length >= LOGIN_MAX_ATTEMPTS) {
      this.lockedUntil.set(key, now + LOGIN_WINDOW_MS);
    }

    return { allowed: true, reservationId };
  }

  /** Forgets the attempts and lock of this key: a successful sign-in clears its own counter. */
  reset(key: string): void {
    this.attempts.delete(key);
    this.lockedUntil.delete(key);
  }

  /**
   * Gives back the reservation of this request, for attempts that proved nothing.
   * If that attempt had just started a lockout and no other reservation still holds
   * the threshold, the lock is lifted too. Unknown or already-cleared ids are ignored.
   */
  release(key: string, reservationId: number): void {
    const recent = this.attempts.get(key);
    if (!recent) return;
    const index = recent.findIndex((attempt) => attempt.id === reservationId);
    if (index === -1) return;
    recent.splice(index, 1);
    if (recent.length === 0) this.attempts.delete(key);
    if (recent.length < LOGIN_MAX_ATTEMPTS) this.lockedUntil.delete(key);
  }

  /** Forgets all counters (used by tests). */
  clear(): void {
    this.attempts.clear();
    this.lockedUntil.clear();
  }

  private lockDecision(key: string, now: number): LoginAttemptDecision | undefined {
    const until = this.lockedUntil.get(key);
    if (until === undefined) return undefined;
    if (now < until) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((until - now) / 1000)) };
    }

    this.lockedUntil.delete(key);
    this.attempts.delete(key);
    return undefined;
  }

  private recentAttempts(key: string, now: number): Array<{ id: number; at: number }> {
    return (this.attempts.get(key) ?? []).filter((attempt) => now - attempt.at < LOGIN_WINDOW_MS);
  }

  /** Drops expired entries at most once per window so random logins cannot grow the maps. */
  private sweep(now: number): void {
    if (now - this.lastSweep < LOGIN_WINDOW_MS) return;
    this.lastSweep = now;
    for (const [key, until] of this.lockedUntil) {
      if (now >= until) this.lockedUntil.delete(key);
    }
    for (const [key, times] of this.attempts) {
      if (this.lockedUntil.has(key)) continue;
      if (times.every((attempt) => now - attempt.at >= LOGIN_WINDOW_MS)) this.attempts.delete(key);
    }
  }
}
