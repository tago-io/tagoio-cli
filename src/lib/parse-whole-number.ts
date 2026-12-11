/**
 * @description Reads a whole number typed by the user, or returns NaN. Digits
 * only: `Number()` alone would also read "0x10" as 16, "1e2" as 100 and " 2 "
 * as 2.
 */
function parseWholeNumber(text: string): number {
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

export { parseWholeNumber };
