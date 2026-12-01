import { describe, expect, it } from "vite-plus/test";

import {
  APPEARANCE_OPTIONS,
  appearanceForSeed,
  DEFAULT_AVATAR,
  isAppearance,
  type CharacterAppearance,
} from "./officeAppearance";
import { characterLayerUrls, PROP_SHEETS } from "./officeSprites";

const seeds = Array.from({ length: 200 }, (_, index) => `env:thread-${index}`);

const isListed = (appearance: CharacterAppearance) =>
  APPEARANCE_OPTIONS.body.includes(appearance.body) &&
  APPEARANCE_OPTIONS.skin.includes(appearance.skin) &&
  APPEARANCE_OPTIONS.eyes.includes(appearance.eyes) &&
  APPEARANCE_OPTIONS.hair.styles.includes(appearance.hair.style) &&
  APPEARANCE_OPTIONS.hair.colors.includes(appearance.hair.color) &&
  APPEARANCE_OPTIONS.top.styles.includes(appearance.top.style) &&
  APPEARANCE_OPTIONS.top.colors.includes(appearance.top.color) &&
  APPEARANCE_OPTIONS.legs.styles.includes(appearance.legs.style) &&
  APPEARANCE_OPTIONS.legs.colors.includes(appearance.legs.color) &&
  APPEARANCE_OPTIONS.feet.styles.includes(appearance.feet.style) &&
  APPEARANCE_OPTIONS.feet.colors.includes(appearance.feet.color);

describe("appearanceForSeed", () => {
  it("returns the same appearance for the same seed", () => {
    expect(appearanceForSeed("env:thread-1")).toEqual(appearanceForSeed("env:thread-1"));
  });

  it("only picks values listed in APPEARANCE_OPTIONS", () => {
    for (const seed of seeds) expect(isListed(appearanceForSeed(seed))).toBe(true);
  });

  it("varies appearance across seeds", () => {
    const distinct = new Set(seeds.map((seed) => JSON.stringify(appearanceForSeed(seed))));
    expect(distinct.size).toBeGreaterThanOrEqual(20);
  });
});

describe("isAppearance", () => {
  it("rejects a malformed stored avatar", () => {
    expect(isAppearance({ body: "robot" })).toBe(false);
    expect(isAppearance(null)).toBe(false);
    expect(isAppearance({ ...DEFAULT_AVATAR, hair: { style: "mohawk", color: "black" } })).toBe(
      false,
    );
  });

  it("accepts the default avatar", () => {
    expect(isAppearance(DEFAULT_AVATAR)).toBe(true);
  });
});

describe("characterLayerUrls", () => {
  it("returns seven layer urls in paint order", () => {
    const urls = characterLayerUrls(DEFAULT_AVATAR);
    expect(urls).toHaveLength(7);
    expect(urls[0]).toContain("body");
    expect(urls[6]).toContain("hair");
  });

  it("resolves every layer to a bundled sheet", () => {
    for (const seed of seeds) {
      for (const url of characterLayerUrls(appearanceForSeed(seed))) expect(url).toBeTruthy();
    }
  });
});

describe("PROP_SHEETS", () => {
  it("resolves every decor sprite to a bundled sheet", () => {
    for (const sprite of Object.values(PROP_SHEETS)) expect(sprite.url).toBeTruthy();
  });
});
