const OFFICE_TAG_PREFIX = "bureau/";
export const MANAGER_TAG = "manager";

export const officeTagOf = (name: string) => `${OFFICE_TAG_PREFIX}${name}`;

export function officeNameOf(tag: string): string | null {
  return tag.startsWith(OFFICE_TAG_PREFIX) && tag.length > OFFICE_TAG_PREFIX.length
    ? tag.slice(OFFICE_TAG_PREFIX.length)
    : null;
}

export const officeNamesOf = (tags: ReadonlyArray<string>) =>
  tags.flatMap((tag) => officeNameOf(tag) ?? []).toSorted();

const MAX_TAG_LENGTH = 64;
export const OFFICE_NAME_MAX_LENGTH = MAX_TAG_LENGTH - OFFICE_TAG_PREFIX.length;

export const isValidOfficeName = (name: string) => {
  const trimmed = name.trim();
  return trimmed !== "" && !/[\r\n]/.test(trimmed) && officeTagOf(trimmed).length <= MAX_TAG_LENGTH;
};

export function officeMoveChanges(
  tags: ReadonlyArray<string>,
  target: string | null,
): ReadonlyArray<{ readonly tag: string; readonly tagged: boolean }> {
  const offices = officeNamesOf(tags);
  const removals = offices.filter((office) => office !== target);
  const joining = target !== null && !offices.includes(target);
  const changes = removals.map((office) => ({ tag: officeTagOf(office), tagged: false }));
  if ((removals.length > 0 || joining) && tags.includes(MANAGER_TAG)) {
    changes.push({ tag: MANAGER_TAG, tagged: false });
  }
  if (joining) changes.push({ tag: officeTagOf(target), tagged: true });
  return changes;
}

export function deriveOffices(
  threads: ReadonlyArray<{
    readonly key: string;
    readonly tags: ReadonlyArray<string>;
    readonly createdAt: string;
    readonly hidden: boolean;
    readonly archived?: boolean;
  }>,
): {
  readonly officeNames: ReadonlyArray<string>;
  readonly managers: Readonly<Record<string, string>>;
} {
  const visible = threads.filter((thread) => !thread.hidden);
  const officeNames = [
    ...new Set(visible.flatMap((thread) => officeNamesOf(thread.tags))),
  ].toSorted();
  const managers: Record<string, string> = {};
  const candidates = threads
    .filter((thread) => thread.archived !== true && thread.tags.includes(MANAGER_TAG))
    .toSorted((left, right) =>
      left.createdAt === right.createdAt
        ? left.key < right.key
          ? -1
          : 1
        : left.createdAt < right.createdAt
          ? -1
          : 1,
    );
  for (const thread of candidates) {
    const office = officeNamesOf(thread.tags)[0];
    if (office !== undefined && managers[office] === undefined) managers[office] = thread.key;
  }
  return { officeNames, managers };
}
