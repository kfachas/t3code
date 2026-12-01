import {
  createOfficeRoomResolver,
  type OfficeAgentInput,
  type OfficeModel,
  type OfficeReminder,
} from "./officeModel";

const MINUTE_MS = 60_000;

export function computeReminders(input: {
  readonly model: OfficeModel;
  readonly agents: ReadonlyArray<OfficeAgentInput>;
  readonly officeTags: ReadonlyArray<string>;
  readonly managers: Readonly<Record<string, string>>;
  readonly now: string;
  readonly thresholdMinutes: number;
  readonly acknowledged: Readonly<Record<string, string>>;
}): ReadonlyArray<OfficeReminder> {
  const roomOf = createOfficeRoomResolver(input.agents, input.officeTags);
  const byKey = new Map(input.agents.map((agent) => [agent.key, agent]));
  const deadline = new Date(
    Date.parse(input.now) - input.thresholdMinutes * MINUTE_MS,
  ).toISOString();
  const queued = input.model.placements.filter((placement) => placement.queue !== null);
  const reminders: Array<OfficeReminder> = [];
  for (const [tag, managerKey] of Object.entries(input.managers)) {
    if (!input.officeTags.includes(tag)) continue;
    const overdue = queued
      .map((placement) => byKey.get(placement.key))
      .filter(
        (agent): agent is OfficeAgentInput =>
          agent !== undefined &&
          agent.key !== managerKey &&
          agent.waitingSince !== null &&
          agent.waitingSince <= deadline &&
          roomOf(agent) === `group:${tag}`,
      )
      .toSorted((left, right) => (left.waitingSince! < right.waitingSince! ? -1 : 1));
    if (overdue.length === 0) continue;
    const latest = overdue.at(-1)!.waitingSince!;
    const acknowledgedAt = input.acknowledged[managerKey];
    if (acknowledgedAt !== undefined && acknowledgedAt >= latest) continue;
    reminders.push({
      managerKey,
      overdueKeys: overdue.map((agent) => agent.key),
      since: overdue[0]!.waitingSince!,
    });
  }
  return reminders;
}

export interface OfficeScheduledTask {
  readonly environmentId: string;
  readonly id: string;
  readonly threadKey: string | null;
  readonly enabled: boolean;
}

export function managerTasks<Task extends OfficeScheduledTask>(
  tasks: ReadonlyArray<Task>,
  managerKey: string,
): ReadonlyArray<Task> {
  return tasks.filter((task) => task.enabled && task.threadKey === managerKey);
}

export const MANAGER_BRIEF = (office: string) =>
  [
    `Tu es le manager du bureau « ${office} ».`,
    "Quand je te confie une mission, exécute-la toi-même ou délègue-la à un agent avec l'outil delegate_task, dans ce projet.",
    "Suis l'avancement de tes délégués et fais-moi un point court quand une mission se termine.",
    "Ne règle, n'archive et ne supprime jamais un thread sans mon accord explicite : demande-le moi d'abord par une question.",
    "Réponds juste « Prêt » à ce premier message.",
  ].join("\n");

export const END_OF_DAY_PROMPT = [
  "Point de fin de journée.",
  "Relis les threads que tu as délégués (t3_thread_list, t3_thread_read).",
  "Pose-moi une seule question qui liste ceux dont le travail est terminé et qui peuvent être clôturés, avec une ligne de résumé chacun.",
  "Après ma réponse, règle uniquement ceux que j'ai validés avec t3_thread_organize (settle). Ne touche à aucun autre thread.",
].join("\n");
