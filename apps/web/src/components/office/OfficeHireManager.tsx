import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadTag } from "@t3tools/contracts";
import { Schema } from "effect";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { updateClientSettings } from "../../hooks/useSettings";
import { newMessageId, newThreadId } from "../../lib/utils";
import { useProjects, useThreadShells } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { END_OF_DAY_PROMPT, MANAGER_BRIEF } from "./officeManagers";

const isThreadTag = Schema.is(ThreadTag);
const END_OF_DAY_TIME = "18:00";
const WORKDAYS = [1, 2, 3, 4, 5];

export function OfficeHireManager(props: {
  readonly office: string;
  readonly managers: Readonly<Record<string, string>>;
  readonly onDone: (warning: string | null) => void;
}) {
  const gt = useGT();
  const projects = useProjects();
  const shells = useThreadShells();
  const [projectKey, setProjectKey] = useState(() =>
    projects[0] === undefined ? "" : `${projects[0].environmentId}:${projects[0].id}`,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const setTag = useOrchestrationCommand(threadEnvironment.setTag, { reportFailure: false });
  const upsertTask = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    reportFailure: false,
  });

  const project = projects.find(
    (candidate) => `${candidate.environmentId}:${candidate.id}` === projectKey,
  );
  const template = project
    ? shells.find(
        (shell) =>
          shell.environmentId === project.environmentId &&
          shell.projectId === project.id &&
          shell.lineage.parentThreadId === null,
      )
    : undefined;

  const hire = async () => {
    if (project === undefined || template === undefined || !isThreadTag(props.office)) return;
    setBusy(true);
    setError(null);
    const environmentId = project.environmentId;
    const threadId = newThreadId();
    const modes = {
      modelSelection: template.modelSelection,
      runtimeMode: template.runtimeMode,
      interactionMode: template.interactionMode,
    };
    const launched = await startTurn({
      environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: MANAGER_BRIEF(props.office),
          attachments: [],
        },
        ...modes,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title: props.office,
            ...modes,
            branch: null,
            worktreePath: null,
            createdAt: new Date().toISOString(),
          },
        },
      },
    });
    if (launched._tag === "Failure") {
      setError(gt("Could not hire the manager."));
      setBusy(false);
      return;
    }
    const tagged = await setTag({
      environmentId,
      input: { threadId, tag: props.office, tagged: true },
    });
    if (tagged._tag === "Failure") {
      setError(gt("The manager thread was created but could not join the office."));
      setBusy(false);
      return;
    }
    try {
      await updateClientSettings({
        officeManagers: {
          ...props.managers,
          [props.office]: scopedThreadKey(scopeThreadRef(environmentId, threadId)),
        },
      });
    } catch {
      setError(gt("Could not hire the manager."));
      setBusy(false);
      return;
    }
    const scheduled = await upsertTask({
      environmentId,
      input: {
        title: gt("{office} end of day", { office: props.office }),
        prompt: END_OF_DAY_PROMPT,
        enabled: true,
        schedule: { type: "fixed_time", timeOfDay: END_OF_DAY_TIME, weekdays: WORKDAYS },
        projectId: project.id,
        threadId,
        threadMode: "continue",
        workspaceStrategy: { type: "root" },
        ...modes,
      },
    });
    setBusy(false);
    props.onDone(
      scheduled._tag === "Failure"
        ? gt("The manager is hired, but its end-of-day task could not be scheduled.")
        : null,
    );
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-2">
      <label className="flex flex-col gap-1 text-xs">
        <span className="text-muted-foreground">
          <T>Project of the manager</T>
        </span>
        <select
          className="h-7 rounded-md border border-input bg-background px-2 text-xs"
          value={projectKey}
          onChange={(event) => setProjectKey(event.currentTarget.value)}
        >
          {projects.map((candidate) => (
            <option
              key={`${candidate.environmentId}:${candidate.id}`}
              value={`${candidate.environmentId}:${candidate.id}`}
            >
              {candidate.title}
            </option>
          ))}
        </select>
      </label>
      {project !== undefined && template === undefined ? (
        <p className="text-muted-foreground text-xs">
          <T>
            Start one thread in this project first: the manager reuses its model and permissions.
          </T>
        </p>
      ) : null}
      {error === null ? null : <p className="text-destructive-foreground text-xs">{error}</p>}
      <Button size="compact" disabled={busy || template === undefined} onClick={() => void hire()}>
        <T>Hire the manager</T>
      </Button>
    </div>
  );
}
