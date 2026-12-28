import { notFound } from "next/navigation";
import { LINES, type LineCode } from "@/lib/lines";
import { PREVIEW_SIZE, lineHex, pageCard } from "@/lib/preview-card";
import { stationsOnLine } from "@/lib/stations";

export const size = PREVIEW_SIZE;
export const contentType = "image/png";
export const alt = "A Singapore MRT line on MRT Kiasu";

export default async function LinePreview({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const line = LINES[code.toUpperCase() as LineCode];
  if (!line) notFound();

  return pageCard({
    bars: [lineHex(line.code)],
    title: [line.name],
    detail: `${stationsOnLine(line.code).length} stations · Exits and landmarks`,
  });
}
