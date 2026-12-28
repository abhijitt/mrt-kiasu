"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Hud } from "@/components/Hud";
import { ExitPicker } from "@/components/ExitPicker";
import { LiftStatus, usePrefersLift } from "@/components/LiftStatus";
import { PlatformDiagram } from "@/components/PlatformDiagram";
import { ShareRoute } from "@/components/ShareRoute";
import { toCarPosition, type Direction } from "@/lib/doors";
import { secondsSaved } from "@/lib/walking";
import { backupDoor, doorBreakdown, fleetSource, otherWaysOut, savedWorking } from "@/lib/gao";
import { DoorSideMark, FeatureMark } from "@/components/FeatureMark";
import { useKiasuScore } from "@/lib/useKiasuScore";
import { JourneyEstimate } from "@/components/JourneyEstimate";
// fare-types, not fare: this is a client component, and fare.ts imports the
// 350 KB pair table. The server has already worked the fare out.
import type { Fare } from "@/lib/fare-types";
import type { JourneyPayload } from "@/lib/journey-data";
import { LINES, type LineCode } from "@/lib/lines";
import { useI18n, useT } from "@/i18n/I18nProvider";
import { useLineName } from "@/i18n/useLineName";
import type { MessageKey } from "@/i18n/I18nProvider";
import { useSettings } from "@/lib/settings";
import type { Landmark } from "@/lib/landmark-types";
import {
  chooseFeature,
  transferTarget,
  DEVICE_TYPES,
  type FeatureType,
  type PlatformFeature,
} from "@/lib/feature-types";

export interface LegView {
  line: LineCode;
  fromName: string;
  toName: string;
  toCode: string;
  stopNames: string[];
  direction: Direction;
  towards: string;
  /** What the front of the train says, where the feed knows. */
  headsign: string | null;
  /** False for "Clockwise" and the LRT loop services, which are not places. */
  headsignIsPlace: boolean;
  /** Every recorded feature on the platform this leg ends at. */
  features: PlatformFeature[];
  /** Which side the doors open where this leg ends. Null when unverified. */
  doorSide: { side: "left" | "right"; surveyed: boolean; layout: string | null } | null;
  /** Which side they open where it begins — this orients the diagram. */
  boardingSide: "left" | "right" | null;
}

interface Props {
  /** Everything needed to time this journey against the real timetable. */
  journey: JourneyPayload;
  /**
   * Adult card fare, priced on the server. Null when we hold no distance for
   * the pair, in which case the cost is simply not shown — the app does not
   * guess at money.
   */
  fare: Fare | null;
  originName: string;
  destinationName: string;
  destinationCode: string;
  /** Journeys ended at the destination on an average weekday, rounded. */
  destinationTaps: number | null;
  destinationExits: string[];
  destinationCodes: string[];
  destinationLandmarks: Landmark[];
  stopCount: number;
  interchangeCount: number;
  approxMinutes: number;
  legs: LegView[];
}

const ORDINALS = ["1st", "2nd", "3rd", "4th", "5th"];


