import { LINE_ORDER } from "@/lib/lines";
import { LINE_HEX, PREVIEW_SIZE, previewCard } from "@/lib/preview-card";
import { STATIONS } from "@/lib/stations";

export const size = PREVIEW_SIZE;
export const contentType = "image/png";
export const alt = "MRT Kiasu — stand at the right door";

/**
 * Link preview card for the home page, and any page without its own.
 *
 * Links get shared on WhatsApp and Telegram far more than anywhere else here,
 * and without this they render as a bare URL.
 */
export default function OpengraphImage() {
  return previewCard(
    Object.values(LINE_HEX),
    // A div, not a fragment: the renderer lays a fragment out as a row.
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontSize: 84, fontWeight: 700, letterSpacing: -2 }}>
        <span>MRT</span>
        <span style={{ color: "#ff5a3c" }}>Kiasu</span>
      </div>
      <div style={{ display: "flex", fontSize: 40, marginTop: 24, color: "#a8a4b8" }}>
        Stand at the right door.
      </div>
      <div style={{ display: "flex", fontSize: 28, marginTop: 40, color: "#6e6a80" }}>
        {STATIONS.length} stations · {LINE_ORDER.length} lines · Singapore MRT &amp; LRT
      </div>
    </div>,
  );
}
