import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { placeCard, type Rect } from '../lib/placement';

/** Hides the card on screen, so only one shows at a time (hovering one field while another has focus). */
let hideShown: (() => void) | null = null;

/**
 * Shows `card` next to `children` while the pointer is over them or they have focus.
 *
 * The card is drawn in a portal on top of the page with fixed positioning, so no scrolling
 * container or modal can clip it, and it is placed where it fits in the window (see placeCard).
 * It ignores the pointer, so it never covers its own trigger and flickers.
 */
export default function HoverCard({ card, children, className = '' }: { card: ReactNode; children: ReactNode; className?: string }) {
  const trigger = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<Rect | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number; maxHeight: number } | null>(null);

  const hide = () => {
    setAnchor(null);
    setPosition(null);
  };
  const show = () => {
    hideShown?.();
    hideShown = hide;
    setAnchor(trigger.current!.getBoundingClientRect());
  };

  // Measure the card once it is rendered, then place it.
  useLayoutEffect(() => {
    if (!anchor || !box.current) return;
    const { width, height } = box.current.getBoundingClientRect();
    setPosition(placeCard(anchor, { width, height }, { width: window.innerWidth, height: window.innerHeight }));
  }, [anchor]);

  return (
    <div ref={trigger} className={className} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {anchor && card && createPortal(
        <div
          ref={box}
          className="hover-card"
          role="tooltip"
          style={position
            ? { top: position.top, left: position.left, maxHeight: position.maxHeight }
            : { top: 0, left: 0, visibility: 'hidden' }}
        >
          {card}
        </div>,
        document.body,
      )}
    </div>
  );
}
