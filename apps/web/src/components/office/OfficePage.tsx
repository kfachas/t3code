import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ThreadTag } from "@t3tools/contracts";
import { Schema } from "effect";
import { T, useGT } from "gt-react";
import { Building2Icon, UserRoundIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { serverEnvironment } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { SidebarInset } from "../ui/sidebar";
import { OfficeAgentPanel } from "./OfficeAgentPanel";
import { OfficeAvatarEditor } from "./OfficeAvatarEditor";
import { OfficeHireManager } from "./OfficeHireManager";
import { computeReminders, managerTasks } from "./officeManagers";
import { MANAGER_TAG, officeTagOf } from "./officeTags";
import { appearanceForSeed, DEFAULT_AVATAR, isAppearance } from "./officeAppearance";
import { buildOfficeLayout, type OfficeRoomRequest } from "./officeLayout";
import { buildOfficeModel, type OfficeModel, type OfficeRoomKey } from "./officeModel";
import { createOfficeRenderer, type OfficeRenderer, type OfficeSceneAgent } from "./officeRenderer";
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
  const mode = useClientSettings((settings) => settings.officeMode);
  const storedAvatar = useClientSettings((settings) => settings.officeAvatar);
  const avatar = isAppearance(storedAvatar) ? storedAvatar : DEFAULT_AVATAR;
  const [deferredKeys, setDeferredKeys] = useState<ReadonlyArray<string>>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [nearKey, setNearKey] = useState<string | null>(null);
  const [editingAvatar, setEditingAvatar] = useState(false);
  const [managingOffices, setManagingOffices] = useState(false);
  const reminderMinutes = useClientSettings((settings) => settings.officeReminderMinutes);
  const nowMinute = useNowMinute();
  const [acknowledged, setAcknowledged] = useState<Readonly<Record<string, string>>>({});
  const [hiringFor, setHiringFor] = useState<string | null>(null);
  const [hireWarnings, setHireWarnings] = useState<Readonly<Record<string, string>>>({});
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<OfficeRenderer | null>(null);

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
  const occupants = new Map<OfficeRoomKey, number>();
  for (const placement of model.placements) {
    if (placement.besideKey !== null) continue;
    occupants.set(placement.room, (occupants.get(placement.room) ?? 0) + 1);
  }
  const queueLength = (name: "approvals" | "requests") =>
    model.placements.filter((placement) => placement.queue?.name === name).length;
  const approvals = queueLength("approvals");
  const requests = queueLength("requests");
  const rooms: Array<OfficeRoomRequest> = model.rooms.map((key) =>
    key === "boss"
      ? { key, occupants: 0, queues: { approvals, requests } }
      : { key, occupants: occupants.get(key) ?? 0 },
  );
  const layout = buildOfficeLayout(rooms);
  const agents: Array<OfficeSceneAgent> = model.placements.flatMap((placement) => {
    const shell = byKey.get(placement.key);
    if (shell === undefined) return [];
    return [
      {
        key: placement.key,
        label: shell.title,
        appearance: appearanceForSeed(placement.key),
        placement,
        isSubagent: shell.lineage.relationshipToParent === "subagent",
        workingSince: shell.runtime?.activityStartedAt ?? shell.latestRun?.startedAt ?? null,
      },
    ];
  });

  const roomLabel = (key: OfficeRoomKey) => {
    switch (key) {
      case "boss":
        return gt("Your office");
      case "open":
        return gt("Open space");
      case "scheduled":
        return gt("Scheduled tasks");
      case "lounge":
        return gt("Lounge");
      default:
        return key.slice("group:".length);
    }
  };
  const latest = useRef({
    model,
    roomLabel,
    select,
    approvalsLabel: "",
    requestsLabel: "",
    meLabel: "",
  });

  const mountOffice = (canvas: HTMLCanvasElement | null) => {
    if (canvas === null) return;
    canvasRef.current = canvas;
    const renderer = createOfficeRenderer(canvas, {
      onSelect: (key) => latest.current.select(key),
      onNearChange: setNearKey,
      onInteractBoss: () => latest.current.select(queueHead(latest.current.model)?.key ?? null),
      labels: {
        room: (key) => latest.current.roomLabel(key),
        queue: (name) =>
          name === "approvals" ? latest.current.approvalsLabel : latest.current.requestsLabel,
        me: () => latest.current.meLabel,
      },
    });
    rendererRef.current = renderer;
    canvas.focus();
    return () => {
      renderer.dispose();
      rendererRef.current = null;
      canvasRef.current = null;
    };
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes the office scene, mode and avatar into the imperative canvas renderer
  useEffect(() => {
    latest.current = {
      model,
      roomLabel,
      select,
      approvalsLabel: gt("Approvals"),
      requestsLabel: gt("Requests"),
      meLabel: gt("You"),
    };
    rendererRef.current?.setMode(mode);
    rendererRef.current?.setAvatar(avatar);
    rendererRef.current?.update({ layout, agents });
  });

  const selected =
    selectedKey === null
      ? null
      : (model.placements.find((placement) => placement.key === selectedKey) ?? null);
  const selectedShell = selectedKey === null ? undefined : byKey.get(selectedKey);
  const selectedOffice = selectedKey === null ? undefined : managerOfficeByKey.get(selectedKey);
  const near = nearKey === null ? undefined : byKey.get(nearKey);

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

  const switchMode = (next: "avatar" | "free") => {
    void updateClientSettings({ officeMode: next });
    canvasRef.current?.focus();
  };
  const close = () => {
    setSelectedKey(null);
    canvasRef.current?.focus();
  };

  return (
    <SidebarInset
      {...workspaceAreaProps("office", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="relative flex min-h-0 flex-1 overflow-hidden bg-background">
        <canvas
          ref={mountOffice}
          className="absolute inset-0 size-full outline-none [image-rendering:pixelated]"
        />
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center gap-2">
          <div className="pointer-events-auto flex overflow-hidden rounded-lg border border-border bg-popover">
            <Button
              size="compact"
              variant={mode === "avatar" ? "default" : "ghost"}
              onClick={() => switchMode("avatar")}
            >
              <T>With my character</T>
            </Button>
            <Button
              size="compact"
              variant={mode === "free" ? "default" : "ghost"}
              onClick={() => switchMode("free")}
            >
              <T>Without character</T>
            </Button>
          </div>
          <Button
            className="pointer-events-auto"
            size="compact"
            variant="outline"
            onClick={() => setEditingAvatar(true)}
          >
            <UserRoundIcon />
            <T>My character</T>
          </Button>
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

        {editingAvatar ? (
          <OfficeAvatarEditor avatar={avatar} onClose={() => setEditingAvatar(false)} />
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
                      rendererRef.current?.focusAgent(key);
                    },
                  },
                })}
          />
        ) : null}

        {mode === "avatar" && near !== undefined && selected === null ? (
          <div className="-translate-x-1/2 pointer-events-none absolute bottom-12 left-1/2 z-10 rounded-lg border border-border bg-popover px-3 py-1.5 text-xs">
            <Kbd>X</Kbd> <T>Talk to</T> {near.title}
          </div>
        ) : null}

        <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg bg-popover/80 px-2 py-1 text-muted-foreground text-xs">
          {mode === "avatar" ? (
            <T>Arrows or ZQSD/WASD to walk, X to interact, wheel to zoom</T>
          ) : (
            <T>Drag to move, click an agent, wheel to zoom</T>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
