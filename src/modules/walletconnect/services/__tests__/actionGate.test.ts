import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { assertUserGesture, hasRecentUserGesture } from '../actionGate';

describe('actionGate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects when no recent user gesture occurred', () => {
    vi.advanceTimersByTime(15_000);
    expect(hasRecentUserGesture()).toBe(false);
    expect(() => assertUserGesture()).toThrow('GESTURE_REQUIRED');
  });

  it('allows actions within 10s of a pointerdown event', () => {
    window.dispatchEvent(new Event('pointerdown'));
    expect(hasRecentUserGesture()).toBe(true);
    expect(() => assertUserGesture()).not.toThrow();

    vi.advanceTimersByTime(9_999);
    expect(hasRecentUserGesture()).toBe(true);

    vi.advanceTimersByTime(2);
    expect(hasRecentUserGesture()).toBe(false);
  });

  it('allows actions within 10s of a keydown event', () => {
    window.dispatchEvent(new Event('keydown'));
    expect(hasRecentUserGesture()).toBe(true);
    expect(() => assertUserGesture()).not.toThrow();
  });
});
