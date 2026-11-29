// Horizontal swipe on touch screens to change page in the reader
// (src/components/IssueViewer.svelte). The gesture is only observed: no
// default is ever prevented, so vertical scrolling, text selection and pinch
// zoom keep working as usual.

export type SwipeDirection = "next" | "previous";

export const SWIPE = {
  // Horizontal distance, in CSS pixels, for a gesture to count as a swipe
  minDistance: 60,
  // The horizontal movement must clearly dominate: a mostly vertical
  // gesture is a scroll
  ratio: 2,
  // A slow drag is more likely a selection or a hesitation than a swipe
  maxDuration: 800,
  // Gestures starting this close to the edge of the screen belong to the
  // system (back and forward navigation in mobile browsers)
  edge: 24,
} as const;

export interface SwipeGesture {
  dx: number;
  dy: number;
  // In milliseconds
  duration: number;
}

// Page change asked for by a finished one-finger gesture, null when the
// gesture is not a horizontal swipe. Swiping to the left shows the next page,
// like turning the page of a book.
export function swipeDirection({
  dx,
  dy,
  duration,
}: SwipeGesture): SwipeDirection | null {
  if (duration > SWIPE.maxDuration) return null;
  if (Math.abs(dx) < SWIPE.minDistance) return null;
  if (Math.abs(dx) < Math.abs(dy) * SWIPE.ratio) return null;
  return dx < 0 ? "next" : "previous";
}

// Whether a gesture starting at `x` starts on an edge of a screen of
// `width` pixels
export function startsOnScreenEdge(x: number, width: number) {
  return x < SWIPE.edge || x > width - SWIPE.edge;
}

// Whether `target` is inside an element that scrolls horizontally (up to
// `root`, excluded), whose own horizontal scroll must win over the swipe
function inHorizontalScroller(target: EventTarget | null, root: Element) {
  let node = target instanceof Element ? target : null;
  while (node && node !== root) {
    if (node.scrollWidth > node.clientWidth) {
      const { overflowX } = getComputedStyle(node);
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
    node = node.parentElement;
  }
  return false;
}

// Svelte attachment calling `onswipe` when a horizontal swipe ends on the
// element. Ignored: gestures with several fingers (pinch zoom), while the
// page is zoomed in (the finger pans the zoomed page), on a horizontal
// scroller, from the edge of the screen, and when they leave text selected.
export function swipe(onswipe: (direction: SwipeDirection) => void) {
  return (node: HTMLElement) => {
    let start: { x: number; y: number; time: number } | null = null;

    function onTouchStart(event: TouchEvent) {
      const touch = event.touches[0];
      const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
      if (
        event.touches.length !== 1 ||
        !touch ||
        zoomed ||
        startsOnScreenEdge(touch.clientX, window.innerWidth) ||
        inHorizontalScroller(event.target, node)
      ) {
        start = null;
        return;
      }
      start = { x: touch.clientX, y: touch.clientY, time: event.timeStamp };
    }

    function onTouchMove(event: TouchEvent) {
      // A second finger turns the gesture into a pinch
      if (event.touches.length > 1) start = null;
    }

    function onTouchEnd(event: TouchEvent) {
      const touch = event.changedTouches[0];
      const from = start;
      start = null;
      if (!from || !touch || event.touches.length > 0) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      const direction = swipeDirection({
        dx: touch.clientX - from.x,
        dy: touch.clientY - from.y,
        duration: event.timeStamp - from.time,
      });
      if (direction) onswipe(direction);
    }

    function onTouchCancel() {
      // The browser took over the gesture (scroll, zoom)
      start = null;
    }

    const options = { passive: true };
    node.addEventListener("touchstart", onTouchStart, options);
    node.addEventListener("touchmove", onTouchMove, options);
    node.addEventListener("touchend", onTouchEnd, options);
    node.addEventListener("touchcancel", onTouchCancel, options);
    return () => {
      node.removeEventListener("touchstart", onTouchStart);
      node.removeEventListener("touchmove", onTouchMove);
      node.removeEventListener("touchend", onTouchEnd);
      node.removeEventListener("touchcancel", onTouchCancel);
    };
  };
}
