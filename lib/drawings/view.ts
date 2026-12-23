/** A place on the sheet (0–1 of its width and height, from the top left) or on the screen (pixels). */
export type Point = { x: number; y: number };

/**
 * How a sheet sits on the screen. scale = screen pixels per sheet unit (PDF point or image pixel);
 * x and y = where the sheet's top left corner is on the screen. Points on the sheet are always 0–1.
 */
export type View = { scale: number; x: number; y: number };
export type Size = { width: number; height: number };

const PADDING = 12;
/** 24 px per PDF point is about 68 px per mm of paper: enough to place a point on a bolt at 1:100. */
export const MAX_SCALE = 24;

export function fitView(sheet: Size, screen: Size): View {
  const scale = Math.max(
    Math.min((screen.width - 2 * PADDING) / sheet.width, (screen.height - 2 * PADDING) / sheet.height),
    0.001,
  );
  return { scale, x: (screen.width - sheet.width * scale) / 2, y: (screen.height - sheet.height * scale) / 2 };
}

/** Brings a point of the sheet to the middle if it is near the edge or outside. */
export function reveal(view: View, p: Point, sheet: Size, screen: Size): View {
  const at = toScreen(p, view, sheet);
  const edge = 48;
  if (at.x >= edge && at.y >= edge && at.x <= screen.width - edge && at.y <= screen.height - edge) return view;
  return clampView({ ...view, x: view.x + screen.width / 2 - at.x, y: view.y + screen.height / 2 - at.y }, sheet, screen);
}

/** Keeps the zoom in range and at least a quarter of the screen covered, so the sheet cannot get lost. */
export function clampView(view: View, sheet: Size, screen: Size): View {
  const fit = fitView(sheet, screen).scale;
  const scale = Math.min(Math.max(view.scale, fit * 0.8), Math.max(MAX_SCALE, fit));
  const hold = (pos: number, length: number, room: number) => {
    const keep = Math.min(length, room) * 0.25;
    return Math.min(Math.max(pos, keep - length), room - keep);
  };
  return { scale, x: hold(view.x, sheet.width * scale, screen.width), y: hold(view.y, sheet.height * scale, screen.height) };
}

/** Zooms so that whatever is under the given screen point stays under it. */
export function zoomAt(view: View, at: Point, factor: number, sheet: Size, screen: Size): View {
  const { scale } = clampView({ ...view, scale: view.scale * factor }, sheet, screen);
  const k = scale / view.scale;
  return clampView({ scale, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k }, sheet, screen);
}

/** Two fingers: the points that were under them stay under them. */
export function pinch(view: View, before: [Point, Point], after: [Point, Point], sheet: Size, screen: Size): View {
  const mid = ([a, b]: [Point, Point]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const gap = ([a, b]: [Point, Point]) => Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);
  const [from, to] = [mid(before), mid(after)];
  const moved = { ...view, x: view.x + to.x - from.x, y: view.y + to.y - from.y };
  return zoomAt(moved, to, gap(after) / gap(before), sheet, screen);
}

export const toScreen = (p: Point, view: View, sheet: Size): Point => ({
  x: view.x + p.x * sheet.width * view.scale,
  y: view.y + p.y * sheet.height * view.scale,
});

export const toSheet = (p: Point, view: View, sheet: Size): Point => ({
  x: (p.x - view.x) / (sheet.width * view.scale),
  y: (p.y - view.y) / (sheet.height * view.scale),
});

export const onSheet = (p: Point) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
