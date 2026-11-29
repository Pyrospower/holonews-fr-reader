// Bottom of the bars that stick to the top of the window, in viewport
// coordinates: the site header, and the reader's search in the continuous
// scroll (marked with data-reader-sticky). Content above it is hidden.
export function stickyTop() {
  let top = 0;
  for (const bar of document.querySelectorAll("header, [data-reader-sticky]")) {
    top = Math.max(top, bar.getBoundingClientRect().bottom);
  }
  return top;
}

// Heights of the site header and of the reader's sticky bars once they stick
// (where stickyTop ends up after scrolling down)
export function stickyHeights() {
  const header = document.querySelector("header")?.offsetHeight ?? 0;
  let bars = 0;
  for (const bar of document.querySelectorAll<HTMLElement>(
    "[data-reader-sticky]",
  )) {
    bars += bar.offsetHeight;
  }
  return { header, top: header + bars };
}
