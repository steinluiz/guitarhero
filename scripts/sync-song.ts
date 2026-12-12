// Syncs a YouTube video to a Clone Hero chart (folder or .zip) and, with
// --write, adds or updates the song in apps/song-catalog.ts. The admin page
// (/admin.html) does the same from the browser.
//
//   bun scripts/sync-song.ts <chart-folder-or-zip> <youtube-url-or-id> [--id <id>] [--write] [--force]

import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  type ChartFiles,
  missingTools,
  parseVideoId,
  readZip,
  SyncError,
} from "../apps/server/src/catalog-sync/media.ts";
import {
  measure,
  saveToCatalog,
  suggestId,
} from "../apps/server/src/catalog-sync/sync.ts";

const root = resolve(import.meta.dir, "..");
const args = process.argv.slice(2);
const take = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  return args.splice(i, 2)[1];
};
const has = (name: string) => {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const write = has("--write");
const force = has("--force");
const idArg = take("--id");
const [source, videoArg] = args;
if (!source || !videoArg) {
  console.error(
    "Usage: bun scripts/sync-song.ts <chart-folder-or-zip> <youtube-url-or-id> [--id <id>] [--write] [--force]",
  );
  process.exit(1);
}

try {
  const missing = missingTools();
  if (missing.length)
    throw new SyncError(`I need ${missing.join(" and ")} on the PATH.`);
  const videoId = parseVideoId(videoArg);
  if (!videoId) throw new SyncError(`Didn't recognize the video: ${videoArg}`);
  const files = await readSource(resolve(source));
  const { folder, result } = await measure(files, videoId, (message) =>
    console.log(message),
  );
  console.log(`Reference: ${folder.stems.join(", ")}`);
  console.log("");
  console.log(`  offsetMs   ${result.offsetMs}`);
  console.log(
    result.videoRate !== 1
      ? `  videoRate  ${result.videoRate}  (the video drifts ${result.driftMs} ms over the song)`
      : "  videoRate  1  (sem deriva)",
  );
  console.log(
    `  windows    ${result.inliers} of ${result.windows} on the line, residual ${result.residualMs} ms`,
  );
  console.log(`  confidence ${result.confident ? "high" : "LOW"}`);
  if (!result.confident)
    console.log(
      "  The video may be another version, have cuts or a different intro. Prefer another video.",
    );
  if (!result.embeddable)
    console.log("  YouTube doesn't allow embedding this video in the game.");

  if (!write) {
    console.log("\nNothing was written. Run again with --write to save.");
  } else if ((!result.confident || !result.embeddable) && !force) {
    throw new SyncError(
      "Didn't save because of the warnings above. Use --force to save anyway.",
    );
  } else {
    const id = idArg ?? suggestId(folder);
    const { added } = await saveToCatalog(
      {
        catalog: join(root, "apps/song-catalog.ts"),
        publicSongs: join(root, "apps/web/public/songs"),
      },
      id,
      files,
      folder,
      result,
    );
    console.log(
      added
        ? `\nAdded "${id}" to the catalog and copied the chart and cover to apps/web/public/songs/${id}/.`
        : `\nUpdated "${id}" in the catalog.`,
    );
    console.log(
      "Restart the multiplayer server: only the /admin.html page notifies the server by itself.",
    );
  }
} catch (error) {
  console.error(
    error instanceof SyncError ? error.message : (error as Error).stack,
  );
  process.exit(1);
}

async function readSource(path: string): Promise<ChartFiles> {
  if (/\.zip$/i.test(path))
    return readZip(new Uint8Array(await Bun.file(path).arrayBuffer()));
  const files = new Map<string, Uint8Array>();
  for (const entry of await readdir(path, { withFileTypes: true }))
    if (entry.isFile())
      files.set(
        entry.name,
        new Uint8Array(await Bun.file(join(path, entry.name)).arrayBuffer()),
      );
  return files;
}
