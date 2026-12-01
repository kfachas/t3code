import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";

import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { useThreadShells } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { useUiStateStore } from "../../uiStateStore";
import {
  hasUnseenCompletion,
  resolveSidebarRowStatus,
  resolveThreadLastVisitedAt,
  useSnoozeWakeClock,
} from "../Sidebar.logic";
import type { OfficeAgentInput } from "./officeModel";

const scheduledTasksAtom = environmentAtomList("web-office-scheduled-tasks", (environmentId) =>
  serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
);

const officeAgentKey = (environmentId: EnvironmentId, threadId: ThreadId) =>
  scopedThreadKey(scopeThreadRef(environmentId, threadId));

export function useOfficeAgents(): {
  readonly inputs: ReadonlyArray<OfficeAgentInput>;
  readonly byKey: ReadonlyMap<string, EnvironmentThreadShell>;
} {
  const shells = useThreadShells();
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const environmentIds = [...new Set(shells.map((shell) => shell.environmentId))].toSorted();
  const scheduledQueries = useAtomValue(scheduledTasksAtom(environmentIdsKey(environmentIds)));
  const scheduledKeys = new Set<string>();
  scheduledQueries.forEach((query, index) => {
    const environmentId = environmentIds[index];
    const data = AsyncResult.getOrElse(query, () => null);
    if (environmentId === undefined || data === null) return;
    for (const task of data.tasks) {
      if (task.threadId !== null) scheduledKeys.add(officeAgentKey(environmentId, task.threadId));
    }
  });

  const now = new Date(useSnoozeWakeClock(shells)).toISOString();
  const byKey = new Map<string, EnvironmentThreadShell>();
  const inputs = shells.map((shell): OfficeAgentInput => {
    const key = officeAgentKey(shell.environmentId, shell.id);
    byKey.set(key, shell);
    const lastVisitedAt = resolveThreadLastVisitedAt(
      shell.lastVisitedAt,
      localLastVisitedAtById[key],
    );
    const visited = { ...shell, lastVisitedAt };
    const planToApprove = shell.hasActionableProposedPlan;
    const parentThreadId = shell.lineage.parentThreadId;
    return {
      key,
      parentKey:
        parentThreadId === null ? null : officeAgentKey(shell.environmentId, parentThreadId),
      status: resolveSidebarRowStatus(visited),
      ownsApproval: shell.hasPendingApprovals,
      ownsQuestion: shell.hasPendingUserInput,
      planToApprove,
      unseenCompletion: hasUnseenCompletion(visited),
      waitingSince:
        shell.pendingApprovalAt ??
        shell.pendingUserInputAt ??
        (planToApprove ? (shell.latestRun?.completedAt ?? null) : null),
      tags: shell.source.tags ?? [],
      isScheduled: scheduledKeys.has(key),
      hidden:
        shell.archivedAt !== null ||
        shell.lineage.sideChat === true ||
        effectiveSnoozed(shell, { now }),
    };
  });
  return { inputs, byKey };
}
