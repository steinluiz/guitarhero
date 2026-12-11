import type { NoteState } from "@gh/engine";

// TypeScript cannot narrow a bounded indexed read. Keep dense chart and pool
// invariants checked even when data originates outside the type system.
export function itemAt<T>(items: ArrayLike<T>, index: number): T {
  const item = items[index];
  if (item === undefined)
    throw new RangeError(`Missing item at index ${index}`);
  return item;
}

export const COLORS = [
  0x22c55e, 0xef4444, 0xfacc15, 0x3b82f6, 0xf97316,
] as const;
export const POWER = 0x67e8f9;
export const laneX = (lane: number) => -0.8 + lane * 0.4;
export const depthScale = (z: number) => 1 / (1 + z * 2.4);

export class Projection {
  cx = 0;
  strikeY = 0;
  halfW = 0;
  private rise = 0;

  resize(width: number, height: number) {
    this.cx = width / 2;
    this.strikeY = height * 0.86;
    this.halfW = Math.min(width * 0.3, height * 0.42);
    this.rise = (height * 0.8) / (1 - depthScale(1));
  }

  x(scale: number, lane: number) {
    return this.cx + lane * this.halfW * scale;
  }

  y(scale: number) {
    return this.strikeY - this.rise * (1 - scale);
  }
}

// First onset >= time. Works for backwards seeks and equal-time chords.
export function lowerBound(
  rows: readonly { readonly t: number }[],
  time: number,
) {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (itemAt(rows, mid).t < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function visibleGem(note: Readonly<NoteState>, z: number) {
  return note.status !== "hit" && z >= -0.12 && z <= 1;
}

// Reserve on chart/speed changes. Half-open sweep includes both edges and
// every note of a chord, even when a custom chart is unusually dense.
export function windowCapacity(
  rows: readonly { readonly t: number }[],
  span: number,
) {
  let first = 0;
  let largest = 0;
  for (let i = 0; i < rows.length; i++) {
    const cutoff = itemAt(rows, i).t - span;
    while (first < i && itemAt(rows, first).t < cutoff) first++;
    largest = Math.max(largest, i - first + 1);
  }
  return largest;
}

export class DisplayPool<T extends { visible: boolean }> {
  readonly items: T[] = [];
  private used = 0;
  private previous = 0;
  private readonly make: () => T;

  constructor(make: () => T) {
    this.make = make;
  }
  reserve(count: number) {
    while (this.items.length < count) {
      const item = this.make();
      item.visible = false;
      this.items.push(item);
    }
  }
  take() {
    const item = itemAt(this.items, this.used++);
    item.visible = true;
    return item;
  }
  finish() {
    for (let i = this.used; i < this.previous; i++)
      itemAt(this.items, i).visible = false;
    this.previous = this.used;
    this.used = 0;
  }
}
