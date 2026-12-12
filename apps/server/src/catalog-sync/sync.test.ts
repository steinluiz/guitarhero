import { expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { inspectFolder, parseVideoId, readZip } from "./media.ts";
import { editCatalog, type SyncResult, slug } from "./sync.ts";

/** Builds a minimal .zip; the reader ignores CRCs, so they stay zero. */
function zip(entries: Record<string, string>, compress = true): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [path, text] of Object.entries(entries)) {
    const name = new TextEncoder().encode(path);
    const raw = new TextEncoder().encode(text);
    const data = compress ? deflateRawSync(raw) : raw;
    const local = new Uint8Array(30 + name.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, compress ? 8 : 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(data, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, compress ? 8 : 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const text = (data: Uint8Array | undefined) => new TextDecoder().decode(data);

test("reads the chart's folder out of a .zip, stored or deflated", () => {
  for (const compress of [true, false]) {
    const files = readZip(
      zip(
        {
          "Band - Song/notes.chart": "[Song]",
          "Band - Song/song.ini": "[song]\nname = Song\nartist = Band",
          "Band - Song/song.opus": "audio",
          "Band - Song/album.png": "png",
          "__MACOSX/Band - Song/._notes.chart": "junk",
        },
        compress,
      ),
    );
    expect([...files.keys()].sort()).toEqual([
      "album.png",
      "notes.chart",
      "song.ini",
      "song.opus",
    ]);
    expect(text(files.get("song.ini"))).toContain("artist = Band");
  }
});

test("inspects a folder and explains what is missing", () => {
  const encode = (s: string) => new TextEncoder().encode(s);
  const folder = inspectFolder(
    new Map([
      ["notes.mid", encode("")],
      ["song.ini", encode("[song]\nname = Lovers Rock\nyear = , 2014")],
      ["guitar.opus", encode("")],
      ["drums_1.opus", encode("")],
      ["preview.ogg", encode("")],
      ["album.jpg", encode("")],
    ]),
  );
  expect(folder.chartFile).toBe("notes.mid");
  expect(folder.stems).toEqual(["guitar.opus", "drums_1.opus"]);
  expect(folder.cover).toBe("album.jpg");
  expect(folder.ini.name).toBe("Lovers Rock");
  expect(() => inspectFolder(new Map([["notes.chart", encode("")]]))).toThrow(
    /chart's audio/,
  );
});

test("parses YouTube links and ids", () => {
  expect(
    parseVideoId(
      "https://www.youtube.com/watch?v=acfYQmCBsz8&list=RDacfYQmCBsz8&start_radio=1",
    ),
  ).toBe("acfYQmCBsz8");
  expect(parseVideoId("https://youtu.be/4K9yi0jdm4M")).toBe("4K9yi0jdm4M");
  expect(parseVideoId("r0xTqwKMOyk")).toBe("r0xTqwKMOyk");
  expect(parseVideoId("not a video")).toBeNull();
  expect(slug("Café Allowed (Live!)")).toBe("cafe-allowed-live");
});

const CATALOG = `export const SONGS = [
  {
    id: "toxicity",
    title: "Toxicity",
    artist: "System of a Down",
    album: "Toxicity",
    year: 2001,
    videoId: "oldvideo123",
    // old comment
    offsetMs: -4775,
    chart: "/songs/toxicity/notes.mid",
    cover: "/songs/toxicity/album.jpg",
    charter: "Harmonix",
  },
];
`;

const result: SyncResult = {
  videoId: "4K9yi0jdm4M",
  offsetMs: -5674,
  videoRate: 1.001779,
  driftMs: 407,
  windows: 43,
  inliers: 41,
  residualMs: 4.3,
  confident: true,
  embeddable: true,
  durationS: 229,
};

test("updates an existing song's video and sync fields in place", () => {
  const folder = inspectFolder(
    new Map([
      ["notes.mid", new Uint8Array()],
      ["song.opus", new Uint8Array()],
    ]),
  );
  const edit = editCatalog(CATALOG, "toxicity", folder, result, "2026-12-11");
  expect(edit.added).toBe(false);
  expect(edit.source).toContain('videoId: "4K9yi0jdm4M",');
  expect(edit.source).toContain("offsetMs: -5674,\n    videoRate: 1.001779,");
  expect(edit.source).not.toContain("old comment");
  expect(edit.source).toContain('    chart: "/songs/toxicity/notes.mid",');
  expect(edit.entry).toMatchObject({
    title: "Toxicity",
    year: 2001,
    chart: "/songs/toxicity/notes.mid",
    videoRate: 1.001779,
  });
});

test("appends a new song from song.ini, without videoRate when in sync", () => {
  const folder = inspectFolder(
    new Map([
      ["notes.chart", new Uint8Array()],
      ["song.opus", new Uint8Array()],
      ["album.jpg", new Uint8Array()],
      [
        "song.ini",
        new TextEncoder().encode(
          '[song]\nname = Not "Allowed"\nartist = TV Girl\nyear = 2016\ncharter = X',
        ),
      ],
    ]),
  );
  const edit = editCatalog(
    CATALOG,
    "not-allowed",
    folder,
    { ...result, videoRate: 1, offsetMs: -2419 },
    "2026-12-11",
  );
  expect(edit.added).toBe(true);
  expect(edit.source).toContain('    title: "Not \\"Allowed\\"",');
  expect(edit.source).toContain('    chart: "/songs/not-allowed/notes.chart",');
  expect(edit.source).not.toContain("videoRate: 1,");
  expect(edit.source.trimEnd().endsWith("];")).toBe(true);
  // The result must still be a valid module.
  const songs = new Function(
    `${edit.source.replace("export const SONGS =", "return")}`,
  )();
  expect(songs.map((s: { id: string }) => s.id)).toEqual([
    "toxicity",
    "not-allowed",
  ]);
});
