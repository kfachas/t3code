import { T, useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useState } from "react";

import { updateClientSettings } from "../../hooks/useSettings";
import { Button } from "../ui/button";
import { APPEARANCE_OPTIONS, type CharacterAppearance } from "./officeAppearance";
import { composeCharacter } from "./officeCharacters";

const FRAME = 64;
const PREVIEW_SCALE = 2;
const FACING_DOWN = 2;

function Choice(props: {
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<string>;
  readonly onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{props.label}</span>
      <select
        className="h-7 rounded-md border border-input bg-background px-2 text-xs"
        value={props.value}
        onChange={(event) => props.onChange(event.currentTarget.value)}
      >
        {props.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

export function OfficeAvatarEditor(props: {
  readonly avatar: CharacterAppearance;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState(props.avatar);
  const drawPreview = (canvas: HTMLCanvasElement | null) => {
    if (canvas === null) return;
    let cancelled = false;
    void composeCharacter(draft).then((sheet) => {
      const context = canvas.getContext("2d");
      if (cancelled || context === null) return;
      context.imageSmoothingEnabled = false;
      context.clearRect(0, 0, FRAME * PREVIEW_SCALE, FRAME * PREVIEW_SCALE);
      context.drawImage(
        sheet,
        0,
        FACING_DOWN * FRAME,
        FRAME,
        FRAME,
        0,
        0,
        FRAME * PREVIEW_SCALE,
        FRAME * PREVIEW_SCALE,
      );
    });
    return () => {
      cancelled = true;
    };
  };

  const styled = (part: "hair" | "top" | "legs" | "feet", label: string) => (
    <>
      {APPEARANCE_OPTIONS[part].styles.length > 1 ? (
        <Choice
          label={label}
          value={draft[part].style}
          options={APPEARANCE_OPTIONS[part].styles}
          onChange={(style) => setDraft({ ...draft, [part]: { ...draft[part], style } })}
        />
      ) : null}
      <Choice
        label={gt("{part} color", { part: label })}
        value={draft[part].color}
        options={APPEARANCE_OPTIONS[part].colors}
        onChange={(color) => setDraft({ ...draft, [part]: { ...draft[part], color } })}
      />
    </>
  );

  return (
    <aside className="pointer-events-auto absolute top-14 left-3 z-10 flex w-72 flex-col gap-2 rounded-xl border border-border bg-popover p-3 text-sm shadow-lg">
      <div className="flex items-center justify-between">
        <h2 className="font-medium">
          <T>My character</T>
        </h2>
        <Button size="icon-sm" variant="ghost" aria-label={gt("Close")} onClick={props.onClose}>
          <XIcon />
        </Button>
      </div>
      <canvas
        key={JSON.stringify(draft)}
        ref={drawPreview}
        width={FRAME * PREVIEW_SCALE}
        height={FRAME * PREVIEW_SCALE}
        className="mx-auto [image-rendering:pixelated]"
      />
      <Choice
        label={gt("Body")}
        value={draft.body}
        options={APPEARANCE_OPTIONS.body}
        onChange={(body) =>
          setDraft({ ...draft, body: body === "feminine" ? "feminine" : "masculine" })
        }
      />
      <Choice
        label={gt("Skin")}
        value={draft.skin}
        options={APPEARANCE_OPTIONS.skin}
        onChange={(skin) => setDraft({ ...draft, skin })}
      />
      <Choice
        label={gt("Eyes")}
        value={draft.eyes}
        options={APPEARANCE_OPTIONS.eyes}
        onChange={(eyes) => setDraft({ ...draft, eyes })}
      />
      {styled("hair", gt("Hair"))}
      {styled("top", gt("Top"))}
      {styled("legs", gt("Pants"))}
      {styled("feet", gt("Shoes"))}
      <Button
        onClick={() => {
          void updateClientSettings({ officeAvatar: draft });
          props.onClose();
        }}
      >
        <T>Save</T>
      </Button>
    </aside>
  );
}
