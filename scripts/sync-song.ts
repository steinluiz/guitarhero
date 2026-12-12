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
    "Uso: bun scripts/sync-song.ts <pasta-ou-zip-do-chart> <url-ou-id-do-youtube> [--id <id>] [--write] [--force]",
  );
  process.exit(1);
}

try {
  const missing = missingTools();
  if (missing.length)
    throw new SyncError(`Preciso de ${missing.join(" e ")} no PATH.`);
  const videoId = parseVideoId(videoArg);
  if (!videoId) throw new SyncError(`Não reconheci o vídeo: ${videoArg}`);
  const files = await readSource(resolve(source));
  const { folder, result } = await measure(files, videoId, (message) =>
    console.log(message),
  );
  console.log(`Referência: ${folder.stems.join(", ")}`);
  console.log("");
  console.log(`  offsetMs   ${result.offsetMs}`);
  console.log(
    result.videoRate !== 1
      ? `  videoRate  ${result.videoRate}  (o vídeo deriva ${result.driftMs} ms ao longo da música)`
      : "  videoRate  1  (sem deriva)",
  );
  console.log(
    `  janelas    ${result.inliers} de ${result.windows} na reta, resíduo ${result.residualMs} ms`,
  );
  console.log(`  confiança  ${result.confident ? "alta" : "BAIXA"}`);
  if (!result.confident)
    console.log(
      "  O vídeo pode ser outra versão, ter cortes ou uma intro diferente. Prefira outro vídeo.",
    );
  if (!result.embeddable)
    console.log("  O YouTube não deixa incorporar este vídeo no jogo.");

  if (!write) {
    console.log("\nNada foi escrito. Rode de novo com --write para salvar.");
  } else if ((!result.confident || !result.embeddable) && !force) {
    throw new SyncError(
      "Não salvei por causa dos avisos acima. Use --force para salvar assim mesmo.",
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
        ? `\nAdicionei "${id}" ao catálogo e copiei o chart e a capa para apps/web/public/songs/${id}/.`
        : `\nAtualizei "${id}" no catálogo.`,
    );
    console.log(
      "Reinicie o servidor de multiplayer: só a página /admin.html avisa o servidor sozinha.",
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
