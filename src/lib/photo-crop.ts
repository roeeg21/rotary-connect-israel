/** Geometry of the square crop. Positions are in pixels of the (already rotated) picture. */
import { MIN_PHOTO_SIDE } from "./photo-shared";

export type Size = { width: number; height: number };
export type Crop = { centerX: number; centerY: number; zoom: number };

const LARGEST_ZOOM = 4;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Zooming further than this would leave too few pixels for a usable photo. */
export const maxZoom = ({ width, height }: Size) =>
  clamp(Math.min(width, height) / MIN_PHOTO_SIDE, 1, LARGEST_ZOOM);

/** Length of the square's side. At zoom 1 it is as large as the picture allows. */
export const cropSide = ({ width, height }: Size, zoom: number) => Math.min(width, height) / zoom;

/** Keeps the whole square on the picture. */
export function fitCrop(size: Size, crop: Crop): Crop {
  const zoom = clamp(crop.zoom, 1, maxZoom(size));
  const half = cropSide(size, zoom) / 2;
  return {
    zoom,
    centerX: clamp(crop.centerX, half, size.width - half),
    centerY: clamp(crop.centerY, half, size.height - half),
  };
}

export const startCrop = (size: Size): Crop =>
  fitCrop(size, { centerX: size.width / 2, centerY: size.height / 2, zoom: 1 });

/** Moves the picture under the frame. Distances are a share of the frame's side. */
export function moveCrop(size: Size, crop: Crop, right: number, down: number): Crop {
  const side = cropSide(size, crop.zoom);
  return fitCrop(size, {
    ...crop,
    centerX: crop.centerX - right * side,
    centerY: crop.centerY - down * side,
  });
}

/** The same part of the picture after it was turned a quarter clockwise. `size` is before turning. */
export const turnCrop = (size: Size, crop: Crop): Crop => ({
  ...crop,
  centerX: size.height - crop.centerY,
  centerY: crop.centerX,
});
