// Transparent text layer over a page image (src/components/TextLayer.svelte):
// the text of each transcription block is laid out inside its box so that it
// can be selected, copied and found with the find-in-page of the browser.
// The boxes are per paragraph, without line positions: the text is fitted to
// fill its box, it cannot match the glyphs of the page.

export const TEXT_FIT = {
  // Average advance of a character, in em, for a sans-serif font. Only a
  // first guess, refined by measuring in the browser.
  charWidth: 0.5,
  // Line height of the measured text, relative to the font size. The final
  // line height spreads the lines over the height of the box.
  lineHeight: 1.2,
} as const;

export interface TextFit {
  // Same unit as the size of the box
  fontSize: number;
  lineHeight: number;
  // Lines of text, wrapped lines included
  lines: number;
}

// Number of lines taken by `text` in a box `width` wide, with characters
// `charAdvance` wide, wrapped at spaces (a word longer than a line is broken
// anywhere, like overflow-wrap: anywhere). Each `\n` starts a new line.
export function wrappedLines(text: string, width: number, charAdvance: number) {
  const capacity = Math.max(1, Math.floor(width / charAdvance));
  let lines = 0;
  for (const hardLine of text.split("\n")) {
    let used = 0;
    let count = 1;
    for (const word of hardLine.split(/\s+/).filter(Boolean)) {
      const needed = used === 0 ? word.length : used + 1 + word.length;
      if (needed <= capacity) {
        used = needed;
        continue;
      }
      if (used > 0) count++;
      // Pieces of a word longer than a line
      count += Math.ceil(word.length / capacity) - 1;
      used = word.length % capacity || capacity;
    }
    lines += count;
  }
  return lines;
}

// Font size and line height for `text` to fill a box of `width` × `height`
// as closely as possible: the largest font for which the wrapped text fits,
// then lines spread over the whole height. Null for an empty box or text.
export function fitText(
  text: string,
  width: number,
  height: number,
  {
    charWidth,
    lineHeight,
  }: { charWidth: number; lineHeight: number } = TEXT_FIT,
): TextFit | null {
  if (!(width > 0) || !(height > 0) || !text.trim()) return null;
  const linesAt = (fontSize: number) =>
    wrappedLines(text, width, fontSize * charWidth);
  // The height taken by the text, lines × font × lineHeight, grows with the
  // font: look for the largest font whose text fits in the height
  const fits = (fontSize: number) =>
    linesAt(fontSize) * fontSize * lineHeight <= height;
  let high = height / (text.split("\n").length * lineHeight);
  let low = 0;
  if (fits(high)) {
    low = high;
  } else {
    for (let step = 0; step < 40; step++) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
  }
  const lines = linesAt(low);
  // The lines are spread over the whole height
  return { fontSize: low, lineHeight: height / lines, lines };
}

// Position in the text of the blocks of a layer: `offset` characters into
// the text of block `block`
export interface TextPoint {
  block: number;
  offset: number;
}

function comparePoints(a: TextPoint, b: TextPoint) {
  return a.block - b.block || a.offset - b.offset;
}

// Text between two points of `texts` (in either order): the selected part
// of each block, in reading order, separated by blank lines like the
// transcription. Blocks with nothing selected are left out.
export function selectedText(texts: string[], a: TextPoint, b: TextPoint) {
  const [start, end] = comparePoints(a, b) <= 0 ? [a, b] : [b, a];
  const parts: string[] = [];
  for (let block = Math.max(start.block, 0); block <= end.block; block++) {
    const text = texts[block];
    if (text === undefined) break;
    const from = block === start.block ? start.offset : 0;
    const to = block === end.block ? end.offset : text.length;
    const part = text.slice(Math.max(from, 0), Math.max(to, 0));
    if (part.trim()) parts.push(part);
  }
  return parts.join("\n\n");
}

// Whether the text layer is shown, stored as "on" or "off". Off unless
// asked for, see the README.
export const DEFAULT_TEXT_LAYER = false;

export function parseTextLayer(value: string | null) {
  if (value === "on") return true;
  if (value === "off") return false;
  return DEFAULT_TEXT_LAYER;
}
