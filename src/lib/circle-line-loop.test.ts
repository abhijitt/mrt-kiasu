import { describe, expect, it, vi } from "vitest";
import { reachesAlong, servesLeg } from "./network";

vi.mock("server-only", () => ({}));

const { planRouteBetweenStations } = await import("./routing");
const { journeyPayload } = await import("./journey-data");
const { estimateJourneyExact } = await import("./journey-time");

/**
 * The Circle Line has been a loop since Stage 6, and a train that runs round
 * it to a lower-numbered terminus is still going the rider's way. Comparing
 * numbers dropped those trains, and a commuter leaving Aljunied for Kent Ridge
 * at 06:13 on a Saturday was told the trip takes 11 hours 56 minutes, waiting
 * at Buona Vista for the first evening train to Prince Edward Road.
 */
describe("the Circle Line loop", () => {
  it("times the journey that was reported", () => {
    const route = planRouteBetweenStations("Aljunied", "Kent Ridge")!;
    const payload = journeyPayload(route.legs, new Date("2026-12-12T06:13:00+08:00"));
    const trip = estimateJourneyExact({ ...payload, arriveAt: 6 * 60 + 13 });
    expect(trip.total).toBeLessThan(60);
    // The connection at Buona Vista is minutes, not most of a day.
    expect(trip.waitsPerLeg[1]).toBeLessThan(10);
  });

  it("keeps a train that runs round the loop past the rider's stop", () => {
    // Buona Vista to Kent Ridge, on a train that ends at Promenade, CC4.
    const leg = ["CC22", "CC23", "CC24"];
    expect(reachesAlong("CC4", "CC24", "asc")).toBe(false); // what went wrong
    expect(servesLeg("CC4", leg, "asc")).toBe(true);
  });

  it("drops a train that terminates on the leg, short of the stop", () => {
    // Promenade round to one-north across the seam, on a train ending at
    // HarbourFront, CC29: it stops before CC23.
    const leg = ["CC4", "CC34", "CC33", "CC32", "CC31", "CC30", "CC29", "CC28", "CC27", "CC26", "CC25", "CC24", "CC23"];
    expect(servesLeg("CC29", leg, "desc")).toBe(false);
  });

  it("keeps a train that terminates at the rider's own stop", () => {
    expect(servesLeg("CC24", ["CC22", "CC23", "CC24"], "asc")).toBe(true);
  });

  it("drops a train that terminates where it was boarded", () => {
    expect(servesLeg("CC22", ["CC22", "CC23", "CC24"], "asc")).toBe(false);
  });

  it("leaves every other line exactly as reachesAlong judged it", () => {
    const cases: [string, string[], "asc" | "desc"][] = [
      ["NS9", ["NS1", "NS2", "NS3", "NS4"], "asc"],
      ["NS27", ["NS1", "NS2", "NS3", "NS4"], "asc"],
      ["EW1", ["EW10", "EW9", "EW8"], "desc"],
    ];
    for (const [end, path, dir] of cases) {
      expect(servesLeg(end, path, dir), `${end} on ${path.join(">")}`).toBe(
        path.includes(end) ? path.indexOf(end) === path.length - 1 : reachesAlong(end, path.at(-1)!, dir),
      );
    }
  });
});
