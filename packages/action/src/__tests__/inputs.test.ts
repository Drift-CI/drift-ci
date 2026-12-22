import { describe, expect, it } from 'vitest';

import { parseMaxUnscored, parseThreshold } from '../inputs.js';

describe('parseThreshold', () => {
  it.each([
    ['0.10', 0.1],
    ['0', 0],
    ['1', 1],
    [' 0.25 ', 0.25],
  ])('reads %j', (raw, expected) => {
    expect(parseThreshold(raw)).toBe(expected);
  });

  it.each(['', '  '])('treats %j as not given', (raw) => {
    expect(parseThreshold(raw)).toBeUndefined();
  });

  // Number.parseFloat accepted all of these, and each one switched the regression check off or changed it.
  it.each(['10%', '10', '1.01', '-0.1', 'abc', '0,1', '0.1 or so', 'NaN', 'Infinity'])('rejects %j', (raw) => {
    expect(() => parseThreshold(raw)).toThrow(`threshold must be a number from 0 to 1; got "${raw}"`);
  });
});

describe('parseMaxUnscored', () => {
  it.each([
    ['0', 0],
    ['3', 3],
    [' 2 ', 2],
  ])('reads %j', (raw, expected) => {
    expect(parseMaxUnscored(raw)).toBe(expected);
  });

  it.each(['', '  '])('treats %j as not given', (raw) => {
    expect(parseMaxUnscored(raw)).toBeUndefined();
  });

  it.each(['-1', '1.5', '10%', 'abc', '1e3', 'none'])('rejects %j', (raw) => {
    expect(() => parseMaxUnscored(raw)).toThrow(`max-unscored must be a whole number of 0 or more; got "${raw}"`);
  });
});
