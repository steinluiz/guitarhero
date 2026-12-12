// Measures how a YouTube video lines up with a chart folder's own audio and
// writes the result into apps/song-catalog.ts. Shared by the admin page and
// scripts/sync-song.ts.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { align, ENVELOPE_RATE, onsetEnvelope } from "./align.ts";
import {
  type ChartFiles,
  type ChartFolder,
  decode,
  downloadAudio,
  inspectFolder,
  isEmbeddable,
  SAMPLE_RATE,
  SyncError,
} from "./media.ts";

/** Below this drift over the whole chart, a speed correction is noise. */
const NEGLIGIBLE_DRIFT_MS = 20;
/** The video may start up to this far before or after the chart audio. */
const MAX_LAG_S = 60;

export interface SyncResult {
  readonly videoId: string;
  readonly offsetMs: number;
  /** 1 when the video plays at the chart's speed. */
  readonly videoRate: number;
  /** How far the video drifts from the chart over the whole song, ms. */
  readonly driftMs: number;
  readonly windows: number;
  readonly inliers: number;
  readonly residualMs: number;
  readonly confident: boolean;
  readonly embeddable: boolean;
  readonly durationS: number;
}

/** Downloads the video's audio and lines it up with the folder's audio. */
export async function measure(
  files: ChartFiles,
  videoId: string,
  onProgress?: (message: string) => void,
): Promise<{ folder: ChartFolder; result: SyncResult }> {
  const folder = inspectFolder(files);
  const temp = await mkdtemp(join(tmpdir(), "gh-sync-"));
  try {
    const stems = await Promise.all(
      folder.stems.map(async (name, i) => {
        const path = join(temp, `stem-${i}-${name.replace(/[^\w.-]/g, "_")}`);
        await Bun.write(path, files.get(name) as Uint8Array);
        return path;
      }),
    );
    onProgress?.("Downloading the video's audio…");
    const video = await downloadAudio(videoId, temp, (attempt) =>
      onProgress?.(`YouTube refused (attempt ${attempt}), trying again…`),
    );
    onProgress?.("Comparing the audio…");
    const [chartAudio, videoAudio] = await Promise.all([
      decode(stems),
      decode([video]),
    ]);
    const chartEnv = onsetEnvelope(chartAudio, SAMPLE_RATE);
    const videoEnv = onsetEnvelope(videoAudio, SAMPLE_RATE);
    const alignment = align(chartEnv, videoEnv, MAX_LAG_S * ENVELOPE_RATE);
    if (!alignment)
      throw new SyncError(
        "Couldn't find the song in the video. Is it the same version of the song?",
      );
    const { fit, windows } = alignment;
    const durationS = chartAudio.length / SAMPLE_RATE;
    const drift = (fit.videoRate - 1) * durationS * 1000;
    const speed = Math.abs(drift) >= NEGLIGIBLE_DRIFT_MS;
    let weighted = 0,
      weight = 0;
    for (const p of fit.inliers) {
      weighted += p.lagMs * p.score;
      weight += p.score;
    }
    const inlierShare = fit.inliers.length / Math.max(1, windows.length);
    return {
      folder,
      result: {
        videoId,
        offsetMs: Math.round(speed ? fit.offsetMs : weighted / weight),
        videoRate: speed ? Number(fit.videoRate.toFixed(6)) : 1,
        driftMs: Math.round(drift),
        windows: windows.length,
        inliers: fit.inliers.length,
        residualMs: Number(fit.residualMs.toFixed(1)),
        confident: inlierShare >= 0.85 && fit.residualMs <= 25,
        embeddable: await isEmbeddable(videoId),
        durationS: Math.round(durationS),
      },
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/** The catalog entry a sync produces, as the catalog module exports it. */
export interface CatalogEntry {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly year: number;
  readonly videoId: string;
  readonly offsetMs: number;
  readonly videoRate?: number;
  readonly chart: string;
  readonly cover: string;
  readonly charter: string;
}

export function slug(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The catalog id a folder suggests: its song name. */
export function suggestId(folder: ChartFolder): string {
  return slug(folder.ini.name ?? "");
}

function syncFields(result: SyncResult, date: string): string[] {
  const rate = result.videoRate !== 1;
  return [
    `    // Synced automatically on ${date} (residual ${Math.round(result.residualMs)} ms).`,
    ...(rate
      ? [
          "    // videoRate corrects the speed difference between the video and the chart.",
        ]
      : []),
    `    offsetMs: ${result.offsetMs},`,
    ...(rate ? [`    videoRate: ${result.videoRate},`] : []),
  ];
}

/**
 * Returns the catalog source with `id` added, or with its video and sync
 * fields replaced if it already exists. Pure, so it is testable.
 */
export function editCatalog(
  source: string,
  id: string,
  folder: ChartFolder,
  result: SyncResult,
  date: string,
): { source: string; entry: CatalogEntry; added: boolean } {
  const text = source.replace(/\r\n/g, "\n");
  const fields = syncFields(result, date);
  const start = text.indexOf(`    id: "${id}",`);
  if (start >= 0) {
    // Existing song: swap the video and everything from it to the chart path.
    const videoLine = text.indexOf("    videoId: ", start);
    const end = text.indexOf("    chart: ", start);
    const close = text.indexOf("\n  },", start);
    if (videoLine < 0 || end < 0 || end > close || videoLine > end)
      throw new SyncError(
        `Couldn't understand the entry "${id}" in the catalog.`,
      );
    const block = text.slice(start, close);
    const value = (key: string) =>
      new RegExp(`\\n    ${key}: (.+),`).exec(`\n${block}`)?.[1] ?? '""';
    const edited =
      text.slice(0, videoLine) +
      [`    videoId: "${result.videoId}",`, ...fields].join("\n") +
      "\n" +
      text.slice(end);
    return {
      source: edited,
      added: false,
      entry: {
        id,
        title: JSON.parse(value("title")),
        artist: JSON.parse(value("artist")),
        album: JSON.parse(value("album")),
        year: Number(value("year")),
        videoId: result.videoId,
        offsetMs: result.offsetMs,
        ...(result.videoRate !== 1 ? { videoRate: result.videoRate } : {}),
        chart: JSON.parse(value("chart")),
        cover: JSON.parse(value("cover")),
        charter: JSON.parse(value("charter")),
      },
    };
  }
  if (!folder.cover) throw new SyncError("album.jpg or album.png is missing.");
  const ini = folder.ini;
  const year = Number.parseInt((ini.year ?? "").replace(/\D+/g, ""), 10);
  const clean = (value: string | undefined, fallback: string) =>
    (value ?? "").trim() || fallback;
  const entry: CatalogEntry = {
    id,
    title: clean(ini.name, id),
    artist: clean(ini.artist, "?"),
    album: clean(ini.album, ""),
    year: Number.isFinite(year) ? year : 0,
    videoId: result.videoId,
    offsetMs: result.offsetMs,
    ...(result.videoRate !== 1 ? { videoRate: result.videoRate } : {}),
    chart: `/songs/${id}/${folder.chartFile}`,
    cover: `/songs/${id}/${folder.cover}`,
    charter: clean(ini.charter ?? ini.frets, "?"),
  };
  const lines = [
    "  {",
    `    id: "${id}",`,
    `    title: ${JSON.stringify(entry.title)},`,
    `    artist: ${JSON.stringify(entry.artist)},`,
    `    album: ${JSON.stringify(entry.album)},`,
    `    year: ${entry.year},`,
    `    videoId: "${entry.videoId}",`,
    ...fields,
    `    chart: "${entry.chart}",`,
    `    cover: "${entry.cover}",`,
    `    charter: ${JSON.stringify(entry.charter)},`,
    "  },",
  ].join("\n");
  const close = text.lastIndexOf("\n];");
  if (close < 0)
    throw new SyncError("Couldn't find the end of the list in the catalog.");
  return {
    source: `${text.slice(0, close)}\n${lines}${text.slice(close)}`,
    entry,
    added: true,
  };
}

/**
 * Writes a measured song into the catalog: for a new song, copies the chart
 * and cover into the web app's public folder too.
 */
export async function saveToCatalog(
  paths: { catalog: string; publicSongs: string },
  id: string,
  files: ChartFiles,
  folder: ChartFolder,
  result: SyncResult,
): Promise<{ entry: CatalogEntry; added: boolean }> {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id))
    throw new SyncError(
      `Invalid id: "${id}". Use lowercase letters, numbers and hyphens.`,
    );
  if (id === "custom") throw new SyncError('"custom" is a reserved id.');
  const date = new Date().toISOString().slice(0, 10);
  const edit = editCatalog(
    await Bun.file(paths.catalog).text(),
    id,
    folder,
    result,
    date,
  );
  if (edit.added) {
    const target = join(paths.publicSongs, id);
    await mkdir(target, { recursive: true });
    for (const name of [folder.chartFile, folder.cover])
      if (name)
        await Bun.write(join(target, name), files.get(name) as Uint8Array);
  }
  await Bun.write(paths.catalog, edit.source);
  return { entry: edit.entry, added: edit.added };
}
