// I/O for catalog sync: reading a chart folder or .zip, downloading the
// video's audio with yt-dlp and decoding audio with ffmpeg.

import { inflateRawSync } from "node:zlib";

export const SAMPLE_RATE = 4000;
const AUDIO = /\.(opus|ogg|mp3|wav|flac|m4a)$/i;
/** Stems that are not part of the song itself. */
const SKIP = /preview|crowd/i;
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

export class SyncError extends Error {
  override readonly name = "SyncError";
}

/** A chart folder: file names (no directories) mapped to their bytes. */
export type ChartFiles = ReadonlyMap<string, Uint8Array>;

/**
 * Reads the files of a .zip. Clone Hero downloads often wrap the chart in a
 * folder, so entries are keyed by base name; the folder holding the chart
 * wins if there are several.
 */
export function readZip(zip: Uint8Array): ChartFiles {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new SyncError("O arquivo não é um .zip válido.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: { path: string; data: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50)
      throw new SyncError("O .zip está corrompido.");
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const path = new TextDecoder().decode(
      zip.subarray(at + 46, at + 46 + nameLength),
    );
    at += 46 + nameLength + extraLength + commentLength;
    if (path.endsWith("/")) continue;
    if (size > MAX_ENTRY_BYTES) throw new SyncError(`${path} é grande demais.`);
    const dataStart =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true);
    const raw = zip.subarray(dataStart, dataStart + compressed);
    let data: Uint8Array;
    if (method === 0) data = raw;
    else if (method === 8) data = inflateRawSync(raw);
    else throw new SyncError(`${path} usa uma compressão que não leio.`);
    entries.push({ path: path.replace(/\\/g, "/"), data });
  }
  const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
  const chart = entries.find((e) => /(^|\/)notes\.(mid|chart)$/i.test(e.path));
  const folder = chart ? folderOf(chart.path) : "";
  const files = new Map<string, Uint8Array>();
  for (const entry of entries)
    if (folderOf(entry.path) === folder)
      files.set(entry.path.slice(folder.length), entry.data);
  return files;
}

export interface ChartFolder {
  readonly ini: Readonly<Record<string, string>>;
  readonly chartFile: string;
  readonly cover: string | null;
  readonly stems: readonly string[];
}

/** Finds what a sync needs in a chart folder, or says what is missing. */
export function inspectFolder(files: ChartFiles): ChartFolder {
  const names = [...files.keys()];
  const find = (pattern: RegExp) => names.find((n) => pattern.test(n));
  const chartFile = find(/^notes\.mid$/i) ?? find(/^notes\.chart$/i);
  if (!chartFile) throw new SyncError("Falta notes.mid ou notes.chart.");
  const stems = names.filter((n) => AUDIO.test(n) && !SKIP.test(n));
  if (!stems.length)
    throw new SyncError(
      "Falta o áudio do chart (song.opus ou as faixas). Ele é a referência da sincronização.",
    );
  const ini = files.get(names.find((n) => /^song\.ini$/i.test(n)) ?? "");
  return {
    ini: parseIni(ini ? new TextDecoder().decode(ini) : ""),
    chartFile,
    cover: find(/^album\.(jpe?g|png)$/i) ?? null,
    stems,
  };
}

export function parseIni(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([^=[;#]+?)\s*=\s*(.*?)\s*$/.exec(line);
    if (match?.[1]) out[match[1].toLowerCase()] = match[2] ?? "";
  }
  return out;
}

export function parseVideoId(input: string): string | null {
  const text = input.trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  try {
    const url = new URL(text);
    const id =
      url.hostname === "youtu.be"
        ? url.pathname.slice(1)
        : (url.searchParams.get("v") ?? url.pathname.split("/").pop());
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

async function run(command: string[], cwd?: string) {
  const proc = Bun.spawn(command, {
    ...(cwd ? { cwd } : {}),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(stderr.trim() || `${command[0]} falhou`);
  return stdout;
}

/** Which tools are missing for a sync, if any. */
export function missingTools(): string[] {
  const missing: string[] = [];
  if (!Bun.which("ffmpeg")) missing.push("ffmpeg");
  if (!Bun.which("yt-dlp") && !Bun.which("uvx")) missing.push("yt-dlp");
  return missing;
}

/** Downloads a video's audio into `dir` and returns the file path. */
export async function downloadAudio(
  videoId: string,
  dir: string,
  onRetry?: (attempt: number) => void,
): Promise<string> {
  const ytdlp = Bun.which("yt-dlp") ? ["yt-dlp"] : ["uvx", "yt-dlp"];
  // YouTube refuses some download attempts at random (HTTP 403); a fresh
  // attempt usually gets a different stream URL that works.
  for (let attempt = 1; ; attempt++) {
    try {
      await run(
        [
          ...ytdlp,
          "-q",
          "--no-warnings",
          "--retries",
          "5",
          "-f",
          "bestaudio/best",
          "-o",
          "video.%(ext)s",
          `https://www.youtube.com/watch?v=${videoId}`,
        ],
        dir,
      );
      break;
    } catch (error) {
      if (attempt >= 4)
        throw new SyncError(
          `O YouTube recusou o download ${attempt} vezes. Tente de novo em alguns minutos ou atualize o yt-dlp. (${(error as Error).message.split("\n").at(-1)})`,
        );
      onRetry?.(attempt);
      await Bun.sleep(1500 * attempt);
    }
  }
  const { readdir } = await import("node:fs/promises");
  const file = (await readdir(dir)).find((f) => f.startsWith("video."));
  if (!file) throw new SyncError("O yt-dlp não gerou nenhum arquivo.");
  return `${dir}/${file}`;
}

/** Decodes and mixes files to mono float samples at SAMPLE_RATE. */
export async function decode(paths: readonly string[]): Promise<Float32Array> {
  const mix =
    paths.length > 1
      ? ["-filter_complex", `amix=inputs=${paths.length}:normalize=0`]
      : [];
  const raw = await run([
    "ffmpeg",
    "-hide_banner",
    "-loglevel",
    "error",
    ...paths.flatMap((p) => ["-i", p]),
    ...mix,
    "-ac",
    "1",
    "-ar",
    String(SAMPLE_RATE),
    "-f",
    "f32le",
    "-",
  ]);
  return new Float32Array(raw);
}

export async function isEmbeddable(videoId: string): Promise<boolean> {
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`;
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}
