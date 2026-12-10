import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Tailwind v4 treats the prefix as a leading variant, e.g. tw:bg-card.
const merge = extendTailwindMerge({ prefix: 'tw' });

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}
