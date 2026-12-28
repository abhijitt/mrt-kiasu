import { notFound } from "next/navigation";
import type { LineCode } from "@/lib/lines";
import { PREVIEW_SIZE, lineHex, pageCard } from "@/lib/preview-card";
import { getStation } from "@/lib/stations";

export const size = PREVIEW_SIZE;
export const contentType = "image/png";
export const alt = "A Singapore MRT station on MRT Kiasu";

/**
 * The page's own openGraph block replaces the root one whole, image included,
 * so each kind of page needs an image file beside it or its links have none.
 */
export default async function StationPreview({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const station = getStation(code);
  if (!station) notFound();

  const lines = [station.line, ...station.interchanges.map((i) => i.line)];
  const codes = [station.code, ...station.interchanges.map((i) => i.code)];
  return pageCard({
    bars: lines.map((line) => lineHex(line as LineCode)),
    title: [station.name],
    detail: `${codes.join(" / ")} · Exits, crowding and doors`,
  });
}
