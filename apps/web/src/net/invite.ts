import { ROOM_CODE_ALPHABET } from "@gh/protocol";
import { inviteStatus } from "../i18n/pt-BR.ts";
import type { NetClient } from "./client.ts";

export const inviteCode = (search: string): string | null =>
  new URLSearchParams(search).get("sala")?.toUpperCase() ?? null;

export const inviteUrl = (
  page: Pick<Location, "origin" | "pathname">,
  code: string,
): string => `${page.origin}${page.pathname}?sala=${encodeURIComponent(code)}`;

export function normalizeRoomCode(code: string): string | null {
  const cleaned = code.replace(/\s+/g, " ").trim().slice(0, 4).toUpperCase();
  return cleaned.length === 4 &&
    [...cleaned].every((letter) => ROOM_CODE_ALPHABET.includes(letter))
    ? cleaned
    : null;
}

/** Leave name collection to the lobby, and auto-join when a saved name is available. */
export async function joinInvite(
  search: string,
  name: string,
  client: Pick<NetClient, "connect" | "join" | "setName">,
): Promise<{ code: string; attempted: boolean; message?: string } | null> {
  const code = inviteCode(search);
  if (!code) return null;
  if (!name.trim())
    return { code, attempted: false, message: inviteStatus(code) };
  client.setName(name);
  await client.connect();
  return { code, attempted: client.join(code) };
}
