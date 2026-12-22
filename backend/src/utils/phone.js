/**
 * Normalizes a valid 10-digit Indian mobile number to E.164 (+91XXXXXXXXXX).
 * Returns null if invalid.
 */
export const normalizeIndianPhone = (rawPhone) => {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  let tenDigit = "";
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    tenDigit = digits;
  } else if (
    digits.length === 12 &&
    digits.startsWith("91") &&
    /^[6-9]\d{9}$/.test(digits.slice(2))
  ) {
    tenDigit = digits.slice(2);
  } else if (
    digits.length === 11 &&
    digits.startsWith("0") &&
    /^[6-9]\d{9}$/.test(digits.slice(1))
  ) {
    tenDigit = digits.slice(1);
  }
  if (!tenDigit) return null;
  return `+91${tenDigit}`;
};
