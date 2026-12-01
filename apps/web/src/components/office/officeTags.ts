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

export function deriveOffices(
  threads: ReadonlyArray<{
    readonly key: string;
    readonly tags: ReadonlyArray<string>;
    readonly createdAt: string;
    readonly hidden: boolean;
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
  const candidates = visible
    .filter((thread) => thread.tags.includes(MANAGER_TAG))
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
