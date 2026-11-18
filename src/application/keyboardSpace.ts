/**
 * Keeping the field being typed in above the on-screen keyboard.
 *
 * On Android the app draws edge to edge, so the window does not shrink when the
 * keyboard opens: the keyboard simply covers the bottom of the screen. The page
 * makes room itself, by how much the keyboard covers it, and then scrolls the
 * field into view.
 */

/** Space kept between the field and the top of the keyboard. */
export const KEYBOARD_GAP = 16;

/**
 * How much of the page the keyboard covers, in points.
 * `pageBottom` is the bottom edge of the page on screen; `keyboardTop` is the
 * top edge of the keyboard. If the system already moved the page up, this is 0.
 */
export function keyboardOverlap(pageBottom: number, keyboardTop: number): number {
  if (!Number.isFinite(pageBottom) || !Number.isFinite(keyboardTop)) return 0;
  return Math.max(0, Math.round(pageBottom - keyboardTop));
}

/**
 * How far to scroll down so the field's bottom edge sits `gap` above the
 * visible bottom. 0 when the field can already be seen.
 */
export function scrollToReveal(fieldBottom: number, visibleBottom: number, gap: number = KEYBOARD_GAP): number {
  if (!Number.isFinite(fieldBottom) || !Number.isFinite(visibleBottom)) return 0;
  return Math.max(0, Math.ceil(fieldBottom + gap - visibleBottom));
}
