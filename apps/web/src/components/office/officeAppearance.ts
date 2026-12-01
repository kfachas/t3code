export interface CharacterAppearance {
  readonly body: "masculine" | "feminine";
  readonly skin: string;
  readonly eyes: string;
  readonly hair: { readonly style: string; readonly color: string };
  readonly top: { readonly style: string; readonly color: string };
  readonly legs: { readonly style: string; readonly color: string };
  readonly feet: { readonly style: string; readonly color: string };
}

type StyledPart = "hair" | "top" | "legs" | "feet";

type StyleOptions = {
  readonly styles: ReadonlyArray<string>;
  readonly colors: ReadonlyArray<string>;
};

export const APPEARANCE_OPTIONS: {
  readonly body: ReadonlyArray<CharacterAppearance["body"]>;
  readonly skin: ReadonlyArray<string>;
  readonly eyes: ReadonlyArray<string>;
} & Record<StyledPart, StyleOptions> = {
  body: ["masculine", "feminine"],
  skin: ["peach", "tan", "bronze", "coffee"],
  eyes: ["brown", "blue", "green"],
  hair: {
    styles: ["parted", "cowlick", "bob", "bun"],
    colors: ["black", "brown", "blonde", "chestnut", "ruby"],
  },
  top: {
    styles: ["polo", "longsleeve"],
    colors: ["navy", "coral", "emerald", "amber", "charcoal", "cornflower"],
  },
  legs: { styles: ["pants"], colors: ["denim", "charcoal", "black", "brown"] },
  feet: { styles: ["shoes"], colors: ["black", "brown"] },
};

export const DEFAULT_AVATAR: CharacterAppearance = {
  body: "masculine",
  skin: "peach",
  eyes: "brown",
  hair: { style: "parted", color: "black" },
  top: { style: "polo", color: "navy" },
  legs: { style: "pants", color: "charcoal" },
  feet: { style: "shoes", color: "black" },
};

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export function appearanceForSeed(seed: string): CharacterAppearance {
  const pick = <T>(values: ReadonlyArray<T>, salt: string): T =>
    values[fnv1a(`${salt}:${seed}`) % values.length]!;
  const styled = (part: StyledPart) => ({
    style: pick(APPEARANCE_OPTIONS[part].styles, `${part}-style`),
    color: pick(APPEARANCE_OPTIONS[part].colors, `${part}-color`),
  });
  return {
    body: pick(APPEARANCE_OPTIONS.body, "body"),
    skin: pick(APPEARANCE_OPTIONS.skin, "skin"),
    eyes: pick(APPEARANCE_OPTIONS.eyes, "eyes"),
    hair: styled("hair"),
    top: styled("top"),
    legs: styled("legs"),
    feet: styled("feet"),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const listed = (values: ReadonlyArray<string>, value: unknown) =>
  typeof value === "string" && values.includes(value);

const isStyled = (part: StyledPart, value: unknown) =>
  isRecord(value) &&
  listed(APPEARANCE_OPTIONS[part].styles, value.style) &&
  listed(APPEARANCE_OPTIONS[part].colors, value.color);

export function isAppearance(value: unknown): value is CharacterAppearance {
  return (
    isRecord(value) &&
    listed(APPEARANCE_OPTIONS.body, value.body) &&
    listed(APPEARANCE_OPTIONS.skin, value.skin) &&
    listed(APPEARANCE_OPTIONS.eyes, value.eyes) &&
    isStyled("hair", value.hair) &&
    isStyled("top", value.top) &&
    isStyled("legs", value.legs) &&
    isStyled("feet", value.feet)
  );
}
