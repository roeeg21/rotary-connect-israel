import { describe, expect, it } from "vitest";
import { cropSide, fitCrop, maxZoom, moveCrop, startCrop, turnCrop } from "./photo-crop";

const wide = { width: 1200, height: 800 };

describe("photo crop", () => {
  it("starts with the largest centred square", () => {
    expect(startCrop(wide)).toEqual({ centerX: 600, centerY: 400, zoom: 1 });
    expect(cropSide(wide, 1)).toBe(800);
  });

  it("never leaves the picture", () => {
    const crop = moveCrop(wide, startCrop(wide), -10, 10);
    expect(crop).toEqual({ centerX: 800, centerY: 400, zoom: 1 });
  });

  it("moves the picture in the direction of the drag", () => {
    const crop = moveCrop(wide, { centerX: 600, centerY: 400, zoom: 2 }, 0.25, 0);
    expect(crop.centerX).toBe(500);
  });

  it("limits the zoom so at least 200 pixels remain", () => {
    expect(maxZoom({ width: 500, height: 400 })).toBe(2);
    expect(maxZoom({ width: 200, height: 900 })).toBe(1);
    expect(fitCrop(wide, { centerX: 600, centerY: 400, zoom: 99 }).zoom).toBe(4);
  });

  it("returns to the same place after four quarter turns", () => {
    const start = { centerX: 300, centerY: 250, zoom: 2 };
    let crop = start;
    let size = wide;
    for (let turn = 0; turn < 4; turn++) {
      crop = turnCrop(size, crop);
      size = { width: size.height, height: size.width };
    }
    expect(crop).toEqual(start);
  });
});
