"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@opencoven/research-host/components/ui/button";
import { Popover } from "@opencoven/research-host/components/ui/popover";
import { Icon } from "@opencoven/research-host/lib/icon";
import type { RunChoice } from "../../lib/research-run-names.ts";

/** The run rows, in order, inside one open list. */
function runRows(list: HTMLElement | null): HTMLButtonElement[] {
  return list ? Array.from(list.querySelectorAll<HTMLButtonElement>("button.research-res-use-in__run")) : [];
}

/** After a frame, so the Popover has drawn (or removed) its body first. */
function afterPaint(run: () => void): () => void {
  if (typeof requestAnimationFrame !== "function") return () => {};
  const frame = requestAnimationFrame(run);
  return () => cancelAnimationFrame(frame);
}

/**
 * "Use in…" for one saved link (cave#7169). A labelled button opens the list
 * of runs, so the person names the run at the moment they use the link; a run
 * that already has it is checked and can't be chosen twice. Nothing here reads
 * the Desk's selected run. Same Popover pattern as Studio's blog directions.
 *
 * Keyboard: opening moves focus to the first run that can take the link;
 * arrows, Home and End move through the list; Escape closes it and returns
 * focus to the button. A run that already has the link stays focusable
 * (aria-disabled), so its "Already in this run" is heard, not skipped.
 */
export function ResearchUseInMenu({
  linkTitle,
  runs,
  usedIn,
  onUse,
  focusId,
  size = "xs",
  variant = "secondary",
}: {
  /** The link this button is for, so a list of them can be told apart by ear. */
  linkTitle: string;
  runs: readonly RunChoice[];
  /** Ids of the runs that already have this link as a source. */
  usedIn: ReadonlySet<string>;
  onUse: (runId: string) => Promise<unknown>;
  /** Marks the button so focus can find it again if its card moves. */
  focusId?: string;
  size?: "xs" | "sm";
  variant?: "secondary" | "primary";
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    return afterPaint(() => {
      const rows = runRows(listRef.current);
      (rows.find((row) => row.getAttribute("aria-disabled") !== "true") ?? rows[0])?.focus();
    });
  }, [open]);

  if (runs.length === 0) return null;

  // Back to the button, unless the person already moved focus somewhere else
  // (an outside click on another control keeps that control focused).
  const returnFocus = () => {
    afterPaint(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) anchorRef.current?.focus();
    });
  };

  const close = () => {
    setOpen(false);
    returnFocus();
  };

  const choose = async (runId: string) => {
    if (busy || usedIn.has(runId)) return;
    setBusy(true);
    try {
      await onUse(runId);
    } finally {
      setBusy(false);
      close();
    }
  };

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const rows = runRows(listRef.current);
    if (rows.length === 0) return;
    event.preventDefault();
    const current = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0
      : event.key === "End" ? rows.length - 1
      : event.key === "ArrowDown" ? (current + 1) % rows.length
      : current <= 0 ? rows.length - 1 : current - 1;
    rows[next]?.focus();
  };

  return (
    <>
      <Button
        ref={anchorRef}
        size={size}
        variant={variant}
        leadingIcon="ph:plus"
        // Starts with the visible words, so voice control still finds it.
        aria-label={`Use in… “${linkTitle}”`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-busy={busy || undefined}
        data-use-in-for={focusId}
        onClick={() => (open ? close() : setOpen(true))}
      >
        Use in…
      </Button>
      {/* Mounted only while open: a full desk has hundreds of cards (cave#7174). */}
      {open ? (
        <Popover
          open
          onOpenChange={(next) => (next ? setOpen(true) : close())}
          anchorRef={anchorRef}
          ariaLabel={`Use “${linkTitle}” in a run`}
          placement="bottom-end"
        >
          <div
            ref={listRef}
            id={listId}
            className="research-res-use-in"
            role="group"
            aria-label="Runs"
            aria-busy={busy || undefined}
            onKeyDown={moveFocus}
          >
            <p className="research-res-use-in__title" aria-hidden>Use in</p>
            {runs.map((run) => {
              const used = usedIn.has(run.id);
              return (
                <button
                  key={run.id}
                  type="button"
                  className="research-res-use-in__run focus-ring"
                  aria-disabled={used || busy || undefined}
                  onClick={() => choose(run.id)}
                >
                  <span className="research-res-use-in__name">{run.label}</span>
                  {used ? (
                    <span className="research-res-use-in__state">
                      <Icon name="ph:check" width={12} height={12} aria-hidden />
                      Already in this run
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </Popover>
      ) : null}
    </>
  );
}
