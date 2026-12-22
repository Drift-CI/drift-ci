/**
 * Parsers for the Action's numeric inputs. An empty input means "not given". Anything invalid
 * throws, because falling back to a default would quietly switch a check off.
 */
export function parseThreshold(raw: string): number | undefined {
  const value = raw.trim();
  if (value === '') return undefined;
  const n = Number(value);
  // Number reads 0x1 as 1, and parseFloat reads 10% as 10. They agree only on a decimal number.
  if (n !== Number.parseFloat(value) || n < 0 || n > 1) {
    throw new Error(`threshold must be a number from 0 to 1; got "${raw}"`);
  }
  return n;
}

export function parseMaxUnscored(raw: string): number | undefined {
  const value = raw.trim();
  if (value === '') return undefined;
  if (!/^\d+$/.test(value)) {
    throw new Error(`max-unscored must be a whole number of 0 or more; got "${raw}"`);
  }
  return Number(value);
}
