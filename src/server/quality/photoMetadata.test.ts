import { describe, it, expect } from "vitest";
import { stripImageMetadata, sniffImage } from "./photos";

const seg = (marker: number, payload: number[]) => [0xff, marker, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe("photo metadata stripping", () => {
  it("removes JPEG EXIF (APP1) and IPTC (APP13) but keeps other segments and image data", () => {
    const exif = seg(0xe1, [...ascii("Exif\0\0"), ...ascii("GPS 11.0168N 76.9558E")]);
    const app0 = seg(0xe0, ascii("JFIF\0"));
    const iptc = seg(0xed, ascii("Photoshop 3.0"));
    const scan = [0xff, 0xda, 0x00, 0x02, 1, 2, 3, 4, 0xff, 0xd9];
    const jpeg = Uint8Array.from([0xff, 0xd8, ...app0, ...exif, ...iptc, ...scan]);
    const out = stripImageMetadata(jpeg, "image/jpeg");
    expect(sniffImage(out)).toBe("image/jpeg");
    expect(Buffer.from(out).includes(Buffer.from("GPS"))).toBe(false);
    expect(Buffer.from(out).includes(Buffer.from("Photoshop"))).toBe(false);
    expect(Array.from(out)).toEqual([0xff, 0xd8, ...app0, ...scan]);
  });

  it("removes PNG text and eXIf chunks and keeps the rest", () => {
    const chunk = (type: string, data: number[]) => [0, 0, 0, data.length, ...ascii(type), ...data, 0, 0, 0, 0];
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const ihdr = chunk("IHDR", Array(13).fill(1)), idat = chunk("IDAT", [9, 9]), iend = chunk("IEND", []);
    const png = Uint8Array.from([...sig, ...ihdr, ...chunk("tEXt", ascii("Location\0Hub B")), ...chunk("eXIf", [1, 2, 3]), ...idat, ...iend]);
    const out = stripImageMetadata(png, "image/png");
    expect(Array.from(out)).toEqual([...sig, ...ihdr, ...idat, ...iend]);
  });

  it("leaves malformed files unchanged instead of corrupting them", () => {
    const broken = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x40, 0x00, 1, 2]);
    expect(stripImageMetadata(broken, "image/jpeg")).toBe(broken);
  });
});
