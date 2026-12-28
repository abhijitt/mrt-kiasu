import { notFound } from "next/navigation";
import { PREVIEW_SIZE, lineHex, pageCard } from "@/lib/preview-card";
import { planRouteBetweenStations } from "@/lib/routing";
import { getGroup } from "@/lib/stations";

export const size = PREVIEW_SIZE;
export const contentType = "image/png";
export const alt = "A Singapore MRT journey on MRT Kiasu";

/**
 * The journey, with one bar per train in the order they are ridden.
 *
 * No car number: which car depends on the exit and on the reader's own
 * escalator, lift or stairs setting, and neither reaches an image. No fare
 * either, since chat apps keep these long after a fare revision.
 */
export default async function RoutePreview({
  params,
}: {
  params: Promise<{ from: string; to: string }>;
}) {
  const { from, to } = await params;
  const origin = getGroup(decodeURIComponent(from));
  const destination = getGroup(decodeURIComponent(to));
  const route = origin && destination && planRouteBetweenStations(origin.name, destination.name);
  if (!route) notFound();

  const { stopCount: stops, interchangeCount: changes } = route;
  return pageCard({
    bars: route.legs.map((leg) => lineHex(leg.line)),
    title: [origin.name, `to ${destination.name}`],
    detail: [
      `${stops} ${stops === 1 ? "stop" : "stops"}`,
      changes === 0 ? "no changes" : `${changes} ${changes === 1 ? "change" : "changes"}`,
      `about ${Math.round(route.approxMinutes)} min`,
    ].join(" · "),
  });
}
