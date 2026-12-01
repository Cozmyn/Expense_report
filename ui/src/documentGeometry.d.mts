export type NormalizedRegion = { page: number; x: number; y: number; width: number; height: number };
export function normalizeRegion(value: unknown): NormalizedRegion | null;
export function normalizeRegions(values: unknown): NormalizedRegion[];
export function receiptRegionBounds(values: unknown, page: number): NormalizedRegion | null;
