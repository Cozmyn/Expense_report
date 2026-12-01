// Geometry may arrive as invariant decimal strings through the exact-money API.
// Convert only normalized spatial coordinates, never monetary amounts or IDs.
const scalar = value => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value))) return NaN;
  return Number(value);
};

export function normalizeRegion(value) {
  if (!value || typeof value !== 'object') return null;
  const page = scalar(value.page), x = scalar(value.x), y = scalar(value.y);
  const width = scalar(value.width), height = scalar(value.height);
  if (![page, x, y, width, height].every(Number.isFinite) || !Number.isInteger(page) || page < 1
      || x < 0 || y < 0 || width <= 0 || height <= 0
      || x + width > 1 + 1e-8 || y + height > 1 + 1e-8) return null;
  const w = Math.min(width, 1 - x), h = Math.min(height, 1 - y);
  return w > 0 && h > 0 ? { page, x, y, width: w, height: h } : null;
}

export function normalizeRegions(values) {
  return Array.isArray(values) ? values.map(normalizeRegion).filter(Boolean) : [];
}

export function receiptRegionBounds(values, page) {
  const regions = normalizeRegions(values).filter(r => r.page === page);
  if (!regions.length) return null;
  const x = Math.min(...regions.map(r => r.x)), y = Math.min(...regions.map(r => r.y));
  const width = Math.max(...regions.map(r => r.x + r.width)) - x;
  const height = Math.max(...regions.map(r => r.y + r.height)) - y;
  return width < 1 - 1e-8 || height < 1 - 1e-8 || regions.length > 1
    ? { page, x, y, width, height } : null;
}
