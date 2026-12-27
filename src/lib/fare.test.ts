import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  distanceBetween,
  fareBetween,
  fareForDistance,
  formatDistance,
  formatFare,
  FARE_TYPES,
} from "./fare";
import { stationOf } from "./fare";
import { STATIONS } from "./stations";
import distances from "@/data/fare-distances.json";

// The prices in this file are the PTC's table effective 26 December 2026
// (Fare Review Exercise 2026, Annex B). The clock is fixed inside its life so
// that holding the next revision in "upcoming" ahead of time does not start
// failing these with nothing wrong.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-15T12:00:00+08:00"));
});
afterAll(() => {
  vi.useRealTimers();
});

/**
 * Fares are the one figure on the page that a commuter can check against the
 * card reader, so these are anchored to journeys whose distance and price LTA
 * itself returned, not to numbers this code produced.
 */

describe("distance between stations", () => {
  it("matches LTA for a journey they priced for us", () => {
    // LTA's fare calculator: Admiralty (NS10) to Ang Mo Kio (NS16),
    // distance 1330 (13.30 km), fare 202 cents.
    expect(distanceBetween("NS10", "NS16")).toBe(1330);
  });

  it("is zero for a station to itself", () => {
    expect(distanceBetween("NS10", "NS10")).toBe(0);
  });

  it("does not charge for crossing an interchange", () => {
    // Marina Bay is NS27, CC33 and TE20 — one station, three codes. Walking
    // between its platforms is not travel.
    expect(distanceBetween("NS27", "CC33")).toBe(0);
    expect(distanceBetween("NS27", "TE20")).toBe(0);
  });

  it("is symmetric", () => {
    // You are charged the same going home as coming.
    expect(distanceBetween("EW4", "NS1")).toBe(distanceBetween("NS1", "EW4"));
  });

  it("does not depend on which code names the station", () => {
    // Marina Bay answers to NS27, CC33 and TE20, and the fare from Admiralty
    // is one journey however the caller spells the destination.
    const viaNs = distanceBetween("NS10", "NS27");
    expect(distanceBetween("NS10", "CC33")).toBe(viaNs);
    expect(distanceBetween("NS10", "TE20")).toBe(viaNs);
  });

  it("returns null for a station we do not know", () => {
    expect(distanceBetween("NS10", "ZZ99")).toBeNull();
  });

  it("knows a distance for every station from every other", () => {
    // A missing pair shows on the page as a blank fare rather than a crash, so
    // nothing else would catch it. This is the check that the import finished.
    //
    // The total is pinned deliberately: when a station opens this test fails,
    // which is the reminder to re-run `npm run import:fares` for its pairs.
    const stations = [...new Set(STATIONS.map((s) => stationOf(s.code)!))];
    const missing: string[] = [];
    for (let i = 0; i < stations.length; i++) {
      for (let j = i + 1; j < stations.length; j++) {
        if (distanceBetween(stations[i], stations[j]) === null) {
          missing.push(`${stations[i]}|${stations[j]}`);
        }
      }
    }
    expect({ missing: missing.length, of: (stations.length * (stations.length - 1)) / 2 })
      .toEqual({ missing: 0, of: 16836 });
  });
});