function Guidance({
  feature,
  line,
  direction,
  platformCode,
  towards,
  preference,
  showPreferenceNote,
  targetMissed,
  doorSide,
  arrivalDoor,
  features,
  target,
}: {
  feature: PlatformFeature | null;
  /** Everything recorded on this platform, for naming a second way out. */
  features: PlatformFeature[];
  /** The exit or line this leg is aiming at, if any. */
  target: string | null;
  line: LineCode;
  direction: Direction;
  /** The platform this guidance is about — where the leg ends. */
  platformCode: string;
  towards: string;
  preference: FeatureType;
  showPreferenceNote: boolean;
  /**
   * The exit or line we were asked for but found nothing recorded for, already
   * labelled for display. Null when we matched it, or when none was asked for.
   */
  targetMissed: string | null;
  /** Which side the doors open where you board — it orients the diagram. */
  doorSide?: "left" | "right";
  /** The arrival note, rendered under the diagram it refers to. */
  arrivalDoor?: React.ReactNode;
}) {
  const t = useT();
  const { settings } = useSettings();
  // Per leg, because each card explains its own door.
  const [showDetails, setShowDetails] = useState(false);
  const detailsId = useId();

  if (!feature) {
    return (
      <p className="mt-3 text-sm leading-relaxed text-fg-muted">
        {t("route.noGuidance", { station: towards })}
      </p>
    );
  }

  const position = toCarPosition(feature.doorIndex, line, direction);
  const isEstimate = feature.confidence === "estimate";
  // Only estimates carry a metre offset, which is what the figure needs.
  const saved =
    feature.offsetM !== undefined ? secondsSaved(feature.offsetM, line) : null;

  const preferenceHonoured = feature.type === preference;
  const modeLabel = t(`mode.${preference}` as MessageKey);
  // What we are actually sending them to, when it is a device at all. An
  // estimate is a position rather than a thing, so it has no name here and
  // falls through to the wording about unsurveyed platforms.
  const actualDevice = (DEVICE_TYPES as readonly FeatureType[]).includes(feature.type)
    ? t(`mode.${feature.type}.target` as MessageKey)
    : null;

  const gao = settings.kiasuLevel === "gao";
  // Gao only ever adds. Everything above this line renders identically at
  // either level, so turning the setting on cannot change an existing answer.
  const breakdown = gao ? doorBreakdown(feature.doorIndex, line, direction) : null;
  const working = gao && feature.offsetM !== undefined ? savedWorking(feature.offsetM, line) : null;
  const backup = gao && !isEstimate ? backupDoor(feature.doorIndex, line) : null;
  const backupPosition = backup ? toCarPosition(backup.doorIndex, line, direction) : null;
  // Two different answers to "it's packed": one door over is for a crowd at
  // the door, another landing is for a crowd at the landing.
  const others = gao && !isEstimate ? otherWaysOut(features, feature, target, line) : [];
  const alsoHere = others.filter((o) => o.sameLanding);
  const elsewhere = others.filter((o) => !o.sameLanding).slice(0, 2);

  return (
    <div className="mt-4">
      {/* The answer, given the weight it deserves: this is the one thing the
          whole app exists to tell you. */}
      <div className="border-3 border-[var(--border)] bg-bg-sunken px-4 py-3">
        <div className="flex items-baseline gap-3">
          <span className="font-pixel text-[10px] uppercase tracking-wide text-fg-faint">
            {t("route.carWord")}
          </span>
          <span className="font-pixel text-4xl leading-none text-accent">
            {position.car}
          </span>
          <span className="font-pixel text-base text-fg-muted">
            / {position.totalCars}
          </span>
          {isEstimate ? (
            // At every level, beside the number it qualifies. About nine in
            // ten answers are estimates, and the 16 Dec review found kopi
            // stating each of them as plainly as a surveyed door: the only
            // mark was the whole-car highlight, which reads as emphasis.
            <span
              className="pixel-box-sm font-pixel ml-auto px-2 py-1 text-[10px] uppercase"
              style={{ borderColor: "var(--candidate)", color: "var(--candidate)" }}
            >
              {t("route.estimateTitle")}
            </span>
          ) : (
            <span className="font-pixel ml-auto text-xs text-fg">
              {t("route.door", {
                ordinal: ORDINALS[position.doorInCar - 1] ?? position.doorInCar,
              })}
            </span>
          )}
        </div>

        {breakdown && !isEstimate && (
          <p className="mt-1 text-xs text-fg-faint">
            {t("gao.doorIndex", {
              index: breakdown.fromFront,
              total: breakdown.total,
              // Always the front: doorBreakdown has already applied direction,
              // so fromFront is measured from the nose of the moving train
              // whichever way it happens to be pointing.
              end: t("gao.endFront"),
            })}
          </p>
        )}

        <div className="mt-2">
          <PlatformDiagram
            line={line}
            direction={direction}
            highlightDoorIndex={feature.doorIndex}
            highlightWholeCar={isEstimate}
            towards={towards}
            avatar={settings.avatar}
            skinTone={settings.skinTone}
            label={t("route.car", { car: position.car, total: position.totalCars })}
            noDataLabel={t("line.noFleetData")}
            doorSide={doorSide}
          />
        </div>

        {/* Under the picture it describes: it is a caption on the diagram, not
            a separate announcement competing with the car number above it. */}
        {arrivalDoor}

        {/* Which way the steps move, where a surveyor recorded it. Worth
            saying plainly rather than implying: down is the way out at an
            elevated platform like Paya Lebar's East West Line, and the way to
            the Downtown Line from Bayfront's Circle Line platform. Someone
            told only "escalator" would look for the up one and not find it. */}
        {feature.type === "escalator" && feature.travel && (
          <p className="mt-1 text-xs text-fg-muted">
            {t(`route.travel.${feature.travel}` as MessageKey)}
          </p>
        )}
      </div>

      {/* Gao only, by request. Both notes below say the answer above is not the
          one that was asked for — the preference could not be honoured, or
          nothing on this platform is recorded as serving the target. With no
          platform surveyed yet the first fires on every leg, so in kopi every
          answer is now an unlabelled estimate. */}
      {gao && showPreferenceNote && (
        <p className="mt-3 flex flex-wrap items-center gap-2">
          <span
            className="pixel-box-sm px-2 py-1.5 text-xs leading-snug"
            style={
              preferenceHonoured
                ? { borderColor: "var(--verified)", color: "var(--verified)" }
                : { borderColor: "var(--candidate)" }
            }
          >
            {preferenceHonoured
              ? t("route.preferenceApplied", { mode: modeLabel })
              : actualDevice
                ? // The platform IS surveyed — it just has something else on
                  // it. Saying "needs a surveyed platform" here would be false.
                  t("route.preferenceOther", { mode: modeLabel, actual: actualDevice })
                : t("route.preferenceUnavailable", { mode: modeLabel })}
          </span>
          {/* Next to the sentence it acts on, and pointed at the setting
              rather than the top of a long page. It used to sit after the
              survey invitation, where "Change" read as an offer to change
              that. */}
          <Link href="/settings#head-for" className="text-xs text-fg-muted underline">
            {t("route.changePreference")}
          </Link>
        </p>
      )}

      {/* Refusing to imply a targeted answer. Several escalators can sit on one
          platform serving different places; if none is recorded as serving the
          one you asked for, picking the first is a guess and is labelled one.

          Not where the answer is already an estimate. "Nothing is recorded as
          leading to the Thomson-East Coast Line" is true of a platform where
          nothing is recorded at all, and saying it beneath a note that says
          the platform is unsurveyed is the same fact for the third time. */}
      {gao && targetMissed && !isEstimate && (
        // The paragraph IS the box. A bordered <span> is inline, so its border
        // splits down the middle when the text wraps — which this text always
        // does on a phone. Every other box in here escapes that by sitting in
        // a flex parent; this one has no siblings to justify one.
        <p
          className="pixel-box-sm mt-3 px-2 py-1.5 text-xs leading-snug"
          style={{ borderColor: "var(--candidate)" }}
        >
          {t("route.targetUnknown", { target: targetMissed })}
        </p>
      )}

      {/* Why this door is worth walking to, how the figure was arrived at, and
          where it came from — all explanation, all behind the question mark.
          The backup door stays outside it: that is an alternative to act on,
          not a derivation to read. */}
      {gao && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => setShowDetails((open) => !open)}
            aria-expanded={showDetails}
            aria-controls={detailsId}
            aria-label={t("trip.detailsLabel")}
            className="pixel-btn font-pixel min-h-11 w-11 shrink-0 text-[13px]"
          >
            ?
          </button>
        </div>
      )}

      {gao && showDetails && (
        <div id={detailsId} className="mt-2 flex flex-col gap-3">
          {saved !== null && saved > 5 && (
            <div className="pixel-box-sm p-3">
              <p className="font-pixel text-[10px] uppercase text-fg-muted">
                {t("saved.title")}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-fg">
                {t("saved.body", { seconds: saved })}
              </p>
              <p className="mt-1 text-xs text-fg-faint">{t("saved.caveat")}</p>
            </div>
          )}

          {working && (
            <div className="pixel-box-sm p-3">
              <p className="font-pixel text-[10px] uppercase text-fg-muted">
                {t("gao.workingTitle")}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-fg">
                {t("gao.workingBody", {
                  length: working.lengthM,
                  half: working.halfM,
                  offset: Math.abs(working.offsetM),
                  saved: working.savedM,
                  speed: working.speedMs,
                })}
              </p>
              {working.rawOffsetM !== undefined && (
                <p className="mt-1 text-xs leading-relaxed text-fg-faint">
                  {t("gao.clamped", { raw: Math.abs(working.rawOffsetM), half: working.halfM })}
                </p>
              )}
            </div>
          )}

          {fleetSource(line) && (
            <div className="pixel-box-sm p-3">
              <p className="font-pixel text-[10px] uppercase text-fg-muted">
                {t("gao.sourceTitle")}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-fg-faint">{fleetSource(line)}</p>
              <p className="mt-1 text-xs leading-relaxed text-fg-faint">{feature.sourceNote}</p>
            </div>
          )}
        </div>
      )}

      {((backup && backupPosition) || elsewhere.length > 0) && (
        <div className="pixel-box-sm mt-3 p-3">
          <p className="font-pixel text-[10px] uppercase text-fg-muted">
            {t("gao.backupTitle")}
          </p>
          {backup && backupPosition && (
            <p className="mt-2 text-sm leading-relaxed text-fg">
              {t("gao.backupBody", {
                car: backupPosition.car,
                ordinal: ORDINALS[backupPosition.doorInCar - 1] ?? backupPosition.doorInCar,
                loss: backup.extraSeconds,
              })}
            </p>
          )}
          {/* The device beside the one we sent you to. Quiet, because it is
              the same walk — worth knowing, not worth deciding on. */}
          {alsoHere.length > 0 && (
            <p className="mt-1 text-xs leading-relaxed text-fg-faint">
              {alsoHere
                .map((o) => t("gao.alsoHere", { device: t(`mode.${o.feature.type}` as MessageKey) }))
                .join(" ")}
            </p>
          )}
          {/* The other landing. This is the one worth walking to when the
              crowd is not at your door but at the escalator itself. */}
          {elsewhere.map((o) => {
            const at = toCarPosition(o.feature.doorIndex, line, direction);
            return (
              <p
                key={`${o.feature.type}-${o.feature.doorIndex}`}
                className="mt-2 text-sm leading-relaxed text-fg-muted"
              >
                {t(o.longWay ? "gao.otherWayLong" : "gao.otherWay", {
                  device: t(`mode.${o.feature.type}` as MessageKey),
                  car: at.car,
                  ordinal: ORDINALS[at.doorInCar - 1] ?? at.doorInCar,
                  loss: o.extraSeconds,
                })}
              </p>
            );
          })}
        </div>
      )}

      {/* Kopi carries the answer and little around it, but not so little that
          a guess reads as a fact: one plain line says the car is a best guess.
          Verified answers need no line there, since the car number already
          reads as certain and is. Gao keeps the full explanation below. */}
      {!gao ? (
        isEstimate ? (
          <p className="mt-2 text-xs leading-relaxed text-fg-muted">
            {t("route.estimateKopi")}
          </p>
        ) : null
      ) : isEstimate ? (
        <p className="mt-2 text-xs leading-relaxed text-fg-faint">
          <span className="font-pixel uppercase" style={{ color: "var(--candidate)" }}>
            {t("route.estimateTitle")}
          </span>{" "}
          {t("route.estimateBody", {
            exit: feature.leadsTo.length
              ? t("route.exitLabel", { code: feature.leadsTo[0] })
              : t("route.estimateExitFallback"),
          })}{" "}
          {/* Attached to "not surveyed" rather than to the note above about
              the preference. This is the sentence that names the gap, and the
              person reading it is about to stand on the platform that would
              close it. */}
          <Link
            href={`/survey/${platformCode}/${direction}`}
            className="underline"
            style={{ color: "var(--accent)" }}
          >
            {t("route.surveyThisPlatform")}
          </Link>
        </p>
      ) : (
        <p className="mt-2 text-xs text-fg-muted">
          {feature.verifiedAt
            ? t("route.verifiedOn", { date: feature.verifiedAt })
            : t("route.verified")}
        </p>
      )}
    </div>
  );
}

