import type { PlayerResult, PlayerScore } from "@gh/protocol";
import type { GameResult } from "../game/index.ts";
import { scoreText, ui } from "../i18n/pt-BR.ts";

export function rankingDetail(
  finished: boolean,
  live: PlayerScore | undefined,
  final: PlayerResult | null,
) {
  if (final?.quit || live?.quit) return ui.left;
  if (final) return ui.rankDetail(final.stats.accuracy, final.stats.maxCombo);
  return live?.finished || finished ? "✓" : ui.playing;
}

export function SoloResults({
  result,
  title,
  difficulty,
  again,
  back,
}: {
  result: GameResult;
  title: string;
  difficulty: string;
  again: () => void;
  back: () => void;
}) {
  const { stats, recorded } = result;
  const record = result.mode === "record";
  return (
    <div id="results" className="overlay">
      <div className="panel small">
        <h2>{record ? ui.saved : `${title} · ${difficulty}`}</h2>
        <div>
          {record ? (
            recorded.length ? (
              <>
                <p className="big">{ui.notes(recorded.length)}</p>
                <p className="muted">
                  {ui.savedAs} <b>{difficulty}</b> {ui.savedSource}
                </p>
              </>
            ) : (
              <p className="muted">{ui.empty}</p>
            )
          ) : (
            <>
              <p className="big">{scoreText(stats.score)}</p>
              <div className="stats">
                {[
                  [ui.accuracy, `${Math.round(stats.accuracy * 100)}%`],
                  [ui.maxCombo, stats.maxCombo],
                  [ui.hits, stats.hits],
                  [ui.misses, stats.misses],
                ].map(([label, value]) => (
                  <div key={label}>
                    <b>{value}</b>
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="actions column">
          <button type="button" className="primary" onClick={again}>
            {record ? ui.recordAgain : ui.again}
          </button>
          <button type="button" onClick={back}>
            {ui.menu}
          </button>
        </div>
      </div>
    </div>
  );
}
