import { afterEach, expect, test } from "bun:test";
import {
  missingChart,
  roomNotFound,
  waitingForPlayers,
} from "../../../server-messages.ts";
import {
  DEFAULT_LOCALE,
  errorText,
  locale,
  localizeServerMessage,
  setLocale,
  ui,
} from "./index.ts";

afterEach(() => setLocale(DEFAULT_LOCALE));

test("English is the default and server text passes through unchanged", () => {
  expect(locale()).toBe("en");
  expect(ui.play).toBe("Play");
  expect(localizeServerMessage(roomNotFound)).toBe(roomNotFound);
  expect(localizeServerMessage("Something new.")).toBe("Something new.");
});

test("switching to Portuguese updates the live bindings and server messages", () => {
  setLocale("pt-BR");
  expect(ui.play).toBe("Jogar");
  expect(localizeServerMessage(roomNotFound)).toBe("Sala não encontrada.");
  expect(errorText(new Error(missingChart))).toBe(
    "Não achei o chart dessa música.",
  );
  expect(localizeServerMessage(waitingForPlayers(["Rui", "Lia"]))).toBe(
    "Esperando: Rui, Lia.",
  );
  expect(localizeServerMessage("Something new.")).toBe("Something new.");
});

test("an unknown locale falls back to English", () => {
  setLocale("fr" as never);
  expect(locale()).toBe("en");
  expect(ui.play).toBe("Play");
});
