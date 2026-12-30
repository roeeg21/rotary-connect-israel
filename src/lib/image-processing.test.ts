import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectImageType, processPhoto } from "./image-processing.server";

const red = { r: 200, g: 20, b: 20 };
const plain = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: red } });
const jpeg = (width = 600, height = 400) => plain(width, height).jpeg().toBuffer();
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => "accepted",
    (error: { code?: string }) => error.code,
  );

/** Adds a chunk right after the PNG header. sharp cannot write animated PNGs. */
function withPngChunk(png: Buffer, type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, "latin1");
  data.copy(chunk, 8);
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
}

describe("processPhoto accepts real photos", () => {
  it.each(["jpeg", "png", "webp"] as const)("turns %s into a small WebP", async (format) => {
    const input = await plain(1600, 1200)[format]().toBuffer();
    const output = await processPhoto(input, `image/${format}`);
    expect(output).toMatchObject({ contentType: "image/webp", width: 800, height: 600 });
    expect(detectImageType(output.bytes)).toBe("image/webp");
  });

  it("does not enlarge small photos and accepts the image/jpg spelling", async () => {
    const output = await processPhoto(await jpeg(200, 200), "image/jpg; charset=binary");
    expect([output.width, output.height]).toEqual([200, 200]);
  });

  it("removes EXIF, location and colour profile", async () => {
    const input = await plain(400, 400)
      .withExif({
        IFD0: { Make: "SecretCamera", Copyright: "Secret Person" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "32/1 5/1 0/1" },
      })
      .withIccProfile("p3")
      .jpeg()
      .toBuffer();
    const before = await sharp(input).metadata();
    expect(before.exif && before.icc).toBeTruthy();
    expect(input.includes("SecretCamera")).toBe(true);

    const { bytes } = await processPhoto(input, "image/jpeg");
    const after = await sharp(bytes).metadata();
    expect([after.exif, after.icc, after.xmp, after.iptc, after.orientation]).toEqual(
      Array(5).fill(undefined),
    );
    expect(Buffer.from(bytes).includes("SecretCamera")).toBe(false);
  });

  it("applies the camera orientation", async () => {
    // Left half red, right half blue. Orientation 6 means: turn a quarter clockwise to view.
    const blue = await sharp({
      create: { width: 200, height: 300, channels: 3, background: "#0000ff" },
    })
      .png()
      .toBuffer();
    const input = await plain(400, 300)
      .composite([{ input: blue, left: 200, top: 0 }])
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const output = await processPhoto(input, "image/jpeg");
    expect([output.width, output.height]).toEqual([300, 400]);
    const pixels = await sharp(output.bytes).raw().toBuffer();
    expect(pixels[0]).toBeGreaterThan(150);
    expect(pixels[pixels.length - 1]).toBeGreaterThan(150);
  });

  it("drops anything hidden after the picture", async () => {
    const input = Buffer.concat([await jpeg(), Buffer.from("<script>alert(1)</script>")]);
    const result = await processPhoto(input, "image/jpeg").catch(() => null);
    if (result) expect(Buffer.from(result.bytes).includes("<script>")).toBe(false);
  });

  it("keeps even pure noise under the size cap", async () => {
    const noise = await sharp({
      create: {
        width: 1000,
        height: 1000,
        channels: 3,
        background: "#888",
        noise: { type: "gaussian", mean: 128, sigma: 80 },
      },
    })
      .jpeg()
      .toBuffer();
    const { bytes } = await processPhoto(noise, "image/jpeg");
    expect(bytes.byteLength).toBeLessThanOrEqual(400_000);
  });

  it("handles more photos than it has slots", async () => {
    const input = await jpeg();
    const all = await Promise.all(
      Array.from({ length: 6 }, () => processPhoto(input, "image/jpeg")),
    );
    expect(all).toHaveLength(6);
  });
});

describe("processPhoto refuses everything else", () => {
  it("refuses a declared type that does not match the bytes", async () => {
    const input = await jpeg();
    expect(await failure(processPhoto(input, "image/png"))).toBe("photo_unsupported");
    expect(await failure(processPhoto(input, "text/html"))).toBe("photo_unsupported");
    expect(await failure(processPhoto(input, null))).toBe("photo_unsupported");
  });

  it("refuses SVG, GIF, HTML and empty files whatever they claim to be", async () => {
    const files = [
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"/>'),
      await plain(400, 400).gif().toBuffer(),
      Buffer.from("<html><script>1</script></html>"),
      Buffer.alloc(0),
    ];
    for (const file of files) {
      for (const type of ["image/svg+xml", "image/gif", "image/jpeg", "image/png"]) {
        expect(await failure(processPhoto(file, type))).toBe("photo_unsupported");
      }
    }
  });

  it("refuses a real signature followed by garbage", async () => {
    const garbage = Buffer.alloc(5000, "GIF89a<svg onload=1>");
    const jpegStart = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), garbage]);
    const webpStart = Buffer.concat([Buffer.from("RIFF\x10\x00\x00\x00WEBP", "latin1"), garbage]);
    expect(await failure(processPhoto(jpegStart, "image/jpeg"))).toBe("photo_unreadable");
    expect(await failure(processPhoto(webpStart, "image/webp"))).toBe("photo_unreadable");
  });

  it("refuses a photo that was cut off", async () => {
    for (const format of ["jpeg", "png"] as const) {
      const input = await sharp({
        create: {
          width: 600,
          height: 600,
          channels: 3,
          background: "#888",
          noise: { type: "gaussian", mean: 128, sigma: 40 },
        },
      })
        [format]()
        .toBuffer();
      const cut = input.subarray(0, Math.floor(input.length / 2));
      expect(await failure(processPhoto(cut, `image/${format}`))).toBe("photo_unreadable");
    }
  });

  it("refuses a small file with huge dimensions before decoding it", async () => {
    const bomb = await plain(9000, 9000).png({ compressionLevel: 9 }).toBuffer();
    expect(bomb.byteLength).toBeLessThan(4_000_000);
    expect(await failure(processPhoto(bomb, "image/png"))).toBe("photo_too_many_pixels");
  });

  it("refuses photos that are too small", async () => {
    expect(await failure(processPhoto(await jpeg(199, 800), "image/jpeg"))).toBe("photo_too_small");
  });

  it("refuses animations", async () => {
    const frames = await sharp({
      create: { width: 300, height: 600, channels: 3, background: red, pageHeight: 300 },
    } as never)
      .composite([{ input: await plain(300, 300).tint("#00f").png().toBuffer(), top: 0, left: 0 }])
      .webp({ loop: 0, delay: [100, 100] })
      .toBuffer();
    expect((await sharp(frames).metadata()).pages).toBe(2);
    expect(await failure(processPhoto(frames, "image/webp"))).toBe("photo_animated");

    const apng = withPngChunk(await plain(300, 300).png().toBuffer(), "acTL", Buffer.alloc(8, 1));
    expect(await failure(processPhoto(apng, "image/png"))).toBe("photo_animated");
  });

  it("never passes on the library's own message", async () => {
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50)]);
    await expect(processPhoto(broken, "image/jpeg")).rejects.toThrow(
      /^This photo could not be read\.$/,
    );
  });
});
