import data from './maalot.json';
import { Terrain, type TerrainGrid } from './terrain';
import type { TownData } from '../render/dayTown';
import { Track, type TrackDef } from './track';

/**
 * Ma'alot-Tarshiha street circuit, built from real map data by
 * scripts/osm_to_track.py: Shlomo Sarira › Sderot 43 HaMaapilim ›
 * Sderot Jerusalem › Marva › Sderot HaNasi Ben Zvi, about 2.6 km with
 * ~42 m of real climb (504–546 m above sea level).
 *
 * The streets are real; the 14 m width, kerbs and barriers are the game's,
 * so the car has room to slide.
 */
export const MAALOT: TrackDef = {
  name: "Ma'alot-Tarshiha",
  points: data.points as [number, number][],
  heights: data.heights,
  outside: 'pavement',
};

/** The town's name as it appears on its own signs. */
export const MAALOT_NAMES = { he: 'מעלות-תרשיחא', ar: 'معلوت ترشيحا', en: "Ma'alot-Tarshiha" };

export const MAALOT_ATTRIBUTION = `${data.attribution} · Imagery: Sentinel-2 cloudless 2016 by EOX (CC BY 4.0)`;

export function maalotTerrain(track: Track): Terrain {
  return new Terrain(data.terrain as TerrainGrid, track);
}

export const MAALOT_TOWN = data as unknown as TownData;

/** Real elevation (m above sea level) that the game's y = 0 stands for. */
export const MAALOT_DATUM: number = data.datum;
