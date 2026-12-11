import { chartId, DIFFICULTIES, parseMidiFile } from "@gh/charts";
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

export async function loadCatalog(
  assets: URL,
): Promise<ReadonlyMap<string, RoomSong>> {
  const entries = await Promise.all(
    SONGS.map(
      async ({ id, title, artist, cover, videoId, offsetMs, chart }) => {
        const { charts } = parseMidiFile(
          await Bun.file(new URL(chart.slice(1), assets)).arrayBuffer(),
        );
        return [
          id,
          {
            song: {
              id,
              title,
              artist,
              cover,
              videoId,
              offsetMs,
              custom: false,
            },
            charts: await prepareCharts(charts),
          },
        ] as const;
      },
    ),
  );
  return new Map(entries);
}

export async function prepareCustomSong(
  upload: CustomChartUpload,
): Promise<RoomSong | undefined> {
  const { charts, ...metadata } = upload;
  const prepared = await prepareCharts(charts);
  // A selected chart travels in its own load frame with match metadata added.
  const encoder = new TextEncoder();
  if (
    Object.values(prepared).some(
      ({ chart }) =>
        encoder.encode(JSON.stringify(chart)).byteLength >
        MAX_MESSAGE_BYTES - 1024,
    )
  )
    return undefined;
  return {
    song: { ...metadata, id: "custom", custom: true },
    charts: prepared,
  };
}
