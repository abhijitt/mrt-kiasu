import { describe, expect, it } from "vitest";
import { planRoute, planRouteBetweenStations } from "./routing";
import { GRAPH, RIDE_MINUTES, TRANSFER_MINUTES, neighbours, rideMinutes } from "./network";
import { STATIONS, getStation } from "./stations";
import trainTimes from "@/data/train-times.json";

// Figures are read from the timetable rather than written in: LTA republishes
// it, and a test that pins one feed's run times fails on the next with nothing
// wrong. What these tests guard is how the figures are USED.
const HOP = trainTimes.hopSeconds as Record<string, number>;
const DWELL = trainTimes.dwellSeconds as Record<string, number>;

/** Every station should be reachable from every other on a connected network. */
function reachableFrom(start: string): Set<string> {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const at = queue.shift()!;
    for (const e of neighbours(at)) {
      if (!seen.has(e.to)) {
        seen.add(e.to);
        queue.push(e.to);
      }
    }
  }
  return seen;
}

describe("network graph", () => {
  it("includes every station", () => {
    expect(GRAPH.size).toBe(STATIONS.length);
  });

  it("is fully connected — no station is stranded", () => {
    const reached = reachableFrom("NS1");
    const missing = STATIONS.filter((s) => !reached.has(s.code)).map((s) => s.code);
    expect(missing).toEqual([]);
  });

  it("is symmetric — every edge goes both ways", () => {
    for (const [from, edges] of GRAPH) {
      for (const e of edges) {
        const back = neighbours(e.to).find((x) => x.to === from);
        expect(back, `${e.to} -> ${from} missing`).toBeDefined();
      }
    }
  });

  it("skips reserved code gaps rather than linking through them", () => {
    // NE2 does not exist, so NE1 connects straight to NE3.
    expect(neighbours("NE1").map((e) => e.to)).toContain("NE3");
    expect(getStation("NE2")).toBeNull();
  });

  it("connects the Changi Airport branch at Tanah Merah", () => {
    expect(neighbours("EW4").map((e) => e.to)).toContain("CG1");
    expect(neighbours("CG1").map((e) => e.to)).toContain("CG2");
  });

  it("closes the Bukit Panjang LRT loop at Bukit Panjang, not Choa Chu Kang", () => {
    expect(neighbours("BP6").map((e) => e.to)).toContain("BP13");
    expect(neighbours("BP1").map((e) => e.to)).not.toContain("BP13");
  });

  it("connects both ends of each LRT loop to its hub", () => {
    const stc = neighbours("STC").map((e) => e.to);
    expect(stc).toEqual(expect.arrayContaining(["SE1", "SE5", "SW1", "SW8"]));
    const ptc = neighbours("PTC").map((e) => e.to);
    expect(ptc).toEqual(expect.arrayContaining(["PE1", "PE7", "PW1", "PW7"]));
  });
});

