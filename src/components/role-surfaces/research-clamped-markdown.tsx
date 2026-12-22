"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { MarkdownBlock } from "@opencoven/research-host/components/message-bubble";

const LINES: Record<4 | 8, string> = { 4: "line-clamp-4", 8: "line-clamp-8" };

/**
 * Written passages people type or models return, such as a run's brief or an
 * iteration summary, shown as formatted text and collapsed behind "View more".
 * The host's ClampedText does the same for plain text.
 */
export function ClampedMarkdown({
  text,
  className = "",
  lines = 8,
}: {
  text: string;
  className?: string;
  lines?: 4 | 8;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  // Naming the open passage, not a flag, starts a new passage collapsed.
  const [openText, setOpenText] = useState<string | null>(null);
  const expanded = openText === text;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const measure = () => setOverflows(el.scrollHeight - el.clientHeight > 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // Formatting arrives after the first paint and changes the inner height.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div className="flex flex-col items-start gap-1.5">
      <div ref={ref} className={`${className} ${expanded ? "line-clamp-none" : LINES[lines]}`.trim()}>
        <div><MarkdownBlock text={text} /></div>
      </div>
      {overflows ? (
        <button
          type="button"
          onClick={() => setOpenText(expanded ? null : text)}
          aria-expanded={expanded}
          className="focus-ring text-[length:var(--text-2xs)] font-semibold text-[var(--accent-presence)] hover:underline"
        >
          {expanded ? "View less" : "View more"}
        </button>
      ) : null}
    </div>
  );
}
