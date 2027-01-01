import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { imageSize } from "./image-size.ts";
import { wrongShape } from "../shared/studio.ts";

// Real 832 × 1216 pictures, cut after the part that gives their size.
const hex = (s: string) => Buffer.from(s.replace(/\s/g, ""), "hex");
const SAMPLES = {
  JPEG: "ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffdb0043010909090c0b0c180d0d1832211c213232323232323232323232323232323232323232323232323232323232323232323232323232323232323232323232323232ffc000110804c0034003012200021101031101",
  "JPEG stored on its side":
    "ffd8ffe000104a46494600010100000100010000ffe100224578696600004d4d002a00000008000101120003000000010006000000000000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffdb0043010909090c0b0c180d0d1832211c213232323232323232323232323232323232323232323232323232323232323232323232323232323232323232323232323232ffc0001108034004c003012200021101031101",
  PNG: "89504e470d0a1a0a0000000d4948445200000340000004c008020000005616b043",
  WebP: "524946464c07000057454250565038204007000010d8009d012a4003c004",
  "WebP, lossless": "524946464c000000574542505650384c400000002f3fc32f010750ada294",
  "WebP, extended": "524946468007000057454250565038580a000000080000003f0300bf0400",
};

describe("a picture's size", () => {
  for (const [name, head] of Object.entries(SAMPLES)) {
    test(name, () => assert.deepEqual(imageSize(hex(head)), { width: 832, height: 1216 }));
  }

  test("is unknown when the file is cut short, or isn't a picture", () => {
    for (const head of Object.values(SAMPLES)) assert.equal(imageSize(hex(head).subarray(0, 18)), null);
    assert.equal(imageSize(Buffer.from("hello, this is only some text")), null);
  });
});

test("only the proportions of 832 × 1216 are right, give or take a pixel's rounding", () => {
  for (const [w, h] of [
    [832, 1216],
    [1664, 2432],
    [416, 608],
    [1000, 1462],
    [1000, 1461],
    [1024, 1497],
  ] as const) {
    assert.equal(wrongShape(w, h), null, `${w} × ${h}`);
  }
  for (const [w, h] of [
    [1216, 832],
    [832, 1210],
    [832, 1248],
    [1024, 1536],
    [1000, 1400],
    [0, 0],
  ] as const) {
    assert.match(wrongShape(w, h) ?? "", /must be 832 × 1216/, `${w} × ${h}`);
  }
});
