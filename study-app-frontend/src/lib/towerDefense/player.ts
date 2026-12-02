// Who you play as in Tower Defense, dressed in what you have on, and the powers that
// brings. Shared by the game setup and the wardrobe.

import { useMemo } from "react";
import type { SpriteLayer } from "../../components/trails/rpg/PixelSprite";
import type { TDCosmetic, TDProfile } from "../types";
import { KOJO_PINS, dressedLayers, registerDrawnSprite, type Piece } from "./dress";
import { loadoutFrom } from "./engine";

export type Player = {
  layers: SpriteLayer[];
  name: string;
  worn: TDCosmetic[];
  pieces: Piece[];
  loadout: ReturnType<typeof loadoutFrom>;
};

/** The cosmetics a profile has on, in head / neck / paw order (locked ones skipped). */
export function wornCosmetics(profile: TDProfile | null): TDCosmetic[] {
  const worn: TDCosmetic[] = [];
  if (!profile) return worn;
  for (const slot of ["head", "neck", "paw"] as const) {
    const key = profile.equipped[slot];
    const item = profile.cosmetics.find((c) => c.key === key && c.unlocked);
    if (item) worn.push(item);
  }
  return worn;
}

export function usePlayer(profile: TDProfile | null): Player {
  return useMemo(() => {
    const worn = wornCosmetics(profile);
    const pieces: Piece[] = worn.map((c) => ({ sprite: c.sprite, slot: c.slot }));
    const drawn = profile?.characters.find((c) => c.id === profile.character_id) ?? null;
    const layers: SpriteLayer[] = drawn
      ? dressedLayers(registerDrawnSprite(drawn.id, drawn.pixels), drawn.pins, pieces)
      : dressedLayers("kojo", KOJO_PINS, pieces);
    return { layers, name: drawn?.name ?? "Kojo", worn, pieces, loadout: loadoutFrom(worn.map((c) => c.effect)) };
  }, [profile]);
}
