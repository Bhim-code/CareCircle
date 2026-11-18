import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { KEYBOARD_GAP, keyboardOverlap, scrollToReveal } from '../src/application/keyboardSpace';

describe('keyboardOverlap', () => {
  it('is how far the keyboard reaches over the page', () => {
    // Page ends at the bottom of an 800-point screen; the keyboard starts at 500.
    assert.equal(keyboardOverlap(800, 500), 300);
  });

  it('is 0 when the system already moved the page above the keyboard', () => {
    assert.equal(keyboardOverlap(500, 500), 0);
    assert.equal(keyboardOverlap(480, 500), 0);
  });

  it('is 0 for unknown sizes', () => {
    assert.equal(keyboardOverlap(Number.NaN, 500), 0);
    assert.equal(keyboardOverlap(800, Number.POSITIVE_INFINITY), 0);
  });

  it('rounds to whole points', () => {
    assert.equal(keyboardOverlap(800.4, 500), 300);
  });
});

describe('scrollToReveal', () => {
  it('scrolls a hidden field up to just above the keyboard', () => {
    // Field ends at 640, keyboard top at 500: move 140 plus the gap.
    assert.equal(scrollToReveal(640, 500), 140 + KEYBOARD_GAP);
  });

  it('does not scroll a field that can already be seen', () => {
    assert.equal(scrollToReveal(300, 500), 0);
    assert.equal(scrollToReveal(500 - KEYBOARD_GAP, 500), 0);
  });

  it('scrolls when the field sits inside the gap', () => {
    assert.equal(scrollToReveal(495, 500), 11);
  });

  it('takes a custom gap', () => {
    assert.equal(scrollToReveal(510, 500, 0), 10);
  });

  it('is 0 for unknown sizes', () => {
    assert.equal(scrollToReveal(Number.NaN, 500), 0);
  });
});
