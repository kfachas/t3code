import type { CharacterAppearance } from "./officeAppearance";

const SHEETS = import.meta.glob<string>("./assets/lpc/**/*.png", {
  query: "?url",
  import: "default",
  eager: true,
});

const sheet = (path: string): string => SHEETS[`./assets/lpc/${path}.png`] ?? "";

export type CharacterAnimation = "walk" | "idle" | "sitting";

export function characterLayerUrls(
  appearance: CharacterAppearance,
  animation: CharacterAnimation = "walk",
): ReadonlyArray<string> {
  const { body } = appearance;
  const folder = (layer: string) => (animation === "walk" ? layer : `${layer}/${animation}`);
  return [
    sheet(`${folder("body")}/${body}`),
    sheet(`${folder("legs")}/${body}-${appearance.legs.style}-${appearance.legs.color}`),
    sheet(`${folder("feet")}/${body}-${appearance.feet.style}-${appearance.feet.color}`),
    sheet(`${folder("top")}/${body}-${appearance.top.style}-${appearance.top.color}`),
    sheet(`${folder("head")}/${body}-${appearance.skin}`),
    sheet(`${folder("eyes")}/${appearance.eyes}`),
    sheet(`${folder("hair")}/${appearance.hair.style}-${appearance.hair.color}`),
  ];
}

export interface PropSprite {
  readonly url: string;
  readonly crop: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

const prop = (name: string, x: number, y: number, w: number, h: number): PropSprite => ({
  url: sheet(`decor/${name}`),
  crop: { x, y, w, h },
});

export const PROP_SHEETS = {
  floorWood: prop("floor-wood", 32, 32, 32, 32),
  floorTile: prop("floor-tile", 32, 32, 32, 32),
  floorCream: prop("floor-tile", 0, 0, 32, 32),
  floorBoss: prop("floor-herringbone", 64, 32, 32, 32),
  floorHall: prop("floor-herringbone", 0, 32, 32, 32),
  wallTop: prop("wall", 32, 0, 32, 48),
  wallFace: prop("wall", 32, 48, 32, 48),
  desk: prop("desk", 0, 78, 64, 36),
  deskLight: prop("desk", 64, 78, 64, 36),
  deskWood: prop("desk", 128, 78, 64, 36),
  chair: prop("chair", 0, 0, 32, 32),
  laptop: prop("laptop", 32, 0, 32, 32),
  planter: prop("planter", 32, 0, 32, 64),
  waterCooler: prop("water-cooler", 0, 0, 32, 64),
  vending: prop("vending", 16, 0, 80, 64),
  copier: prop("copier", 0, 0, 64, 64),
  sofa: prop("sofa", 161, 17, 94, 38),
  sofaBack: prop("sofa", 161, 65, 94, 31),
  rugRainbow: prop("rug-rainbow", 2, 1, 92, 62),
  rugTeal: prop("rug-vine", 0, 0, 160, 64),
  rugPink: prop("rug-vine", 0, 64, 160, 64),
  fridge: prop("fridge", 0, 0, 30, 64),
  counter: prop("countertop", 48, 140, 144, 46),
  coffeeMaker: prop("coffee-maker", 8, 2, 15, 29),
  table: prop("table", 0, 12, 96, 36),
  officeChairUp: prop("chair", 4, 46, 24, 34),
  officeChairDown: prop("chair", 4, 3, 24, 29),
  tv: prop("tv", 238, 14, 68, 43),
  bookcase: prop("cabinet", 64, 100, 64, 70),
  lamp: prop("lamp", 4, 2, 24, 49),
  fern: prop("planter", 128, 10, 32, 74),
  smallPlant: prop("planter", 98, 48, 28, 36),
  clock: prop("clock", 7, 22, 18, 71),
  bin: prop("bin", 9, 0, 14, 31),
  paintingWave: prop("paintings", 74, 0, 44, 32),
  paintingForest: prop("paintings", 14, 3, 37, 28),
  paintingPanorama: prop("paintings", 7, 69, 81, 25),
  posterA: prop("posters", 3, 39, 24, 36),
  posterB: prop("posters", 67, 35, 27, 40),
  posterC: prop("posters", 102, 69, 19, 23),
  posterD: prop("posters", 135, 67, 18, 24),
  wallLight: prop("wall-light", 6, 4, 20, 28),
} satisfies Record<string, PropSprite>;

export type PropSheetName = keyof typeof PROP_SHEETS;
