import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ThreadTag } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { Schema } from "effect";
import { XIcon } from "lucide-react";
import { useState } from "react";

import { newMessageId } from "../../lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { environmentThreadDetails, threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { ChildApproval } from "../chat/ChildThreadApprovals";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import type { OfficePlacement } from "./officeModel";
import {
  isValidOfficeName,
  MANAGER_TAG,
  OFFICE_NAME_MAX_LENGTH,
  officeMoveChanges,
  officeNamesOf,
} from "./officeTags";

const isThreadTag = Schema.is(ThreadTag);

export function OfficeAgentPanel(props: {
  readonly agentKey: string;
  readonly shell: EnvironmentThreadShell;
  readonly placement: OfficePlacement;
  readonly officeTags: ReadonlyArray<string>;
  readonly onClose: () => void;
  readonly onDefer: (key: string) => void;
  readonly manager?: {
    readonly office: string;
    readonly overdue: ReadonlyArray<{ readonly key: string; readonly title: string }>;
    readonly onFire: () => void;
    readonly onSelectAgent: (key: string) => void;
  };
}) {
  const { shell, placement, officeTags } = props;
  const gt = useGT();
  const navigate = useNavigate();
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn);
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn);
  const setTag = useOrchestrationCommand(threadEnvironment.setTag);
  const [message, setMessage] = useState("");
  const [office, setOffice] = useState("");

  const queue = placement.queue;
  const threadTags = shell.source.tags ?? [];
  const currentOffices = officeNamesOf(threadTags);
  const approvals = queue?.name === "approvals" ? (pending?.approvals ?? []) : [];

  const statusLabel = (() => {
    if (queue?.name === "approvals") return gt("Waiting for your approval");
    if (queue?.name === "requests") return gt("Waiting for your answer");
    switch (placement.pose) {
      case "work":
        return placement.marker === "blocked" ? gt("Blocked by a subagent") : gt("Working");
      case "sleep":
        return placement.marker === "offline" ? gt("Offline") : gt("Sleeping");
      case "hurt":
        return gt("Failed");
      default:
        return gt("Waiting for guest messages");
    }
  })();

  const openThread = () =>
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });

  const send = async () => {
    const text = message.trim();
    if (text === "") return;
    const result = await startTurn({
      environmentId: shell.environmentId,
      input: {
        threadId: shell.id,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: shell.runtimeMode,
        interactionMode: shell.interactionMode,
        dispatchMode: "queue",
      },
    });
    if (result._tag === "Success") setMessage("");
  };

  const tag = (value: string, tagged: boolean) =>
    isThreadTag(value)
      ? setTag({
          environmentId: shell.environmentId,
          input: { threadId: shell.id, tag: value, tagged },
        })
      : Promise.resolve(null);

  const applyMove = async (target: string | null) => {
    const changes = officeMoveChanges(threadTags, target);
    const dropsManager = changes.some((change) => change.tag === MANAGER_TAG);
    if (dropsManager && props.manager !== undefined) await props.manager.onFire();
    for (const change of changes) {
      if (change.tag === MANAGER_TAG && props.manager !== undefined) continue;
      await tag(change.tag, change.tagged);
    }
  };

  const moveTo = async (target: string) => {
    if (!isValidOfficeName(target)) return;
    await applyMove(target.trim());
    setOffice("");
  };

  const leaveOffice = () => applyMove(null);

  return (
    <aside className="pointer-events-auto absolute top-14 right-3 z-10 flex max-h-[calc(100%-4.5rem)] w-80 flex-col gap-3 overflow-y-auto rounded-xl border border-border bg-popover p-3 text-sm shadow-lg">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-medium">{shell.title}</h2>
          <p className="text-muted-foreground text-xs">{statusLabel}</p>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label={gt("Close")} onClick={props.onClose}>
          <XIcon />
        </Button>
      </div>

      {approvals.map((approval) => (
        <ChildApproval
          key={approval.requestId}
          entry={{ thread: ref, title: shell.title, approval }}
        />
      ))}

      {queue?.name === "approvals" && approvals.length === 0 && shell.hasActionableProposedPlan ? (
        <Button onClick={openThread}>
          <T>Review the plan</T>
        </Button>
      ) : null}

      {props.manager !== undefined && props.manager.overdue.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-muted-foreground text-xs">
            <T>Still waiting for you in this office</T>
          </p>
          {props.manager.overdue.map((entry) => (
            <Button
              key={entry.key}
              size="compact"
              variant="outline"
              className="justify-start"
              onClick={() => props.manager?.onSelectAgent(entry.key)}
            >
              {entry.title}
            </Button>
          ))}
        </div>
      ) : null}

      {queue?.name === "requests" && placement.marker !== "reminder" ? (
        <Button onClick={openThread}>
          <T>Answer in the thread</T>
        </Button>
      ) : null}

      {queue === null ? (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Input
            value={message}
            maxLength={4000}
            placeholder={gt("Send a message…")}
            onChange={(event) => setMessage(event.currentTarget.value)}
          />
          <Button type="submit" disabled={message.trim() === ""}>
            <T>Send</T>
          </Button>
        </form>
      ) : null}

      {placement.pose === "work" ? (
        <Button
          variant="outline"
          onClick={() =>
            void interruptTurn({
              environmentId: shell.environmentId,
              input: { threadId: shell.id },
            })
          }
        >
          <T>Interrupt</T>
        </Button>
      ) : null}

      {queue !== null ? (
        <Button variant="outline" onClick={() => props.onDefer(props.agentKey)}>
          <T>Later (back of the line)</T>
        </Button>
      ) : null}

      <Button variant="outline" onClick={openThread}>
        <T>Open the thread</T>
      </Button>

      {props.manager !== undefined ? (
        <Button variant="ghost-destructive" size="compact" onClick={props.manager.onFire}>
          <T>Remove the manager role</T>
        </Button>
      ) : null}

      <div className="flex flex-col gap-2 border-border border-t pt-3">
        <p className="text-muted-foreground text-xs">
          <T>Office</T>
        </p>
        <div className="flex flex-wrap gap-1">
          {officeTags.map((name) => (
            <Button
              key={name}
              size="compact"
              variant={currentOffices.includes(name) ? "default" : "outline"}
              onClick={() => void moveTo(name)}
            >
              {name}
            </Button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void moveTo(office);
          }}
        >
          <Input
            value={office}
            maxLength={OFFICE_NAME_MAX_LENGTH}
            placeholder={gt("New office…")}
            onChange={(event) => setOffice(event.currentTarget.value)}
          />
          <Button type="submit" variant="outline" disabled={!isValidOfficeName(office)}>
            <T>Move</T>
          </Button>
        </form>
        {currentOffices.length > 0 ? (
          <Button variant="ghost-muted" size="compact" onClick={() => void leaveOffice()}>
            <T>Leave the office</T>
          </Button>
        ) : null}
      </div>
    </aside>
  );
}
