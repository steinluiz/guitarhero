import { useEffect, useMemo, useRef, useState } from "react";
import { SONGS } from "../../../song-catalog.ts";
import { ui } from "../i18n/pt-BR.ts";
import { SongLabel } from "./menu.tsx";

/** Lowercase without accents, so "nao" finds "Não". */
const fold = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const collator = new Intl.Collator("pt-BR", { sensitivity: "base" });

/** Catalog songs grouped by artist, both in alphabetical order. */
function groupByArtist(songs: typeof SONGS) {
  const groups = new Map<string, (typeof SONGS)[number][]>();
  for (const song of songs) {
    const list = groups.get(song.artist) ?? [];
    list.push(song);
    groups.set(song.artist, list);
  }
  return [...groups]
    .sort(([a], [b]) => collator.compare(a, b))
    .map(([artist, list]) => ({
      artist,
      songs: list.sort((a, b) => collator.compare(a.title, b.title)),
    }));
}

/**
 * The song chooser: a modal with a search box over the catalog, one section
 * per artist, and the custom YouTube song at the end. It stays in the DOM
 * while closed so its buttons keep their ids for tests and assistive tech.
 */
export function SongPicker({
  open,
  current,
  pick,
  close,
  custom = true,
}: {
  open: boolean;
  current: string | null;
  pick: (id: string) => void;
  close: () => void;
  /** Whether "Outra música" is offered. */
  custom?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      setQuery("");
      element.showModal();
      search.current?.focus();
    } else if (!open && element.open) element.close();
  }, [open]);

  const groups = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const matches = SONGS.filter((song) => {
      const haystack = fold(`${song.title} ${song.artist} ${song.album}`);
      return words.every((word) => haystack.includes(word));
    });
    return groupByArtist(matches);
  }, [query]);
  const first = groups[0]?.songs[0];

  function choose(id: string) {
    pick(id);
    close();
  }

  return (
    <dialog
      ref={dialog}
      className="picker"
      aria-label={ui.chooseSong}
      onClose={close}
      // A click on the backdrop lands on the dialog element itself.
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      <div className="picker-body">
        <input
          ref={search}
          id="songSearch"
          type="search"
          placeholder={ui.searchSongs}
          aria-label={ui.searchSongs}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && first) choose(first.id);
          }}
        />
        <div id="songList" className="picker-list">
          {groups.map(({ artist, songs }) => (
            <section key={artist}>
              <h3>{artist}</h3>
              <ul>
                {songs.map((song) => (
                  <li key={song.id}>
                    <button
                      type="button"
                      data-song={song.id}
                      className={song.id === current ? "active" : ""}
                      aria-current={song.id === current}
                      onClick={() => choose(song.id)}
                    >
                      <SongLabel
                        song={{ ...song, artist: song.album || song.artist }}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {groups.length === 0 && (
            <p className="hint picker-empty">{ui.noSongsFound(query)}</p>
          )}
          {custom && (
            <section>
              <h3>{ui.otherSongs}</h3>
              <ul>
                <li>
                  <button
                    type="button"
                    data-song="custom"
                    className={current === "custom" ? "active" : ""}
                    aria-current={current === "custom"}
                    onClick={() => choose("custom")}
                  >
                    <SongLabel
                      song={{ title: ui.custom, artist: ui.youtube }}
                      symbol="+"
                    />
                  </button>
                </li>
              </ul>
            </section>
          )}
        </div>
      </div>
    </dialog>
  );
}
