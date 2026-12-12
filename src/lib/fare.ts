/**
 * What a journey costs.
 *
 * Two sourced pieces, deliberately kept apart:
 *
 *   fare-distances.json  LTA's own distance for every pair of stations, from
 *                        their fare calculator.
 *   fare-bands.json      The PTC's distance-to-price table.
 *
 * Distance is track geometry and never moves; the PTC revises prices roughly
 * yearly. Splitting them means a fare revision replaces one small file and
 * touches no code.
 *
 * Every pair is stored outright rather than summed from adjacent hops. Summing
 * looks equivalent and is not: LTA rounds each hop to 0.1 km, so a ten-hop
 * journey carries ten roundings against their once-rounded figure. Measured
 * over 100 journeys that drifted up to 700 m and priced 7 of them into the
 * wrong band.
 *
 * Fares are charged on the distance between the two stations, not on the route
 * ridden — someone who goes the long way round for a seat pays the same. A
 * flat lookup is therefore the whole calculation.
 */

import distanceData from "@/data/fare-distances.json";
import bandData from "@/data/fare-bands.json";
import exceptionData from "@/data/fare-exceptions.json";
import { STATIONS } from "./stations";
import { sgIsoDate } from "./sg-time";
import {
  bandFromBands,
  priceFromBands,
  DEFAULT_FARE_TYPE,
  FARE_TYPES,
  type Band,
  type Fare,
  type FarePrice,
  type FareType,
} from "./fare-types";

// Re-exported so callers that already hold the data can take everything from
// one module; anything in a client component must import from fare-types
// directly, or the datasets below follow it into the browser bundle.
export type { Band, Fare, FarePrice, FareType } from "./fare-types";
export {
  FARE_TYPES,
  DEFAULT_FARE_TYPE,
  UNITS_PER_KM,
  formatFare,
  formatDistance,
  priceFromBands,
  bandFromBands,
} from "./fare-types";

/**
 * Every fare table we hold, oldest first: the one in force, and any the PTC
 * has announced but not yet started.
 *
 * Fares change on a date, and the page has to be right on both sides of it.
 * Holding the next table ahead of time, rather than swapping files on the
 * day, means the switch happens at Singapore midnight whether or not anyone
 * is awake to deploy it.
 */
const TABLES: { effective: string; bands: Record<FareType, Band[]> }[] = [
  { effective: bandData._source.effective, bands: bandData.bands as Record<FareType, Band[]> },
  ...((bandData as { upcoming?: { effective: string; bands: unknown }[] }).upcoming ?? []).map(
    (t) => ({ effective: t.effective, bands: t.bands as Record<FareType, Band[]> }),
  ),
].sort((a, b) => a.effective.localeCompare(b.effective));

/** The table in force on a Singapore calendar date. */
function tableOn(date: Date) {
  const today = sgIsoDate(date);
  let inForce = TABLES[0];
  for (const t of TABLES) if (t.effective <= today) inForce = t;
  return inForce;
}

/** When the fare table in force now took effect. Shown as provenance, not decoration. */
export function fareTableEffective(on: Date = new Date()): string {
  return tableOn(on).effective;
}

const PAIRS = distanceData.pairs as Record<string, number>;

/**
 * Codes that name the same physical station, collapsed to one.
 *
 * Marina Bay is NS27, CC33 and TE20; you are charged for one station, not
 * three, so the fare table is keyed by station rather than by code. Grouping
 * follows the interchange links already in stations.json and names each group
 * by its first code alphabetically, matching what the importer wrote.
 */
function buildCanonical(): Map<string, string> {
  const known = new Set(STATIONS.map((s) => s.code));
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  for (const s of STATIONS) {
    find(s.code);
    for (const i of s.interchanges) if (known.has(i.code)) union(s.code, i.code);
  }

  const groups = new Map<string, string[]>();
  for (const s of STATIONS) {
    const root = find(s.code);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(s.code);
  }

  const canonical = new Map<string, string>();
  for (const codes of groups.values()) {
    const name = [...codes].sort()[0];
    for (const c of codes) canonical.set(c, name);
  }
  return canonical;
}

const CANONICAL = buildCanonical();

/** The station a code belongs to, however the caller spells it. */
export function stationOf(code: string): string | null {
  return CANONICAL.get(code.toUpperCase()) ?? null;
}

/**
 * Distance between two stations in units of 10 m, as LTA measures it.
 *
 * Null when we have no figure — an unknown code, or a pair the import has yet
 * to reach. A caller should show no fare rather than a wrong one.
 */
export function distanceBetween(fromCode: string, toCode: string): number | null {
  const from = stationOf(fromCode);
  const to = stationOf(toCode);
  if (!from || !to) return null;
  if (from === to) return 0;
  return PAIRS[[from, to].sort().join("|")] ?? null;
}

/**
 * The band a distance falls in, priced in cents.
 *
 * Bands read "up to 3.2 km", then "3.3 - 4.2 km". Between them sits a hair of
 * distance (3.21-3.29 km) that no band names, so this takes the first band
 * whose upper bound the distance does not exceed rather than testing both
 * ends. That is what "up to" means, and it is what LTA's own calculator does:
 * the import prices every pair as it arrives and reports any disagreement.
 */
export function fareForDistance(
  units: number,
  type: FareType = DEFAULT_FARE_TYPE,
  on: Date = new Date(),
): number {
  return priceFromBands(units, tableOn(on).bands[type]);
}

/**
 * The journey priced for every fare type, or null when we cannot measure it.
 *
 * All five rather than one, because the type is a browser setting and this
 * runs on the server. The caller picks; nobody ships a table to do it.
 */
export function fareBetween(fromCode: string, toCode: string, on: Date = new Date()): Fare | null {
  const units = distanceBetween(fromCode, toCode);
  if (units === null) return null;

  const table = tableOn(on);
  const exceptions = exceptionFor(fromCode, toCode);
  const byType = {} as Record<FareType, FarePrice>;
  for (const type of FARE_TYPES) {
    const [fromKm, toKm, cents] = bandFromBands(units, table.bands[type]);
    const off = exceptions?.[type];
    byType[type] = off
      ? { cents: cents + off, band: { fromKm, toKm }, exception: off }
      : { cents, band: { fromKm, toKm } };
  }
  return { units, effective: table.effective, byType };
}

/**
 * The PTC's fare exceptions: eight pairs that pay less than their band.
 *
 * When rail fares went purely distance-based in 2016, these pairs would have
 * paid more in a year when every fare fell, so the PTC kept them a fixed few
 * cents cheaper. Nothing about the distance says so — it is a decision, not
 * geometry — which is why it is its own sourced file rather than a tweak to
 * the bands. LTA's calculator applies it to Adult and Workfare fares only.
 */
const EXCEPTIONS = exceptionData.pairs as Record<string, Partial<Record<FareType, number>>>;

function exceptionFor(fromCode: string, toCode: string) {
  const from = stationOf(fromCode);
  const to = stationOf(toCode);
  if (!from || !to || from === to) return null;
  return EXCEPTIONS[[from, to].sort().join("|")] ?? null;
}

