// Who you play as in Tower Defense, and the cosmetic pieces drawn on them. Kojo is
// the default; a drawn character brings its own pins (the editor's Hat / Neck / Paw).
// Same placement rules as the design preview's dressed().

import type { SpriteLayer } from "../../components/trails/rpg/PixelSprite";
import { SPRITES } from "../../components/trails/rpg/sprites";

export type Pin = readonly [number, number];
export type Pins = { head: Pin; neck: Pin; paw: Pin };
export type Slot = "head" | "neck" | "paw";

/** Kojo's pins in Tower Defense (the hat sits a little higher than in fights). */
export const KOJO_PINS: Pins = { head: [9, -2], neck: [8, 4], paw: [11, 7] };

/** Head pieces that sit lower than the default (a crown is flat). */
const HEAD_DROP: Record<string, number> = { "paper-crown-piece": 2 };

export type Piece = { sprite: string; slot: Slot };

/** Base sprite plus pieces, as layers for PixelSprite / the canvas renderer. */
export function dressedLayers(base: string, pins: Pins, pieces: readonly Piece[]): SpriteLayer[] {
  const out: SpriteLayer[] = [{ name: base, x: 0, y: 0 }];
  for (const p of pieces) {
    const art = SPRITES[p.sprite];
    if (!art) continue;
    const h = art.length;
    if (p.slot === "head") out.push({ name: p.sprite, x: pins.head[0] - 1, y: pins.head[1] - h + 3 + (HEAD_DROP[p.sprite] ?? 0) });
    if (p.slot === "neck") out.push({ name: p.sprite, x: pins.neck[0], y: pins.neck[1] });
    if (p.slot === "paw") out.push({ name: p.sprite, x: pins.paw[0], y: pins.paw[1] - Math.floor(h / 2) });
  }
  return out;
}

/** Register a drawn character's pixels and return its sprite key. The key carries a
 *  hash of the pixels, so an edited drawing never hits a stale layout cache. */
export function registerDrawnSprite(id: number, pixels: readonly string[]): string {
  let h = 0;
  for (const ch of pixels.join("/")) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  const key = `td-drawn-${id}-${(h >>> 0).toString(36)}`;
  SPRITES[key] = pixels;
  return key;
}
