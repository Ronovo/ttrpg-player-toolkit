import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useStoredState, { useStoredJson } from '../src/hooks/useStoredState.js';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('useStoredState', () => {
  it('starts from the stored value, or the default when nothing is stored', () => {
    localStorage.setItem('kept', 'dark');
    expect(renderHook(() => useStoredState('kept', 'light')).result.current[0]).toBe('dark');
    expect(renderHook(() => useStoredState('new', 'light')).result.current[0]).toBe('light');
  });

  it('stores every change', () => {
    const { result } = renderHook(() => useStoredState('theme', 'light'));
    act(() => result.current[1]('dark'));
    expect(result.current[0]).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
  });

  it('uses the default for a stored value that is no longer allowed', () => {
    localStorage.setItem('theme', 'retired-theme');
    const { result } = renderHook(() => useStoredState('theme', 'light', ['light', 'dark']));
    expect(result.current[0]).toBe('light');
    act(() => result.current[1]('dark'));
    expect(result.current[0]).toBe('dark');
  });

  it('keeps working for the session when storage is full', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    const { result } = renderHook(() => useStoredState('notes', ''));
    act(() => result.current[1]('a long note'));
    expect(result.current[0]).toBe('a long note');
  });

  it('starts from the default when the browser blocks storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    expect(renderHook(() => useStoredState('theme', 'light')).result.current[0]).toBe('light');
  });
});

describe('useStoredJson', () => {
  const readList = (saved) => (Array.isArray(saved) ? saved : null);

  it('gives what `read` makes of the stored value, and null to it when nothing readable is stored', () => {
    localStorage.setItem('kept', '["a","b"]');
    localStorage.setItem('broken', '["a",');
    localStorage.setItem('other', '{"a":1}');
    const read = vi.fn(readList);
    expect(renderHook(() => useStoredJson('kept', read)).result.current[0]).toEqual(['a', 'b']);
    expect(renderHook(() => useStoredJson('broken', read)).result.current[0]).toBeNull();
    expect(renderHook(() => useStoredJson('new', read)).result.current[0]).toBeNull();
    expect(renderHook(() => useStoredJson('other', read)).result.current[0]).toBeNull();
    expect(read.mock.calls).toEqual([[['a', 'b']], [null], [null], [{ a: 1 }]]);
  });

  it('stores every change as JSON, and keeps the same value until the next change', () => {
    const { result, rerender } = renderHook(() => useStoredJson('list', readList));
    act(() => result.current[1](['a']));
    expect(localStorage.getItem('list')).toBe('["a"]');
    const [value, setValue] = result.current;
    expect(value).toEqual(['a']);
    rerender();
    expect(result.current[0]).toBe(value);
    expect(result.current[1]).toBe(setValue);
  });

  it('clears the value when set to null', () => {
    localStorage.setItem('list', '["a"]');
    const { result } = renderHook(() => useStoredJson('list', readList));
    act(() => result.current[1](null));
    expect(result.current[0]).toBeNull();
    expect(localStorage.getItem('list')).toBe('');
  });
});
