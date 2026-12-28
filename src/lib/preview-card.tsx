import { ImageResponse } from "next/og";
import { LINES, type LineCode } from "./lines";

/**
 * The frame every link preview shares, so a station, a line and a journey all
 * arrive in a chat looking like the same app.
 *
 * Drawn with plain divs because the renderer supports no external assets and
 * only a subset of CSS. That includes custom properties, hence the colours
 * written out here: they are the light-theme --line-* values in globals.css,
 * and preview-card.test.ts fails if the two drift apart.
 */
export const PREVIEW_SIZE = { width: 1200, height: 630 };

export const LINE_HEX: Record<string, string> = {
  "--line-nsl": "#d42e12",
  "--line-ewl": "#009645",
  "--line-nel": "#9016b2",
  "--line-ccl": "#fa9e0d",
  "--line-dtl": "#005ec4",
  "--line-tel": "#9d5b25",
  "--line-lrt": "#718573",
};

export function lineHex(line: LineCode): string {
  return LINE_HEX[LINES[line].colorVar];
}

export function previewCard(bars: string[], children: React.ReactNode) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: "#12121d",
          color: "#f0ede2",
          fontFamily: "monospace",
        }}
      >
        <div style={{ display: "flex", height: 16 }}>
          {bars.map((c, i) => (
            <div key={i} style={{ flex: 1, background: c }} />
          ))}
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            padding: "0 80px",
          }}
        >
          {children}
        </div>
      </div>
    ),
    PREVIEW_SIZE,
  );
}

/** A page's own card: the app's name, what the page is, and a line about it. */
export function pageCard({
  bars,
  title,
  detail,
}: {
  bars: string[];
  /** One entry per line. */
  title: string[];
  detail: string;
}) {
  return previewCard(
    bars,
    // A div, not a fragment: the renderer lays a fragment out as a row.
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontSize: 40, fontWeight: 700 }}>
        <span>MRT</span>
        <span style={{ color: "#ff5a3c" }}>Kiasu</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 36 }}>
        {title.map((text) => (
          <div key={text} style={{ display: "flex", fontSize: 84, lineHeight: 1.15, letterSpacing: -2 }}>
            {text}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", fontSize: 40, marginTop: 32, color: "#a8a4b8" }}>{detail}</div>
    </div>,
  );
}
