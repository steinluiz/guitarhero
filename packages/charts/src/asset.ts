import { parseMidiFile } from "./midi.ts";
import type { ParsedCharts } from "./model.ts";
import { parseChartFile } from "./moonscraper.ts";

/** Parses a bundled song chart by its file name: `.mid` or `.chart`. */
export function parseChartAsset(path: string, data: ArrayBuffer): ParsedCharts {
  return /\.midi?$/i.test(path)
    ? parseMidiFile(data)
    : parseChartFile(new TextDecoder().decode(data));
}
