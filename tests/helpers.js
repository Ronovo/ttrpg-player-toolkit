import { act } from '@testing-library/react';
import { vi } from 'vitest';

// Makes crypto.getRandomValues hand out these numbers in turn, then zeros.
export function randomValues(...values) {
  const queue = [...values];
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((buffer) => {
    buffer[0] = queue.length ? queue.shift() : 0;
    return buffer;
  });
}

// Lets React take in what a promise that has already resolved set off.
export const settle = () => act(() => Promise.resolve());
