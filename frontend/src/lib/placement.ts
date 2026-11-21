/** Where to draw a hover card so it stays fully inside the window. */

export interface Rect {
  top: number;
  bottom: number;
  left: number;
}

interface Size {
  width: number;
  height: number;
}

/** Space between the card and its trigger, and between the card and the window's edges. */
const GAP = 6;
const MARGIN = 8;

/**
 * Below the trigger when the card fits there, otherwise above it. When it fits on neither side
 * it sits as low as the window allows, over the trigger if it must: showing every detail matters
 * more than keeping the trigger visible. Horizontally it starts at the trigger's left edge and
 * shifts left as far as needed to stay on screen.
 */
export function placeCard(anchor: Rect, card: Size, view: Size): { top: number; left: number; maxHeight: number } {
  const spaceBelow = view.height - anchor.bottom - GAP - MARGIN;
  const spaceAbove = anchor.top - GAP - MARGIN;
  let top: number;
  if (card.height <= spaceBelow) top = anchor.bottom + GAP;
  else if (card.height <= spaceAbove) top = anchor.top - GAP - card.height;
  else top = Math.max(MARGIN, view.height - MARGIN - card.height);
  const left = Math.max(MARGIN, Math.min(anchor.left, view.width - MARGIN - card.width));
  return { top, left, maxHeight: view.height - 2 * MARGIN };
}
