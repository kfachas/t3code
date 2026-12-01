import type { CharacterAppearance } from "./officeAppearance";

const SHEETS = import.meta.glob<string>("./assets/lpc/**/*.png", {
  query: "?url",
  import: "default",
  eager: true,
});

const sheet = (path: string): string => SHEETS[`./assets/lpc/${path}.png`] ?? "";

export function characterLayerUrls(appearance: CharacterAppearance): ReadonlyArray<string> {
  const { body } = appearance;
  return [
    sheet(`body/${body}`),
    sheet(`legs/${body}-${appearance.legs.style}-${appearance.legs.color}`),
    sheet(`feet/${body}-${appearance.feet.style}-${appearance.feet.color}`),
    sheet(`top/${body}-${appearance.top.style}-${appearance.top.color}`),
    sheet(`head/${body}-${appearance.skin}`),
    sheet(`eyes/${appearance.eyes}`),
    sheet(`hair/${appearance.hair.style}-${appearance.hair.color}`),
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

const BED_COLUMN = 128;
const DORM_BED = 2;
const INFIRMARY_BED = 6;

export const PROP_SHEETS = {
  floorWood: prop("floor-wood", 32, 32, 32, 32),
  floorDark: prop("floor-wood", 0, 128, 32, 32),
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
  vending: prop("vending", 0, 0, 64, 64),
  copier: prop("copier", 0, 0, 64, 64),
  bedHead: prop("bed", DORM_BED * BED_COLUMN + 77, 97, 44, 26),
  bedBlanket: prop("bed", DORM_BED * BED_COLUMN + 11, 72, 47, 58),
  cotHead: prop("bed", INFIRMARY_BED * BED_COLUMN + 77, 97, 44, 26),
  cotBlanket: prop("bed", INFIRMARY_BED * BED_COLUMN + 11, 72, 47, 58),
} satisfies Record<string, PropSprite>;
