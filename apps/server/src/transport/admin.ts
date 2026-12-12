// Owner-only HTTP API behind /admin.html: syncs a YouTube video to an
// uploaded Clone Hero chart and adds the song to the catalog.
//
// Requests through a tunnel (ngrok) reach this server from localhost too, so
// a loopback check protects nothing: every request needs the admin token.

import { timingSafeEqual } from "node:crypto";
import {
  type ChartFiles,
  inspectFolder,
  missingTools,
  parseVideoId,
  readZip,
  SyncError,
} from "../catalog-sync/media.ts";
import {
  type CatalogEntry,
  measure,
  saveToCatalog,
  suggestId,
} from "../catalog-sync/sync.ts";

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export interface AdminOptions {
  /** Null disables the API (a built server has no catalog source to edit). */
  readonly token: string | null;
  readonly paths: { readonly catalog: string; readonly publicSongs: string };
  readonly onSaved: (entry: CatalogEntry) => Promise<void>;
}

export type AdminEvent =
  | { type: "progress"; message: string }
  | { type: "result"; [key: string]: unknown }
  | { type: "error"; message: string };

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function authorized(request: Request, token: string) {
  const given = Buffer.from(request.headers.get("x-admin-token") ?? "");
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Collects the uploaded chart: one .zip, or the files of the folder. */
async function uploadedFiles(form: FormData): Promise<ChartFiles> {
  const uploads = form
    .getAll("files")
    .filter((f): f is File => typeof f !== "string");
  if (!uploads.length) throw new SyncError("Send the .zip or the files.");
  const zip = uploads.find((f) => /\.zip$/i.test(f.name));
  if (zip) return readZip(new Uint8Array(await zip.arrayBuffer()));
  const files = new Map<string, Uint8Array>();
  for (const file of uploads)
    files.set(
      file.name.split(/[\\/]/).pop() ?? file.name,
      new Uint8Array(await file.arrayBuffer()),
    );
  return files;
}

export function createAdmin(options: AdminOptions) {
  let busy = false;

  async function sync(request: Request): Promise<Response> {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES)
      return json({ error: "The upload is over 200 MB." }, 413);
    if (busy) return json({ error: "A sync is already in progress." }, 429);
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return json({ error: "Invalid upload." }, 400);
    }
    const videoId = parseVideoId(String(form.get("url") ?? ""));
    const save = form.get("save") === "1";
    const requestedId = String(form.get("id") ?? "").trim();
    // Stream progress as one JSON object per line: a sync takes seconds.
    busy = true;
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const emit = (event: AdminEvent) =>
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        try {
          if (!videoId)
            throw new SyncError("Didn't recognize the YouTube link.");
          const files = await uploadedFiles(form);
          const folder = inspectFolder(files);
          emit({
            type: "progress",
            message: `Reference: ${folder.stems.join(", ")}`,
          });
          const { result } = await measure(files, videoId, (message) =>
            emit({ type: "progress", message }),
          );
          const id = requestedId || suggestId(folder);
          let saved: { entry: CatalogEntry; added: boolean } | null = null;
          if (save) {
            if (!result.confident || !result.embeddable)
              throw new SyncError(
                "The measurement isn't reliable enough to save. Try another video.",
              );
            emit({ type: "progress", message: "Saving to the catalog…" });
            saved = await saveToCatalog(
              options.paths,
              id,
              files,
              folder,
              result,
            );
            await options.onSaved(saved.entry);
          }
          emit({
            type: "result",
            ...result,
            id,
            title: folder.ini.name ?? "",
            artist: folder.ini.artist ?? "",
            saved: saved ? { added: saved.added } : null,
          });
        } catch (error) {
          emit({
            type: "error",
            message:
              error instanceof SyncError
                ? error.message
                : `Failed: ${(error as Error).message}`,
          });
        } finally {
          busy = false;
          controller.close();
        }
      },
    });
    return new Response(stream, {
      headers: { "content-type": "application/x-ndjson" },
    });
  }

  /** Handles /api/admin/*; returns null for any other path. */
  return async function handle(request: Request): Promise<Response | null> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/admin/")) return null;
    if (!options.token)
      return json(
        {
          error:
            "Unavailable on this server. Run the game from source (bun run dev).",
        },
        404,
      );
    if (!authorized(request, options.token))
      return json({ error: "Invalid token." }, 401);
    if (pathname === "/api/admin/status" && request.method === "GET")
      return json({ missingTools: missingTools() });
    if (pathname === "/api/admin/sync" && request.method === "POST")
      return sync(request);
    return json({ error: "Not found." }, 404);
  };
}
