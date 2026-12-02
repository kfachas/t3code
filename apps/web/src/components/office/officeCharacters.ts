import type { CharacterAppearance } from "./officeAppearance";
import { characterLayerUrls, type CharacterAnimation } from "./officeSprites";

const FRAME = 64;
const WALK_COLUMNS = 8;
const POSE_COLUMNS = 3;
const DIRECTIONS = 4;

export const ATLAS_ROWS: Record<CharacterAnimation, { readonly x: number; readonly y: number }> = {
  walk: { x: 0, y: 0 },
  idle: { x: 0, y: DIRECTIONS * FRAME },
  sitting: { x: POSE_COLUMNS * FRAME, y: DIRECTIONS * FRAME },
};

const ATLAS_WIDTH = WALK_COLUMNS * FRAME;
const ATLAS_HEIGHT = 2 * DIRECTIONS * FRAME;

const images = new Map<string, Promise<HTMLImageElement>>();
const composed = new Map<string, Promise<HTMLCanvasElement>>();

export function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = images.get(url);
  if (cached !== undefined) return cached;
  const loading = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Failed to load ${url}`));
    image.src = url;
  });
  images.set(url, loading);
  return loading;
}

export const appearanceKey = (appearance: CharacterAppearance) => JSON.stringify(appearance);

const ANIMATIONS: ReadonlyArray<CharacterAnimation> = ["walk", "idle", "sitting"];

export function composeCharacter(appearance: CharacterAppearance): Promise<HTMLCanvasElement> {
  const key = appearanceKey(appearance);
  const cached = composed.get(key);
  if (cached !== undefined) return cached;
  const composing = Promise.all(
    ANIMATIONS.map(async (animation) => ({
      origin: ATLAS_ROWS[animation],
      layers: await Promise.all(characterLayerUrls(appearance, animation).map(loadImage)),
    })),
  ).then((sheets) => {
    const canvas = document.createElement("canvas");
    canvas.width = ATLAS_WIDTH;
    canvas.height = ATLAS_HEIGHT;
    const context = canvas.getContext("2d");
    if (context === null) return canvas;
    for (const { origin, layers } of sheets) {
      for (const layer of layers) context.drawImage(layer, origin.x, origin.y);
    }
    return canvas;
  });
  composed.set(key, composing);
  return composing;
}
