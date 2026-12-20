"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@opencoven/research-host/components/ui/button";
import { Popover } from "@opencoven/research-host/components/ui/popover";
import { Icon } from "@opencoven/research-host/lib/icon";
import type { RunChoice } from "../../lib/research-run-names.ts";

/**
 * "Use in…" for one saved link (cave#7169). A labelled button opens the list
 * of runs, so the person names the run at the moment they use the link; a run
 * that already has it is checked and can't be chosen twice. Nothing here reads
 * the Desk's selected run. Same Popover pattern as Studio's blog directions.
 */
export function ResearchUseInMenu({
  runs,
  usedIn,
  onUse,
  size = "xs",
  variant = "secondary",
}: {
  runs: readonly RunChoice[];
  /** Ids of the runs that already have this link as a source. */
  usedIn: ReadonlySet<string>;
  onUse: (runId: string) => Promise<unknown>;
  size?: "xs" | "sm";
  variant?: "secondary" | "primary";
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  if (runs.length === 0) return null;

  const choose = async (runId: string) => {
    setBusy(true);
    try {
      await onUse(runId);
    } finally {
      setBusy(false);
      setOpen(false);
      anchorRef.current?.focus();
    }
  };

  return (
    <>
      <Button
        ref={anchorRef}
        size={size}
        variant={variant}
        leadingIcon="ph:plus"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        loading={busy}
        disabled={busy}
        onClick={() => setOpen(!open)}
      >
        Use in…
      </Button>
      <Popover open={open} onOpenChange={setOpen} anchorRef={anchorRef} ariaLabel="Use in a run" placement="bottom-end">
        <div id={listId} className="research-res-use-in" role="group" aria-label="Runs">
          <p className="research-res-use-in__title" aria-hidden>Use in</p>
          {runs.map((run) => {
            const used = usedIn.has(run.id);
            return (
              <button
                key={run.id}
                type="button"
                className="research-res-use-in__run focus-ring"
                disabled={used || busy}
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
    </>
  );
}
