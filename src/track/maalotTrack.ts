import data from './maalot.json';
import { Terrain, type TerrainGrid } from './terrain';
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
};

export const MAALOT_ATTRIBUTION: string = data.attribution;

export function maalotScenery(track: Track): {
  terrain: Terrain;
  buildings: { p: [number, number][]; h: number | null }[];
  streets: [number, number][][];
} {
  return {
    terrain: new Terrain(data.terrain as TerrainGrid, track),
    buildings: data.buildings as { p: [number, number][]; h: number | null }[],
    streets: data.streets as [number, number][][],
  };
}
