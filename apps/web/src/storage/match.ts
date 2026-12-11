import { type InputsMessage, inputsSchema } from "@gh/protocol";
import type { StoragePort } from "./index.ts";

const KEY = "gh:v1:pending-match";
interface PendingMatch {
  token: string;
  room: string;
  startAt: number;
  batches: InputsMessage[];
  quit: boolean | null;
}

/** One tab's unacknowledged suffix. Only written on navigation, never in the render loop. */
export function savePendingMatch(
  storage: StoragePort | undefined,
  match: PendingMatch,
) {
  try {
    storage?.setItem(KEY, JSON.stringify(match));
  } catch {
    /* The live client still retains its buffer. */
  }
}

export function takePendingMatch(
  storage: StoragePort | undefined,
  token: string | null,
  room: string,
  startAt: number | null,
): PendingMatch | null {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return null;
    storage?.setItem(KEY, "");
    const saved = JSON.parse(raw);
    if (
      saved?.token !== token ||
      saved.room !== room ||
      saved.startAt !== startAt ||
      startAt === null ||
      !Array.isArray(saved.batches) ||
      !(saved.quit === null || typeof saved.quit === "boolean")
    )
      return null;
    const batches: InputsMessage[] = [];
    for (const batch of saved.batches) {
      const parsed = inputsSchema.safeParse(batch);
      if (!parsed.success) return null;
      batches.push(parsed.data);
    }
    return { token: saved.token, room, startAt, batches, quit: saved.quit };
  } catch {
    return null;
  }
}
