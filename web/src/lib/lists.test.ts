import { describe, expect, it } from 'vitest';
import { listsKey, readLists, writeLists } from './lists';
import type { WledInfo } from './wled/types';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const info = (fw: string, fxcount = 2) => ({ ver: '16.0.1', vid: 1, release: 'PERKUNO_SLWF03', name: 'A', leds: { count: 40 }, perkuno: { fw }, fxcount, palcount: 1 }) as unknown as WledInfo;
const lists = (fw: string) => ({ key: listsKey(info(fw)), effects: ['Solid', 'Blink'], palettes: ['Default'], fxdata: ['', 'x'] });

describe('remembered effect lists', () => {
  it('are found again for the same build only', () => {
    const st = mem();
    expect(writeLists(st, lists('0.8.0'), info('0.8.0'))).toBe(true);
    expect(readLists(st).find((l) => l.key === listsKey(info('0.8.0')))?.effects).toEqual(['Solid', 'Blink']);
    expect(readLists(st).find((l) => l.key === listsKey(info('0.8.1')))).toBeUndefined();
  });
  it('a shortened answer is not remembered', () => {
    const st = mem();
    expect(writeLists(st, { ...lists('0.8.0'), fxdata: ['x'] }, info('0.8.0'))).toBe(false);
    expect(writeLists(st, lists('0.8.0'), info('0.8.0', 220))).toBe(false);
    expect(readLists(st)).toEqual([]);
  });
  it('keeps three builds, survives broken or blocked storage', () => {
    const st = mem();
    for (const v of ['1', '2', '3', '4']) writeLists(st, lists(v), info(v));
    expect(readLists(st).map((l) => l.key.split('|')[3])).toEqual(['4', '3', '2']);
    st.setItem('perkuno.lists', '{oops');
    expect(readLists(st)).toEqual([]);
    expect(readLists(undefined)).toEqual([]);
    expect(writeLists({ getItem: () => null, setItem: () => { throw new Error('full'); } }, lists('1'), info('1'))).toBe(false);
  });
});
