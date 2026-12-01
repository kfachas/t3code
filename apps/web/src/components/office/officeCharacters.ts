import type { CharacterAppearance } from "./officeAppearance";
import { characterLayerUrls } from "./officeSprites";

const SHEET_WIDTH = 512;
const SHEET_HEIGHT = 256;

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

export function composeCharacter(appearance: CharacterAppearance): Promise<HTMLCanvasElement> {
  const key = appearanceKey(appearance);
  const cached = composed.get(key);
  if (cached !== undefined) return cached;
  const composing = Promise.all(characterLayerUrls(appearance).map(loadImage)).then((layers) => {
    const canvas = document.createElement("canvas");
    canvas.width = SHEET_WIDTH;
    canvas.height = SHEET_HEIGHT;
    const context = canvas.getContext("2d");
    if (context !== null) for (const layer of layers) context.drawImage(layer, 0, 0);
    return canvas;
  });
  composed.set(key, composing);
  return composing;
}
