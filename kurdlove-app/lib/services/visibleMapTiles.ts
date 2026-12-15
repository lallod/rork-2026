// Normalized Web Mercator coordinates. Only the visible tile indexes leave the device.
export type MapPosition = { x: number; y: number };
export type MapCamera = MapPosition & { zoom: number };
export type MapSize = { width: number; height: number };

export const TILE_SIZE = 256;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 18;
const wrap = (x: number) => x - Math.floor(x);
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const world = (zoom: number) => TILE_SIZE * 2 ** zoom;

export function projectLocation({ latitude, longitude }: { latitude: number; longitude: number }): MapPosition {
  const radians = clamp(latitude, -85.05112878, 85.05112878) * Math.PI / 180;
  return {
    x: wrap((longitude + 180) / 360),
    y: clamp((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2, 0, 1),
  };
}

export function fitLocations(points: MapPosition[], { width, height }: MapSize): MapCamera {
  // Cut the world at the largest empty longitude gap, including across the date line.
  const xs = points.map(point => point.x).sort((a, b) => a - b);
  let start = xs[0];
  let gap = start + 1 - xs[xs.length - 1];
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] - xs[i - 1] > gap) {
      gap = xs[i] - xs[i - 1];
      start = xs[i];
    }
  }
  const ys = points.map(point => point.y);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const span = 1 - gap;
  let zoom = 12;
  while (zoom > MIN_ZOOM && (span * world(zoom) > width - 140 || (bottom - top) * world(zoom) > height - 104)) zoom--;
  return { x: wrap(start + span / 2), y: (top + bottom) / 2, zoom };
}

export function moveCamera(camera: MapCamera, dx: number, dy: number, steps = 0): MapCamera {
  return {
    x: wrap(camera.x - dx / world(camera.zoom)),
    y: clamp(camera.y - dy / world(camera.zoom), 0, 1),
    zoom: clamp(camera.zoom + Math.round(steps), MIN_ZOOM, MAX_ZOOM),
  };
}

export function screenPoint(point: MapPosition, camera: MapCamera, size: MapSize) {
  const scale = world(camera.zoom);
  const dx = point.x - camera.x;
  return {
    x: size.width / 2 + (dx - Math.round(dx)) * scale,
    y: size.height / 2 + (point.y - camera.y) * scale,
  };
}

export function visibleTiles(camera: MapCamera, { width, height }: MapSize) {
  const n = 2 ** camera.zoom;
  const left = Math.round(camera.x * n * TILE_SIZE - width / 2);
  const top = Math.round(camera.y * n * TILE_SIZE - height / 2);
  const tiles = [];
  for (let x = Math.floor(left / TILE_SIZE); x * TILE_SIZE < left + width; x++) {
    for (let y = Math.max(0, Math.floor(top / TILE_SIZE)); y < n && y * TILE_SIZE < top + height; y++) {
      const column = ((x % n) + n) % n;
      tiles.push({
        id: [camera.zoom, x, y].join("/"),
        uri: "https://tile.openstreetmap.org/" + [camera.zoom, column, y].join("/") + ".png",
        left: x * TILE_SIZE - left,
        top: y * TILE_SIZE - top,
      });
    }
  }
  return tiles;
}
