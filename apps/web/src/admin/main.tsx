// Owner page: upload a Clone Hero chart and a YouTube link, let the server
// measure the sync, then add the song to the catalog. The server prints the
// link (with the token after #) when it starts.

import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "../ui/style.css";
import "./admin.css";

interface SyncResult {
  readonly videoId: string;
  readonly offsetMs: number;
  readonly videoRate: number;
  readonly driftMs: number;
  readonly windows: number;
  readonly inliers: number;
  readonly residualMs: number;
  readonly confident: boolean;
  readonly embeddable: boolean;
  readonly durationS: number;
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly saved: { readonly added: boolean } | null;
}

type Event =
  | { type: "progress"; message: string }
  | ({ type: "result" } & SyncResult)
  | { type: "error"; message: string };

const TOKEN_KEY = "gh:admin-token";

function readToken(): string {
  const fromHash = decodeURIComponent(location.hash.slice(1));
  try {
    if (fromHash) sessionStorage.setItem(TOKEN_KEY, fromHash);
    return fromHash || (sessionStorage.getItem(TOKEN_KEY) ?? "");
  } catch {
    return fromHash;
  }
}

function Admin() {
  const [token, setToken] = useState(readToken);
  const [tokenDraft, setTokenDraft] = useState("");
  const [status, setStatus] = useState<
    { ok: true; missing: string[] } | { ok: false; error: string } | null
  >(null);
  const [files, setFiles] = useState<File[]>([]);
  const [url, setUrl] = useState("");
  const [id, setId] = useState("");
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SyncResult | null>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Keep the token out of the address bar once it is stored.
    if (location.hash) history.replaceState(null, "", location.pathname);
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch("/api/admin/status", { headers: { "x-admin-token": token } })
      .then(async (response) => {
        const body = await response.json();
        if (!active) return;
        setStatus(
          response.ok
            ? { ok: true, missing: body.missingTools ?? [] }
            : { ok: false, error: body.error ?? `Error ${response.status}` },
        );
      })
      .catch(() => {
        if (active)
          setStatus({ ok: false, error: "The game server didn't respond." });
      });
    return () => {
      active = false;
    };
  }, [token]);

  function choose(list: FileList | null) {
    const chosen = [...(list ?? [])];
    setFiles(chosen);
    setResult(null);
    setError("");
    setLog([]);
  }

  async function run(save: boolean) {
    setRunning(true);
    setError("");
    setLog([]);
    if (!save) setResult(null);
    const body = new FormData();
    for (const file of files) body.append("files", file, file.name);
    body.set("url", url);
    body.set("id", id);
    body.set("save", save ? "1" : "0");
    try {
      const response = await fetch("/api/admin/sync", {
        method: "POST",
        headers: { "x-admin-token": token },
        body,
      });
      if (!response.ok || !response.body) {
        const failure = await response.json().catch(() => ({}));
        throw new Error(failure.error ?? `Error ${response.status}`);
      }
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          const event = JSON.parse(buffer.slice(0, newline)) as Event;
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
          if (event.type === "progress")
            setLog((lines) => [...lines, event.message]);
          else if (event.type === "error") setError(event.message);
          else {
            const { type: _, ...rest } = event;
            setResult(rest);
            if (!id) setId(rest.id);
          }
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  if (!token)
    return (
      <main className="admin">
        <section className="panel">
          <h2>Catalog</h2>
          <p className="hint">
            Paste the token the game server prints in the terminal when it
            starts (the “Catalog: …” line).
          </p>
          <form
            className="admin-row"
            onSubmit={(e) => {
              e.preventDefault();
              const value = tokenDraft.trim();
              try {
                sessionStorage.setItem(TOKEN_KEY, value);
              } catch {
                // The token then lasts only for this page view.
              }
              setToken(value);
            }}
          >
            <input
              type="text"
              aria-label="Token"
              spellCheck={false}
              value={tokenDraft}
              onChange={(e) => setTokenDraft(e.currentTarget.value)}
            />
            <button type="submit" className="primary" disabled={!tokenDraft}>
              Sign in
            </button>
          </form>
        </section>
      </main>
    );

  const zip = files.find((f) => /\.zip$/i.test(f.name));
  const picked = zip
    ? zip.name
    : files.length
      ? `${files.length} files`
      : "No file chosen";
  const canSave =
    result !== null &&
    !result.saved &&
    result.confident &&
    result.embeddable &&
    /^[a-z0-9][a-z0-9-]*$/.test(id);

  return (
    <main className="admin">
      <section className="panel">
        <h2>Add a song</h2>
        <p className="hint">
          Pick the Clone Hero chart (the .zip or the folder's files, with the
          audio) and the YouTube video. The server downloads the video's audio
          and measures the offset and speed by itself.
        </p>
        {status && !status.ok && (
          <p className="hint error">
            {status.error}{" "}
            {status.error === "Invalid token." && (
              <button
                type="button"
                className="admin-link"
                onClick={() => {
                  try {
                    sessionStorage.removeItem(TOKEN_KEY);
                  } catch {
                    // Nothing stored.
                  }
                  setToken("");
                }}
              >
                Change token
              </button>
            )}
          </p>
        )}
        {status?.ok && status.missing.length > 0 && (
          <p className="hint error">
            Missing on the server: {status.missing.join(" and ")}.
          </p>
        )}

        <div className="field">
          <span>Chart</span>
          <div className="admin-row">
            <button type="button" onClick={() => zipInput.current?.click()}>
              Choose .zip
            </button>
            <button type="button" onClick={() => folderInput.current?.click()}>
              Choose folder
            </button>
            <span className="admin-picked">{picked}</span>
          </div>
          <input
            ref={zipInput}
            type="file"
            accept=".zip"
            hidden
            onChange={(e) => {
              choose(e.currentTarget.files);
              e.currentTarget.value = "";
            }}
          />
          <input
            ref={folderInput}
            type="file"
            hidden
            multiple
            // Lets the browser pick a whole folder; React has no typed prop.
            {...{ webkitdirectory: "" }}
            onChange={(e) => {
              choose(e.currentTarget.files);
              e.currentTarget.value = "";
            }}
          />
        </div>

        <label className="field">
          YouTube video
          <input
            type="text"
            spellCheck={false}
            placeholder="https://www.youtube.com/watch?v=…"
            value={url}
            onChange={(e) => {
              setUrl(e.currentTarget.value);
              setResult(null);
            }}
          />
        </label>

        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={running || !files.length || !url.trim()}
            onClick={() => void run(false)}
          >
            {running ? "Measuring…" : "Measure"}
          </button>
        </div>

        {log.length > 0 && (
          <ul className="admin-log" aria-live="polite">
            {log.map((line, i) => (
              // The log only ever grows, so the index is a stable key.
              // biome-ignore lint/suspicious/noArrayIndexKey: append-only list
              <li key={i}>{line}</li>
            ))}
          </ul>
        )}
        {error && <p className="hint error">{error}</p>}

        {result && (
          <div className="admin-result">
            <p className="admin-song">
              {result.title || "Untitled"}
              {result.artist && <span> · {result.artist}</span>}
            </p>
            <dl>
              <dt>offsetMs</dt>
              <dd>{result.offsetMs}</dd>
              <dt>videoRate</dt>
              <dd>
                {result.videoRate === 1
                  ? "1 (no drift)"
                  : `${result.videoRate} (drift ${result.driftMs} ms)`}
              </dd>
              <dt>Windows</dt>
              <dd>
                {result.inliers} of {result.windows}, residual{" "}
                {result.residualMs} ms
              </dd>
              <dt>Confidence</dt>
              <dd className={result.confident ? "good" : "bad"}>
                {result.confident ? "High" : "Low"}
              </dd>
              <dt>Embeddable</dt>
              <dd className={result.embeddable ? "good" : "bad"}>
                {result.embeddable ? "Yes" : "No"}
              </dd>
            </dl>
            {!result.confident && (
              <p className="hint error">
                The video looks like another version, has cuts or a different
                intro. Try another video.
              </p>
            )}
            {!result.embeddable && (
              <p className="hint error">
                YouTube doesn't allow this video to play inside the game. Pick
                another upload.
              </p>
            )}
            {result.saved ? (
              <p className="hint good">
                {result.saved.added
                  ? `“${result.title}” joined the catalog as “${id}”. It already shows up in the menu and in rooms.`
                  : `“${id}” was updated in the catalog.`}
              </p>
            ) : (
              <>
                <label className="field">
                  Catalog id
                  <input
                    type="text"
                    spellCheck={false}
                    value={id}
                    onChange={(e) => setId(e.currentTarget.value.trim())}
                  />
                </label>
                <p className="hint">
                  If the id already exists, the song is updated with this video.
                  Saving measures again before writing.
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="primary"
                    disabled={running || !canSave}
                    onClick={() => void run(true)}
                  >
                    Add to catalog
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </main>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <Admin />
    </StrictMode>,
  );
