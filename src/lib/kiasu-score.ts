/**
 * How much walking the app has actually saved you.
 *
 * Built only from figures already shown on the route screen, so it can never
 * claim more than the app has already justified. It lives entirely in the
 * browser — no account, nothing sent anywhere — which also means it is a
 * record of this device, not of you.
 */

export interface KiasuScore {
  /** Total seconds saved across every journey counted. */
  seconds: number;
  /** How many journeys contributed. */
  journeys: number;
  /** ISO date of the first journey counted, for "since" copy. */
  since: string;
}

export const EMPTY_SCORE: KiasuScore = { seconds: 0, journeys: 0, since: "" };

/**
 * Adds one journey, however many legs it has.
 *
 * Takes the figure for each leg rather than a total, because a journey with a
 * change is still one trip: counting each leg as its own journey made a single
 * Jurong East → Dhoby Ghaut plan read as two trips. The legs' savings add up.
 *
 * Pure so the accumulation rules are testable without a browser: a negative
 * or absurd figure must not be able to inflate the total, and `since` must
 * only ever be set once. A journey with no usable figure on any leg is not
 * counted at all, so the trip count never includes a plan that saved nothing
 * the route screen could justify.
 */
export function addJourney(
  score: KiasuScore,
  legSeconds: readonly number[],
  today: string,
): KiasuScore {
  // Guard the total against a bad input rather than trusting the caller. A
  // number that cannot be justified on the route screen must not appear here.
  const total = legSeconds
    .filter((s) => Number.isFinite(s) && s > 0)
    .reduce((sum, s) => sum + Math.min(Math.round(s), MAX_PER_LEG), 0);
  if (total <= 0) return score;

  return {
    seconds: score.seconds + total,
    journeys: score.journeys + 1,
    since: score.since || today,
  };
}

/**
 * No single leg may contribute more than this.
 *
 * The longest train on the network is about 140m end to end, which is under
 * two minutes of walking. Anything larger is a bug upstream, and silently
 * absorbing it would turn a wrong number into a permanent one. The cap is per
 * leg, not per journey: each change puts you on a new train, so each leg can
 * honestly save up to a train's length.
 */
export const MAX_PER_LEG = 180;

/** Whole minutes, for copy that reads better than four-figure seconds. */
export function minutes(score: KiasuScore): number {
  return Math.floor(score.seconds / 60);
}
