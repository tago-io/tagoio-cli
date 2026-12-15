import { InvalidArgumentError } from "commander";

/**
 * @description Reads a whole number typed by the user, or returns NaN. Digits
 * only: `Number()` alone would also read "0x10" as 16, "1e2" as 100 and " 2 "
 * as 2.
 */
function parseWholeNumber(text: string): number {
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

/**
 * Commander option parser for --amount and --page. `--amount 0` would fall back
 * to the SDK's default of 20, so only positive integers pass.
 * `InvalidArgumentError` makes commander exit 1; a thrown string prints the
 * message and still exits 0.
 */
function handlePositiveInteger(value: string, _previous: unknown): number {
  const amount = parseWholeNumber(value);
  if (!(amount >= 1)) {
    throw new InvalidArgumentError(`${value} is not a positive integer`);
  }
  return amount;
}

export { handlePositiveInteger, parseWholeNumber };
