// The [x, y] direction each arrow key moves something in.
export const KEY_MOVES = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function clamp(value, low, high) {
  return Math.min(Math.max(value, low), high);
}
