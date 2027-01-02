// Stands in for src/dice3d/table.js wherever a component loads it (see vitest.config.js), since jsdom has no WebGL.
// tests/table.test.js checks that it has the real module's exports.
import { vi } from 'vitest';

export const prepare = vi.fn();
export const roll = vi.fn();
export const mountMat = vi.fn();
export const setMat = vi.fn();
export const setTower = vi.fn();
