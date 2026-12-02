import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ThreadTag } from "@t3tools/contracts";
import { Schema } from "effect";
import { T, useGT } from "gt-react";
import { Building2Icon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { serverEnvironment } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { OfficeAgentPanel } from "./OfficeAgentPanel";
import { OfficeHireManager } from "./OfficeHireManager";
import { computeReminders, managerTasks } from "./officeManagers";
import { buildOfficeGraph } from "./officeGraph";
import { createOfficeGraphRenderer, type OfficeGraphRenderer } from "./officeGraphRenderer";
import { MANAGER_TAG, officeMoveChanges, officeTagOf } from "./officeTags";
import { buildOfficeModel, type OfficeModel } from "./officeModel";
import { useOfficeAgents } from "./useOfficeAgents";

const isThreadTag = Schema.is(ThreadTag);

const queueHead = (model: OfficeModel) =>
  model.placements.find(
    (placement) => placement.queue?.name === "approvals" && placement.queue.position === 1,
  ) ??
  model.placements.find(
    (placement) => placement.queue?.name === "requests" && placement.queue.position === 1,
  ) ??
  null;

export function OfficePage() {
  const gt = useGT();
  const { inputs, byKey, scheduledTasks, offices } = useOfficeAgents();
  const officeTags = offices.officeNames;
  const managers = offices.managers;
  const setTag = useOrchestrationCommand(threadEnvironment.setTag);
  const setTaskEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled);
  const [deferredKeys, setDeferredKeys] = useState<ReadonlyArray<string>>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [managingOffices, setManagingOffices] = useState(false);
  const reminderMinutes = useClientSettings((settings) => settings.officeReminderMinutes);
  const nowMinute = useNowMinute();
  const [acknowledged, setAcknowledged] = useState<Readonly<Record<string, string>>>({});
  const [hiringFor, setHiringFor] = useState<string | null>(null);
  const [hireWarnings, setHireWarnings] = useState<Readonly<Record<string, string>>>({});
  const rendererRef = useRef<OfficeGraphRenderer | null>(null);

  const withoutReminders = buildOfficeModel({ agents: inputs, officeTags, deferredKeys, managers });
  const reminderInput = {
    model: withoutReminders,
    agents: inputs,
    officeTags,
    managers,
    now: `${nowMinute}:00.000Z`,
    thresholdMinutes: reminderMinutes,
  };
  const overdueByManager = computeReminders({ ...reminderInput, acknowledged: {} });
  const reminders = computeReminders({ ...reminderInput, acknowledged });
  const model = buildOfficeModel({
    agents: inputs,
    officeTags,
    deferredKeys,
    managers,
    reminders,
  });
  const managerOfficeByKey = new Map(Object.entries(managers).map(([tag, key]) => [key, tag]));
  const select = (key: string | null) => {
    setSelectedKey(key);
    if (key !== null && managerOfficeByKey.has(key)) {
      setAcknowledged({ ...acknowledged, [key]: new Date().toISOString() });
    }
  };
  const queueLength = (name: "approvals" | "requests") =>
    model.placements.filter((placement) => placement.queue?.name === name).length;
  const approvals = queueLength("approvals");
  const requests = queueLength("requests");
  const graph = buildOfficeGraph({
    agents: inputs,
    placements: model.placements.filter((placement) => byKey.has(placement.key)),
    officeTags,
    details: (key) => {
      const shell = byKey.get(key);
      return {
        label: shell?.title ?? key,
        workingSince: shell?.runtime?.activityStartedAt ?? shell?.latestRun?.startedAt ?? null,
      };
    },
  });

  const latest = useRef({
    model,
    select,
    moveAgent: (_key: string, _office: string) => {},
    meLabel: "",
    waitingLabel: (count: number) => String(count),
    minutesLabel: (count: number) => String(count),
  });

  const mountOffice = (canvas: HTMLCanvasElement | null) => {
    if (canvas === null) return;
    const renderer = createOfficeGraphRenderer(canvas, {
      onSelect: (key) => latest.current.select(key),
      onSelectMe: () => latest.current.select(queueHead(latest.current.model)?.key ?? null),
      onMove: (key, office) => latest.current.moveAgent(key, office),
      labels: {
        me: () => latest.current.meLabel,
        waiting: (count) => latest.current.waitingLabel(count),
        minutes: (count) => latest.current.minutesLabel(count),
      },
    });
    rendererRef.current = renderer;
    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
  };

  const selected =
    selectedKey === null
      ? null
      : (model.placements.find((placement) => placement.key === selectedKey) ?? null);
  const selectedShell = selectedKey === null ? undefined : byKey.get(selectedKey);
  const selectedOffice = selectedKey === null ? undefined : managerOfficeByKey.get(selectedKey);

  const stopManagerTasks = async (office: string) => {
    const managerKey = managers[office];
    if (managerKey === undefined) return;
    for (const task of managerTasks(scheduledTasks, managerKey)) {
      await setTaskEnabled({
        environmentId: task.environmentId,
        input: { id: task.id, enabled: false },
      });
    }
  };
  const untag = (shell: EnvironmentThreadShell | undefined, tag: string) =>
    shell === undefined || !(shell.source.tags ?? []).includes(tag) || !isThreadTag(tag)
      ? Promise.resolve(null)
      : setTag({
          environmentId: shell.environmentId,
          input: { threadId: shell.id, tag, tagged: false },
        });
  const fireManager = async (office: string) => {
    await stopManagerTasks(office);
    const managerKey = managers[office];
    await untag(managerKey === undefined ? undefined : byKey.get(managerKey), MANAGER_TAG);
  };
  const removeOffice = async (office: string) => {
    await fireManager(office);
    for (const shell of byKey.values()) await untag(shell, officeTagOf(office));
  };
  const moveAgent = async (key: string, office: string) => {
    const shell = byKey.get(key);
    if (shell === undefined) return;
    for (const change of officeMoveChanges(shell.source.tags ?? [], office)) {
      if (!isThreadTag(change.tag)) continue;
      await setTag({
        environmentId: shell.environmentId,
        input: { threadId: shell.id, tag: change.tag, tagged: change.tagged },
      });
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes the live agent graph into the imperative canvas renderer
  useEffect(() => {
    latest.current = {
      model,
      select,
      moveAgent: (key, office) => void moveAgent(key, office),
      meLabel: gt("You"),
      waitingLabel: (count) => gt("{count} waiting", { count }),
      minutesLabel: (count) => gt("{count} min", { count }),
    };
    rendererRef.current?.update(graph);
  });

  const close = () => setSelectedKey(null);

  return (
    <SidebarInset
      {...workspaceAreaProps("office", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="relative flex min-h-0 flex-1 overflow-hidden bg-background">
        <canvas ref={mountOffice} className="absolute inset-0 size-full outline-none" />
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center gap-2">
          <Button
            className="pointer-events-auto"
            size="compact"
            variant="outline"
            onClick={() => setManagingOffices(!managingOffices)}
          >
            <Building2Icon />
            <T>Offices</T>
          </Button>
          <div className="ml-auto flex gap-2 text-xs">
            <span className="rounded-lg border border-border bg-popover px-2 py-1">
              <T>Approvals</T> <b>{approvals}</b>
            </span>
            <span className="rounded-lg border border-border bg-popover px-2 py-1">
              <T>Requests</T> <b>{requests}</b>
            </span>
          </div>
        </div>

        {managingOffices ? (
          <aside className="absolute top-14 left-3 z-10 flex w-64 flex-col gap-2 rounded-xl border border-border bg-popover p-3 text-sm shadow-lg">
            <p className="text-muted-foreground text-xs">
              <T>Offices come from thread tags. Move an agent into a new office from its panel.</T>
            </p>
            {officeTags.map((tag) => (
              <div key={tag} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate">{tag}</span>
                  {managers[tag] === undefined ? (
                    <Button
                      size="compact"
                      variant="outline"
                      onClick={() => setHiringFor(hiringFor === tag ? null : tag)}
                    >
                      <T>Hire a manager</T>
                    </Button>
                  ) : (
                    <span className="truncate text-muted-foreground text-xs">
                      {byKey.get(managers[tag])?.title}
                    </span>
                  )}
                  <Button
                    size="icon-sm"
                    variant="ghost-destructive"
                    aria-label={gt("Remove office {office}", { office: tag })}
                    onClick={() => void removeOffice(tag)}
                  >
                    <XIcon />
                  </Button>
                </div>
                {hireWarnings[tag] ? (
                  <p className="text-destructive-foreground text-xs">{hireWarnings[tag]}</p>
                ) : null}
                {hiringFor === tag && managers[tag] === undefined ? (
                  <OfficeHireManager
                    office={tag}
                    onDone={(warning) => {
                      setHiringFor(null);
                      setHireWarnings({ ...hireWarnings, [tag]: warning ?? "" });
                    }}
                  />
                ) : null}
              </div>
            ))}
          </aside>
        ) : null}

        {selected !== null && selectedShell !== undefined ? (
          <OfficeAgentPanel
            key={selected.key}
            agentKey={selected.key}
            shell={selectedShell}
            placement={selected}
            officeTags={officeTags}
            onClose={close}
            onDefer={(key) => {
              setDeferredKeys([...deferredKeys.filter((candidate) => candidate !== key), key]);
              close();
            }}
            {...(selectedOffice === undefined
              ? {}
              : {
                  manager: {
                    office: selectedOffice,
                    overdue: (
                      overdueByManager.find((reminder) => reminder.managerKey === selected.key)
                        ?.overdueKeys ?? []
                    ).map((key) => ({ key, title: byKey.get(key)?.title ?? key })),
                    onFire: () => void fireManager(selectedOffice),
                    onSelectAgent: (key: string) => {
                      setSelectedKey(key);
                      rendererRef.current?.focus(key);
                    },
                  },
                })}
          />
        ) : null}

        <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg bg-popover/80 px-2 py-1 text-muted-foreground text-xs">
          <T>Drag an agent onto an office to move it, click to act, wheel to zoom</T>
        </div>
      </div>
    </SidebarInset>
  );
}
