/**
 * Says whether LTA has published a newer train timetable than the one in
 * src/data/train-times.json. Reads only; it changes no file.
 *
 * LTA republishes GTFS Schedule (Train) with a new validity window, and the
 * one imported runs out on its feed_end_date. This compares the published
 * feed's timestamp and end date with what was imported, so a daily run can
 * say "re-import now" the day it appears.
 *
 *   npm run check:times
 *
 * Exit 0 with "NEW FEED" when a newer feed is out, "No new feed" otherwise;
 * exit 1 when DataMall cannot be read.
 */

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { loadEnvLocal } from "./load-env.mjs";

loadEnvLocal();

const KEY = process.env.LTA_ACCOUNT_KEY;
if (!KEY) {
  console.error("LTA_ACCOUNT_KEY is not set.");
  process.exit(1);
}

const ENDPOINT = "https://datamall2.mytransport.sg/ltaodataservice/GTFSScheduleTrain";
const current = JSON.parse(
  readFileSync(new URL("../src/data/train-times.json", import.meta.url), "utf8"),
)._source;

const res = await fetch(ENDPOINT, { headers: { AccountKey: KEY, accept: "application/json" } });
if (!res.ok) {
  console.error(`DataMall responded ${res.status}`);
  process.exit(1);
}
const { link, timestamp } = (await res.json()).value[0];

// feed_info.txt holds the window; it is the only file needed from the zip.
const dir = await mkdtemp(join(tmpdir(), "gtfs-check-"));
let validFrom = null;
let validUntil = null;
try {
  const zipPath = join(dir, "gtfs.zip");
  await writeFile(zipPath, Buffer.from(await (await fetch(link)).arrayBuffer()));
  const info = execFileSync("unzip", ["-p", zipPath, "feed_info.txt"], { encoding: "utf8" });
  const [header, row] = info.trim().split(/\r?\n/).map((l) => l.split(","));
  const field = (name) => row?.[header.indexOf(name)] ?? "";
  const iso = (d) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null);
  validFrom = iso(field("feed_start_date"));
  validUntil = iso(field("feed_end_date"));
} finally {
  await rm(dir, { recursive: true, force: true });
}

const newer =
  (validUntil && validUntil > current.feedValidUntil) ||
  (timestamp && new Date(timestamp) > new Date(current.feedTimestamp));

console.log(`Imported:  feed of ${current.feedTimestamp}, valid ${current.feedValidFrom} to ${current.feedValidUntil}`);
console.log(`Published: feed of ${timestamp}, valid ${validFrom} to ${validUntil}`);
console.log(newer ? "NEW FEED: run npm run import:times" : "No new feed yet.");
