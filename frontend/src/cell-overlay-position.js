// Place a stable preview near its opening point, keeping it inside the viewport.
export function cellPreviewPosition(point, size, viewport) {
  const margin = 12;
  const gap = 12;
  const clamp = (value, extent, limit) =>
    Math.max(margin, Math.min(value, limit - extent - margin));
  const x = point.x + gap + size.width <= viewport.width - margin
    ? point.x + gap
    : point.x - size.width - gap;
  const y = point.y + gap + size.height <= viewport.height - margin
    ? point.y + gap
    : point.y - size.height - gap;
  return {
    left: clamp(x, size.width, viewport.width),
    top: clamp(y, size.height, viewport.height),
  };
}