export function RouteScreen(p: Props) {
  const { t, locale } = useI18n();
  const lineName = useLineName();
  const { settings, loaded } = useSettings();
  // The chosen exit lives in the address, so a copied link (?exit=B) opens
  // with that exit picked. A code the station does not have is ignored rather
  // than shown as a choice nobody can make.
  const searchParams = useSearchParams();
  const linkedExit = searchParams.get("exit");
  const selectedExit =
    p.destinationExits.find((code) => code.toUpperCase() === linkedExit?.toUpperCase()) ?? null;
  function setSelectedExit(code: string | null) {
    const url = new URL(window.location.href);
    if (code) url.searchParams.set("exit", code);
    else url.searchParams.delete("exit");
    // replaceState, not push: picking exits is not a trail Back should walk.
    // Next syncs useSearchParams with it, so this re-renders the advice.
    window.history.replaceState(null, "", url);
  }

  const preference = settings.preferredExitMode;
  const prefersLift = usePrefersLift();
  const { record } = useKiasuScore();

  // One axis. On the last leg you are heading for an exit; at an
  // interchange you are heading for the next line. The data no longer
  // distinguishes the two, so neither does the lookup — an escalator
  // recorded as serving both is found by either question.
  //
  // The next line is asked for with its direction, because at a
  // stacked interchange the two directions are different levels
  // reached by different escalators. A record naming only the line
  // still answers, so this narrows nothing that was not recorded.
  //
  // A function rather than inline in the cards, because the kiasu score
  // needs the same answer for every leg at once.
  function planLeg(i: number, exit: string | null) {
    const leg = p.legs[i];
    const isFinalLeg = i === p.legs.length - 1;
    const nextLeg = p.legs[i + 1];
    const target = isFinalLeg
      ? exit
      : nextLeg
        ? transferTarget(nextLeg.line, nextLeg.direction)
        : null;
    const targeted = target ? chooseFeature(leg.features, preference, target) : null;
    const feature = targeted ?? chooseFeature(leg.features, preference, null);
    return { target, targeted, feature };
  }

  /**
   * What choosing an exit changed, said where the choice is made.
   *
   * The exit list sits below every leg card, so the car it re-targets is a
   * screen or more above it. The 16 Dec review tapped exits and saw nothing
   * change, though the last card had moved: from Jurong East, Dhoby Ghaut's
   * Exit D is car 1 and Exit C car 3. This line answers in place, and is a
   * live region so a screen reader hears the new car too.
   */
  let exitResult: string | null = null;
  const lastIndex = p.legs.length - 1;
  const lastLeg = p.legs[lastIndex];
  if (selectedExit && lastLeg) {
    const exit = t("route.exitLabel", { code: selectedExit });
    const { targeted } = planLeg(lastIndex, selectedExit);
    if (targeted) {
      const at = toCarPosition(targeted.doorIndex, lastLeg.line, lastLeg.direction);
      exitResult = t(
        targeted.confidence === "estimate" ? "route.exitResultEstimate" : "route.exitResult",
        { exit, car: at.car, total: at.totalCars },
      );
    } else {
      exitResult = t("route.exitResultMissed", { exit });
    }
  }

  // The whole route counts as one trip, made of what each leg saves. It waits
  // for settings to load, so the figure uses the commuter's own preference
  // rather than the default, and is keyed on the route alone: a settings tweak
  // or a language switch must not count the same walk again.
  const routeKey = `${p.originName}|${p.destinationName}`;
  useEffect(() => {
    if (!loaded) return;
    const legSeconds = p.legs.map((leg, i) => {
      const { feature } = planLeg(i, null);
      return feature?.offsetM !== undefined ? (secondsSaved(feature.offsetM, leg.line) ?? 0) : 0;
    });
    record(routeKey, legSeconds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, loaded]);

  return (
    <div className="min-h-dvh">
      <Hud
        title={`${p.originName} → ${p.destinationName}`}
        backHref="/"
        accentVar={p.legs[0] ? LINES[p.legs[0].line].colorVar : undefined}
      />

      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 pb-16 pt-5">
      <header>
        <div className="flex flex-wrap gap-2">
          <span className="pixel-box-sm font-pixel px-3 py-1.5 text-xs">
            {t(p.stopCount === 1 ? "route.stop" : "route.stops", { count: p.stopCount })}
          </span>
          {/* A direct ride says nothing about changes: "0 changes" is a chip
              spent telling you that nothing happened. */}
          {p.interchangeCount > 0 && (
            <span className="pixel-box-sm font-pixel px-3 py-1.5 text-xs">
              {t(p.interchangeCount === 1 ? "route.change" : "route.changes", {
                count: p.interchangeCount,
              })}
            </span>
          )}
          {selectedExit && (
            <span
              className="pixel-box-sm font-pixel px-3 py-1.5 text-xs"
              style={{ background: "var(--accent)", color: "var(--accent-fg)" }}
            >
              {t("route.targetingExit", { code: selectedExit })}
            </span>
          )}
        </div>
        <div className="mt-3">
          <JourneyEstimate
            legs={p.journey.legs}
            hops={p.journey.hops}
            hopSeconds={p.journey.hopSeconds}
            dwellSeconds={p.journey.dwellSeconds}
            departures={p.journey.departures}
            day={p.journey.day}
            transferWalkMinutes={p.journey.transferWalkMinutes}
            transferMeasured={p.journey.transferMeasured}
            fare={p.fare}
          />
        </div>
        {/* Keyed on the exit, so "copied" clears once the link it means is old. */}
        <ShareRoute
          key={selectedExit}
          title={`${p.originName} → ${p.destinationName}`}
          exit={selectedExit}
        />
      </header>

      {p.legs.map((leg, i) => {
        const isFinalLeg = i === p.legs.length - 1;
        const nextLeg = p.legs[i + 1];
        const line = LINES[leg.line];
        const { target, targeted, feature } = planLeg(i, selectedExit);
        const targetMissed =
          target && !targeted && feature
            ? isFinalLeg
              ? t("route.exitLabel", { code: target })
              : lineName(nextLeg.line)
            : null;

        return (
          <section key={`${leg.fromName}-${leg.toName}-${i}`} className="pixel-box anim-enter p-4">
            <div className="flex items-center gap-3">
              <span
                className="font-pixel flex h-10 w-14 shrink-0 items-center justify-center border-2 border-[var(--border)] text-[11px]"
                style={{ background: `var(${line.colorVar})`, color: `var(${line.inkVar})` }}
              >
                {line.shortName}
              </span>
              {/* Four lines became two, on the pattern the summary above uses:
                  the thing you want, then its label underneath.

                  "Leg 1" was the largest type in the card and the least worth
                  reading — the cards are in order and the heading below says
                  whether you are changing or getting out. Where you are riding
                  from and to is what makes one card different from the next,
                  so it is the title now.

                  The headsign is gone from here and not lost: it is drawn at
                  the nose of the train forty pixels below, where it is checked
                  against the platform sign. It was in both places.

                  No "via" list, as before. On a long leg it ran to several
                  lines of station names for something a commuter does not
                  read, and the strip map above the door has it. */}
              <div className="min-w-0">
                <p className="text-base leading-snug text-fg">
                  {leg.fromName} → {leg.toName}
                </p>
                <p className="font-pixel mt-1 text-[9px] uppercase leading-relaxed text-fg-muted">
                  {lineName(leg.line)}
                  {" · "}
                  {t(leg.stopNames.length === 0 ? "route.stop" : "route.stops", {
                    count: leg.stopNames.length + 1,
                  })}
                </p>
              </div>
            </div>

            {/* The device is named and drawn. Scanning three legs for "which
                one is the lift", a word in a row of identical rows is slower
                to find than the only picture of a lift on the page. */}
            <p className="font-pixel mt-4 flex items-center gap-2 text-xs uppercase text-fg-muted">
              {isFinalLeg && (
                <FeatureMark type={preference} size={14} className="shrink-0 text-fg" />
              )}
              <span>
                {isFinalLeg
                  ? // Named once an exit is chosen and something leads there, so
                    // the heading changes with the car under it. Left alone when
                    // nothing does: the car below is then the default answer,
                    // and calling it the way to that exit would be false.
                    selectedExit && targeted
                    ? t("route.standHereForExit", {
                        exit: t("route.exitLabel", { code: selectedExit }),
                      })
                    : t("route.standHereFor", {
                        target: t(`mode.${preference}.target` as MessageKey),
                      })
                  : t("route.standHereChange", {
                      line: nextLeg ? lineName(nextLeg.line) : "",
                    })}
              </span>
            </p>

            <Guidance
              feature={feature}
              line={leg.line}
              direction={leg.direction}
              // The label sits at the nose of the drawn train with a direction
              // arrow, which is a headsign by construction — so it should say
              // what the real one says. It also has to agree with the line
              // above it: showing "towards Marina South Pier" in the text and
              // "Ang Mo Kio →" on the picture of the same train is worse than
              // either alone. Falls back where the feed has no headsign.
              towards={leg.headsign ?? (isFinalLeg ? leg.toName : leg.towards)}
              preference={preference}
              platformCode={leg.toCode}
              showPreferenceNote={loaded}
              targetMissed={targetMissed}
              features={leg.features}
              target={target}
              doorSide={leg.boardingSide ?? undefined}
              arrivalDoor={
                settings.kiasuLevel === "gao" && leg.doorSide ? (
                  <p
                    className="mt-2 px-1 text-xs leading-relaxed text-fg-muted"
                    title={
                      leg.doorSide.surveyed
                        ? t("doors.surveyed")
                        : leg.doorSide.layout
                          ? t("doors.implied", {
                              layout: t(`layout.${leg.doorSide.layout}` as MessageKey),
                            })
                          : undefined
                    }
                  >
                    <DoorSideMark
                      side={leg.doorSide.side}
                      className="mr-1.5 inline-block align-[-0.2em]"
                      style={{ color: "var(--verified)" }}
                    />
                    <span style={{ color: "var(--verified)" }}>
                      {t(leg.doorSide.side === "left" ? "doors.left" : "doors.right")}
                    </span>{" "}
                    {t("doors.onArrival", { station: leg.toName })}
                  </p>
                ) : null
              }
            />
          </section>
        );
      })}

      {/* The heading goes with it. LiftStatus renders nothing unless the lift
          is your preference, and a bare "Lift status" box with no status under
          it reads as broken rather than as not applicable. */}
      {prefersLift && (
        <section className="pixel-box p-4">
          <h2 className="font-pixel text-xs uppercase text-fg-muted">{t("lift.title")}</h2>
          <LiftStatus
            stationCodes={p.destinationCodes}
            stationName={p.destinationName}
            emphasise
          />
        </section>
      )}

      <section className="pixel-box p-4">
        <h2 className="font-pixel text-xs uppercase text-fg-muted">
          {t("exit.chooseHeading")}
        </h2>
        <p className="mt-2 text-sm text-fg-muted">
          {t("route.exitsAt", { station: p.destinationName })}
        </p>
        {/* Tap-outs here, where the station page quotes tap-ins. This page
            knows which way the reader is travelling, so it can use the half
            of the figure that is about them: they are arriving, and the
            people they will be among are the ones getting off. */}
        {p.destinationTaps !== null && (
          <p className="mt-1 text-sm leading-relaxed text-fg-muted">
            {t("route.tapsOut", { count: p.destinationTaps.toLocaleString(locale) })}
          </p>
        )}
        <div className="mt-3">
          {p.destinationExits.length > 0 ? (
            <>
              <ExitPicker
                exits={p.destinationExits}
                landmarks={p.destinationLandmarks}
                selected={selectedExit}
                onSelect={setSelectedExit}
              />
              {/* Always rendered, so the live region exists before the first
                  choice and a screen reader announces the change into it. */}
              <p aria-live="polite" className="mt-3 text-sm leading-relaxed text-fg empty:hidden">
                {exitResult}
              </p>
            </>
          ) : (
            <p className="text-sm text-fg-muted">{t("route.noExits")}</p>
          )}
        </div>
        <Link
          href={`/station/${p.destinationCode}`}
          className="pixel-btn font-pixel mt-4 block px-4 py-3 text-center text-xs uppercase"
        >
          {t("route.aboutStation", { station: p.destinationName })}
        </Link>
      </section>
        <Link
          href={`/report?subject=${encodeURIComponent(`${p.originName} → ${p.destinationName}`)}`}
          className="font-pixel self-start text-[11px] uppercase text-fg-muted underline"
        >
          {t("report.link")}
        </Link>
      </main>
    </div>
  );
}
