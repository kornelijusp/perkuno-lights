import { afterEach, describe, expect, it, vi } from 'vitest';
import { throttle } from './throttle';
import { pickLang } from './i18n';

afterEach(() => vi.useRealTimers());

describe('throttle', () => {
  it('sends the first value at once and always the last one', () => {
    vi.useFakeTimers();
    const out: number[] = [];
    const f = throttle((v: number) => out.push(v), 100);
    f(1);
    f(2);
    f(3);
    expect(out).toEqual([1]);
    vi.advanceTimersByTime(100);
    expect(out).toEqual([1, 3]);
    f(4);
    f.flush();
    expect(out).toEqual([1, 3, 4]);
    vi.advanceTimersByTime(500);
    expect(out).toEqual([1, 3, 4]);
  });
});

describe('language', () => {
  it('Lithuanian when the device prefers it, English otherwise', () => {
    expect(pickLang(['lt-LT', 'en'])).toBe('lt');
    expect(pickLang(['de-DE', 'en-GB'])).toBe('en');
    expect(pickLang(['ru'])).toBe('en');
  });
});
