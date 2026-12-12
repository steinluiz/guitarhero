import { chartId, DIFFICULTIES, parseChartAsset } from "@gh/charts";
import type { Chart, Difficulty } from "@gh/engine";
import {
  type CustomChartUpload,
  MAX_MESSAGE_BYTES,
  type Song,
} from "@gh/protocol";
import { SONGS } from "../../../song-catalog.ts";

export interface PreparedChart {
  readonly chart: Chart;
  readonly chartId: string;
}

export interface RoomSong {
  readonly song: Song;
  readonly charts: Readonly<Partial<Record<Difficulty, PreparedChart>>>;
}

async function prepareCharts(
  charts: Readonly<Partial<Record<Difficulty, Chart>>>,
) {
  const prepared: Partial<Record<Difficulty, PreparedChart>> = {};
  await Promise.all(
    DIFFICULTIES.map(async ({ id }) => {
      const chart = charts[id];
      if (chart?.notes.length)
        prepared[id] = { chart, chartId: await chartId(chart) };
    }),
  );
  return prepared;
}

type CatalogSong = Pick<
  (typeof SONGS)[number],
  "id" | "title" | "artist" | "cover" | "videoId" | "offsetMs" | "chart"
>;

/** Reads a web asset by its site path, such as `/songs/x/notes.mid`. */
export type ReadAsset = (path: string) => Promise<ArrayBuffer>;

/** Reads and prepares one catalog song's charts from the web assets. */
export async function loadCatalogSong(
  { id, title, artist, cover, videoId, offsetMs, chart }: CatalogSong,
  readAsset: ReadAsset,
): Promise<RoomSong> {
  const { charts } = parseChartAsset(chart, await readAsset(chart));
  return {
    song: { id, title, artist, cover, videoId, offsetMs, custom: false },
    charts: await prepareCharts(charts),
  };
}

export async function loadCatalog(
  readAsset: ReadAsset,
): Promise<Map<string, RoomSong>> {
  const entries = await Promise.all(
    SONGS.map(
      async (song) =>
        [song.id, await loadCatalogSong(song, readAsset)] as const,
    ),
  );
  return new Map(entries);
}

export async function prepareCustomSong(
  upload: CustomChartUpload,
): Promise<RoomSong> {
  const { charts, ...metadata } = upload;
  return {
    song: { ...metadata, id: "custom", custom: true },
    charts: await prepareCharts(charts),
  };
}

export function customChartBytes({ charts }: CustomChartUpload): number | null {
  let total = 0;
  for (const chart of Object.values(charts)) {
    const bytes = new TextEncoder().encode(JSON.stringify(chart)).byteLength;
    // Leave room for metadata in the load frame.
    if (bytes > MAX_MESSAGE_BYTES - 1024) return null;
    total += bytes;
  }
  return total;
}
