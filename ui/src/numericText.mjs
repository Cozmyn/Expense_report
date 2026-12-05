// Validate plain numeric text; do not normalize commas or exponential notation.
// Decimal values remain strings until the existing domain-specific save logic.
import { compare, sub } from './decimal.mjs';
export const decimalTextPattern = '-?\\d+(?:\\.\\d+)?';
export const integerTextPattern = '-?\\d+';
const decimal = new RegExp('^(?:' + decimalTextPattern + ')$');
function scaled(value, digits) {
  const text = String(value);
  const negative = text.startsWith('-');
  const [whole,fraction=''] = text.replace(/^-/, '').split('.');
  return BigInt(whole + fraction.padEnd(digits,'0')) * (negative ? -1n : 1n);
}
export function numericTextError(value, { min, max, step = 1, required = false } = {}) {
  const text = String(value ?? '');
  if (!text) return required ? 'required' : null;
  if (text.length > 40 || !decimal.test(text)) return 'format';
  if (min != null && decimal.test(String(min)) && compare(text,String(min)) < 0) return 'min';
  if (max != null && decimal.test(String(max)) && compare(text,String(max)) > 0) return 'max';
  if (step !== 'any' && decimal.test(String(step)) && compare(String(step),'0') > 0) {
    const difference = sub(text,min != null && decimal.test(String(min)) ? String(min) : '0');
    const digits = Math.max((difference.split('.')[1] || '').length,(String(step).split('.')[1] || '').length);
    if (scaled(difference,digits) % scaled(step,digits) !== 0n) return 'step';
  }
  return null;
}