describe("pricing a distance", () => {
  it("prices the band a distance falls in", () => {
    // PTC adult card: up to 3.2 km is $1.40; 13.3-14.2 km is $2.15.
    expect(fareForDistance(320, "adult")).toBe(140);
    expect(fareForDistance(1330, "adult")).toBe(215);
  });

  it("prices a journey LTA measured from the band it falls in", () => {
    // The whole model in one line: our distance, their price. The band comes
    // along so the route screen can show its working without importing the
    // table, and it is worth pinning — a fare is only checkable if you can see
    // which row of the table produced it.
    const fare = fareBetween("NS10", "NS16")!;
    expect(fare.units).toBe(1330);
    expect(fare.effective).toBe("2026-12-26");
    expect(fare.byType.adult).toEqual({ cents: 215, band: { fromKm: 13.3, toKm: 14.2 } });
  });

  it("prices every fare type, since the server cannot see which card you hold", () => {
    const fare = fareBetween("NS10", "NS16")!;
    expect(Object.keys(fare.byType).sort()).toEqual([...FARE_TYPES].sort());
    // Concessions flatten above 7.2 km, so a 13.3 km journey sits on their
    // top band while the adult fare is still climbing.
    expect(fare.byType.student.cents).toBe(83);
    expect(fare.byType.senior.cents).toBe(112);
    expect(fare.byType.adult.cents).toBeGreaterThan(fare.byType.workfare.cents);
  });

  it("names the open-ended top band without an upper bound", () => {
    // Tuas Link to Changi Airport, the longest journey on the network.
    const fare = fareBetween("EW33", "CG2")!;
    expect(fare.units).toBe(4770);
    expect(fare.byType.adult.band.toKm).toBeNull();
    expect(fare.byType.adult.cents).toBe(270);
  });

  it("puts the gap between bands in the higher band", () => {
    // Bands read "up to 3.2 km" then "3.3 - 4.2 km", so 3.25 km is named by
    // neither. "Up to" decides it: the first band it does not exceed.
    expect(fareForDistance(325, "adult")).toBe(fareForDistance(330, "adult"));
  });

  it("holds the top band open", () => {
    // 40.2 km exactly is still the "39.3 - 40.2 km" band; it is the metre
    // past it that tips into "over 40.2 km", and everything beyond costs the
    // same however far you go.
    expect(fareForDistance(4020, "adult")).toBe(269);
    expect(fareForDistance(4021, "adult")).toBe(270);
    expect(fareForDistance(99999, "adult")).toBe(270);
  });

  it("never falls as the journey gets longer", () => {
    let previous = 0;
    for (let units = 0; units <= 5000; units += 10) {
      const cents = fareForDistance(units, "adult");
      expect(cents).toBeGreaterThanOrEqual(previous);
      previous = cents;
    }
  });

  it("flattens concession fares above 7.2 km", () => {
    // Student, senior and disabilities tables stop at 7.2 km by design.
    for (const type of ["student", "senior", "disabilities"] as const) {
      // Same boundary reading as the adult top band: 7.2 km is the last
      // banded price, and anything past it is the flat one.
      expect(fareForDistance(721, type)).toBe(fareForDistance(4000, type));
    }
  });

  it("never charges a concession more than an adult", () => {
    for (const type of FARE_TYPES) {
      if (type === "adult") continue;
      for (let units = 0; units <= 4500; units += 250) {
        expect(fareForDistance(units, type)).toBeLessThanOrEqual(fareForDistance(units, "adult"));
      }
    }
  });
});

describe("formatting", () => {
  it("writes money without floating point", () => {
    expect(formatFare(202)).toBe("$2.02");
    expect(formatFare(128)).toBe("$1.28");
    expect(formatFare(100)).toBe("$1.00");
  });

  it("writes distance at the one decimal LTA publishes", () => {
    expect(formatDistance(1330)).toBe("13.3 km");
    expect(formatDistance(40)).toBe("0.4 km");
  });
});

/**
 * The PTC's 2016 fare exceptions. Their reply of 2026-09-25 worked Bishan to
 * Toa Payoh through: 2.1 km, the up-to-3.2 km band, less 4 cents. The
 * discount is per pair and does not move with the table; the band under it
 * does, so it is $1.36 adult under the 26 December 2026 fares.
 */
describe("fare exceptions", () => {
  it("charges Bishan to Toa Payoh the band less the PTC's discount", () => {
    const fare = fareBetween("NS17", "NS19")!;
    expect(fare.byType.adult.cents).toBe(136);
    expect(fare.byType.adult.exception).toBe(-4);
  });

  it("finds the exception whichever code names the station, either way round", () => {
    for (const [a, b] of [["CC15", "NS19"], ["NS19", "NS17"], ["NS19", "CC15"]]) {
      expect(fareBetween(a, b)!.byType.adult.cents, `${a}-${b}`).toBe(136);
    }
  });

  it("discounts Workfare too, and leaves the other concessions on their band", () => {
    const fare = fareBetween("NS17", "NS19")!;
    expect(fare.byType.workfare.exception).toBe(-4);
    for (const type of ["student", "senior", "disabilities"] as const) {
      expect(fare.byType[type].exception, type).toBeUndefined();
    }
  });

  it("keeps the working honest: band price plus the exception is the price", () => {
    const fare = fareBetween("EW19", "NS22")!;
    const p = fare.byType.adult;
    expect(p.cents - p.exception!).toBe(fareForDistance(fare.units, "adult"));
    expect(p.exception).toBe(-6);
  });

  it("explains every fare LTA's calculator disagreed with the band table on", () => {
    // Recorded by the import from LTA's own fares, beside the band price of
    // the table in force that day. What LTA took off the band then is what
    // the exception must take off today's band.
    for (const m of distances._fareMismatches ?? []) {
      const [a, b] = m.pair.split("|");
      const p = fareBetween(a, b)!.byType.adult;
      expect(p.exception, m.pair).toBe(m.theirs - m.ours);
      expect(p.cents, m.pair).toBe(fareForDistance(m.units, "adult") + (m.theirs - m.ours));
    }
  });

  it("touches no other pair", () => {
    // Bishan to Novena shares a station with an exception and has none.
    expect(fareBetween("NS17", "NS20")!.byType.adult.exception).toBeUndefined();
  });
});
