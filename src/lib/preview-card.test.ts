import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LINE_ORDER } from "./lines";
import { LINE_HEX, lineHex } from "./preview-card";

describe("link preview colours", () => {
  const css = readFileSync("src/app/globals.css", "utf8");

  it("match the light theme, which the image renderer cannot read", () => {
    for (const [name, hex] of Object.entries(LINE_HEX)) {
      // The first definition in the file is the light theme's.
      expect(css.match(new RegExp(`${name}:\\s*(#[0-9a-f]+)`))?.[1], name).toBe(hex);
    }
  });

  it("cover every line", () => {
    for (const line of LINE_ORDER) expect(lineHex(line), line).toMatch(/^#/);
  });
});