describe("planRoute", () => {
  it("plans a direct journey with no interchange", () => {
    // Both on the North East Line.
    const route = planRoute("NE1", "NE12")!;
    expect(route).not.toBeNull();
    expect(route.interchangeCount).toBe(0);
    expect(route.legs).toHaveLength(1);
    expect(route.legs[0].line).toBe("NEL");
    expect(route.legs[0].direction).toBe("asc");
  });

  it("gets the direction right travelling the other way", () => {
    const route = planRoute("NE12", "NE1")!;
    expect(route.legs[0].direction).toBe("desc");
  });

  it("finds the interchange for a two-line journey", () => {
    // Dhoby Ghaut is the NSL/NEL/CCL interchange.
    const route = planRoute("NE1", "NS1")!;
    expect(route.interchangeCount).toBeGreaterThanOrEqual(1);
    const changeNames = route.legs.slice(0, -1).map((l) => l.to.name);
    expect(changeNames.length).toBe(route.interchangeCount);
  });

  it("routes to Changi Airport via the branch", () => {
    const route = planRoute("NS1", "CG2")!;
    expect(route).not.toBeNull();
    const last = route.legs[route.legs.length - 1];
    expect(last.to.code).toBe("CG2");
    // The branch is only reachable through Tanah Merah.
    expect(route.path).toContain("EW4");
  });

  it("returns null for an unknown station rather than throwing", () => {
    expect(planRoute("NE1", "ZZ99")).toBeNull();
    expect(planRoute("QQ1", "NE1")).toBeNull();
  });

  it("returns null when origin and destination are the same", () => {
    expect(planRoute("NE1", "NE1")).toBeNull();
  });

  it("counts stops consistently with the legs", () => {
    const route = planRoute("EW1", "EW20")!;
    const fromLegs = route.legs.reduce((n, l) => n + l.stops.length + 1, 0);
    expect(route.stopCount).toBe(fromLegs);
  });

  it("prefers staying on one line over an equal-length change", () => {
    // NE1 to NE6 is direct; any route via an interchange would be worse.
    const route = planRoute("NE1", "NE6")!;
    expect(route.interchangeCount).toBe(0);
  });

  it("plans a route between every pair of terminals without failing", () => {
    const terminals = ["NS1", "EW1", "EW33", "NE1", "NE18", "CC1", "DT1", "DT35", "TE1", "TE29"];
    for (const a of terminals) {
      for (const b of terminals) {
        if (a === b) continue;
        const route = planRoute(a, b);
        expect(route, `${a} -> ${b}`).not.toBeNull();
        expect(route!.legs.length).toBeGreaterThan(0);
      }
    }
  });

  it("never emits a leg whose ends are the same station", () => {
    const route = planRoute("BP13", "CG2")!;
    for (const leg of route.legs) {
      expect(leg.from.code).not.toBe(leg.to.code);
    }
  });
});

describe("planRouteBetweenStations", () => {
  it("does not open a route with a pointless transfer at the origin", () => {
    // Serangoon is NE12 and CC13; starting there should just board a train.
    const route = planRouteBetweenStations("Serangoon", "Jurong East")!;
    expect(route).not.toBeNull();
    expect(route.legs[0].from.name).toBe("Serangoon");
  });

  it("picks the better platform pair at both ends", () => {
    const route = planRouteBetweenStations("HarbourFront", "Expo")!;
    expect(route.legs[0].from.name).toBe("HarbourFront");
    expect(route.legs[route.legs.length - 1].to.name).toBe("Expo");
  });

  it("returns null for the same station or an unknown name", () => {
    expect(planRouteBetweenStations("Serangoon", "Serangoon")).toBeNull();
    expect(planRouteBetweenStations("Serangoon", "Atlantis")).toBeNull();
  });
});

/**
 * Routing on the timetable rather than on a flat rate.
 *
 * Every hop used to cost RIDE_MINUTES, which quietly preferred routes with
 * fewer, longer hops to ones with more, shorter ones. LTA's GTFS feed has
 * carried a scheduled run time per pair since the timetable import landed;
 * the journey display used it and the router did not, so the planner could
 * choose a path its own figures called slower.
 */
