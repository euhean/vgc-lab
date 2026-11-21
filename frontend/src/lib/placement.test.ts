import { describe, expect, it } from 'vitest';
import { placeCard } from './placement';

const view = { width: 1000, height: 800 };
const card = { width: 400, height: 300 };

describe('hover card placement', () => {
  it('goes below the trigger when there is room', () => {
    expect(placeCard({ top: 100, bottom: 130, left: 50 }, card, view)).toMatchObject({ top: 136, left: 50 });
  });

  it('goes above the trigger near the bottom of the window', () => {
    expect(placeCard({ top: 600, bottom: 630, left: 50 }, card, view).top).toBe(600 - 6 - 300);
  });

  it('stays inside the window when it fits on neither side', () => {
    const tall = { width: 400, height: 700 };
    const { top } = placeCard({ top: 350, bottom: 380, left: 50 }, tall, view);
    expect(top).toBe(800 - 8 - 700);
    expect(top + tall.height).toBeLessThanOrEqual(view.height);
  });

  it('shifts left instead of running off the right edge', () => {
    expect(placeCard({ top: 100, bottom: 130, left: 900 }, card, view).left).toBe(1000 - 8 - 400);
  });
});