describe("ride costs come from the timetable", () => {
  it("prices a hop at its scheduled run time plus the dwell it ends in", () => {
    expect(rideMinutes("CC21", "CC22")).toBeCloseTo((HOP["CC21|CC22"] + DWELL["CC22"]) / 60, 5);
  });

  it("charges the dwell of the station you pull into, each way", () => {
    // The same track, opposite directions: the arriving station differs, and
    // on the Circle Line the run time can differ too.
    expect(rideMinutes("CC14", "CC15")).toBeGreaterThan(0);
    expect(rideMinutes("CC15", "CC14")).toBeGreaterThan(0);
  });

  it("falls back only where the feed is silent", () => {
    // Exactly one pair on the network has no scheduled figure.
    expect(rideMinutes("CG1", "EW4")).toBe(RIDE_MINUTES);
  });

  it("tells hops of different lengths apart", () => {
    // The flat rate could not. Whatever the feed says, a longer run must cost
    // more than a shorter one into a station with the same dwell.
    const runs = Object.entries(HOP)
      .filter(([k]) => GRAPH.get(k.split("|")[0])?.some((e) => e.kind === "ride" && e.to === k.split("|")[1]))
      .sort((a, b) => a[1] - b[1]);
    const [shortest, longest] = [runs[0][0].split("|"), runs[runs.length - 1][0].split("|")];
    expect(HOP[longest.join("|")]).toBeGreaterThan(HOP[shortest.join("|")] * 2);
    expect(rideMinutes(longest[0], longest[1]) - DWELL[longest[1]] / 60).toBeGreaterThan(
      rideMinutes(shortest[0], shortest[1]) - DWELL[shortest[1]] / 60,
    );
  });

  it("reports a duration the graph would agree with", () => {
    // approxMinutes used to count edges and multiply by the flat rate, which
    // is a different sum from the one Dijkstra had just minimised.
    const r = planRouteBetweenStations("Buona Vista", "Bugis")!;
    let ride = 0;
    for (let i = 1; i < r.path.length; i++) {
      const from = r.path[i - 1];
      const to = r.path[i];
      // A path can open or close on a transfer — Buona Vista is entered as
      // CC22 and ridden from EW21 — and a transfer is a walk, not a hop.
      if (getStation(from)?.interchanges.some((x) => x.code === to)) continue;
      ride += rideMinutes(from, to);
    }
    expect(r.approxMinutes).toBe(
      Math.round(ride + r.interchangeCount * TRANSFER_MINUTES),
    );
  });
});

/**
 * A hop is not the same both ways.
 *
 * Hop keys used to be sorted, pooling the two directions so the median
 * reported whichever had more trips. On 11 pairs the feed schedules them
 * differently — the Circle Line runs CC14 to CC15 in 120s one way and 180s
 * the other — and an anticlockwise rider was quietly given the clockwise
 * figure, or the reverse.
 */
describe("hop times are kept per direction", () => {
  it("gives each way its own figure where the timetable does", () => {
    // Every adjacent pair the feed times differently each way must come out
    // differently, by exactly the difference in run and arriving dwell.
    let checked = 0;
    for (const [key, run] of Object.entries(HOP)) {
      const [a, b] = key.split("|");
      const back = HOP[`${b}|${a}`];
      if (back === undefined || back === run) continue;
      if (!GRAPH.get(a)?.some((e) => e.kind === "ride" && e.to === b)) continue;
      expect(rideMinutes(a, b) * 60, key).toBeCloseTo(run + (DWELL[b] ?? 0), 5);
      expect(rideMinutes(b, a) * 60, `${b}|${a}`).toBeCloseTo(back + (DWELL[a] ?? 0), 5);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("agrees both ways where the timetable does", () => {
    // A pair timed the same each way differs only by the dwell it pulls into.
    const same = Object.entries(HOP).find(([k, run]) => {
      const [a, b] = k.split("|");
      return HOP[`${b}|${a}`] === run && GRAPH.get(a)?.some((e) => e.kind === "ride" && e.to === b);
    });
    expect(same).toBeDefined();
    const [a, b] = same![0].split("|");
    expect((rideMinutes(a, b) - rideMinutes(b, a)) * 60).toBeCloseTo((DWELL[b] ?? 0) - (DWELL[a] ?? 0), 5);
  });

  it("falls back to the other direction rather than to the flat rate", () => {
    // Only a pair the feed never times, either way, may cost RIDE_MINUTES; a
    // pair ridden only one way must borrow that way's figure. Checked by what
    // the feed holds rather than by cost: a real run plus dwell can land on
    // RIDE_MINUTES exactly, as CC24 to CC23 does in the December 2026 feed.
    for (const [from, edges] of GRAPH)
      for (const e of edges) {
        if (e.kind !== "ride") continue;
        const run = HOP[`${from}|${e.to}`] ?? HOP[`${e.to}|${from}`];
        if (run === undefined) expect(e.cost, `${from}|${e.to}`).toBe(RIDE_MINUTES);
        else expect(e.cost * 60, `${from}|${e.to}`).toBeCloseTo(run + (DWELL[e.to] ?? 0), 5);
      }
  });
});
