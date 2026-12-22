"use client";

import "../../styles/globals/surface-research-resources.css";

/**
 * Resources tab — the saved-links browser (cave-dl74, Phase B5).
 *
 * Everything on screen is derived from real data: the `/api/research/links`
 * store (via useResearchLinks) and the missions' source ledgers. Saved-link
 * summaries carry url/title/category/addedAt/source and optional structured
 * paper or X Article metadata, never an Article body — so cards and the
 * detail overlay render real fields plus derived facts (domain, cited-by
 * runs). None of the design's invented popularity metrics are shown.
 *
 * "Use in" adds a link to a run the person names at that moment, from the Add
 * panel or a card's "Use in…" menu (cave#7169), as a candidate source through
 * the exact mechanism the evidence ledger uses (`attach-source` action) so
 * triage semantics stay identical. Nothing here reads the Desk's selection.
 */

import dynamic from "next/dynamic";
import "../../styles/research-paper-focus-reader.css";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { ResearchXArticleReader } from "../research-x-article-reader.tsx";
import { ResearchResourceBrowserModal } from "../research-resource-browser-modal.tsx";
import { AuthedImage } from "@opencoven/research-host/components/ui/authed-image";
import { Button } from "@opencoven/research-host/components/ui/button";
import { useAnnouncer } from "@opencoven/research-host/components/ui/live-region";
import { RelativeTime } from "@opencoven/research-host/components/ui/relative-time";
import { SearchInput } from "@opencoven/research-host/components/ui/search-input";
import { StandardSelect } from "@opencoven/research-host/components/ui/select";
import { copyText } from "@opencoven/research-host/lib/clipboard";
import { caveResearchRemoteContent } from "@opencoven/research-host/lib/feature-flags";
import { Icon } from "@opencoven/research-host/lib/icon";
import { paperArxivUrl, paperDownloadUrl } from "../../lib/research-paper-view.ts";
import { researchResourceSourceUrl } from "../../lib/research-resource-browser.ts";
import {
  groupSavedLinksByUsage,
  linkCategoryMeta,
  LINK_CATEGORY_ORDER,
  MAX_LINKS_PER_SAVE,
  savedLinkDedupeKey,
  summarizeLinkIntake,
  type LinkCategory,
  type SavedLinkSummary,
} from "@opencoven/research-host/lib/link-organizer";
import type { ResearchMission } from "@opencoven/research-host/lib/research-missions";
import type { ResourceManifestV1 } from "@opencoven/research-host/lib/research-resource-contracts";
import { resourceForQueryHit } from "../../lib/research-resource-client.ts";
import { cleanRunName, runChoices } from "../../lib/research-run-names.ts";
import {
  FocusTrapPortalLayersContext,
  PortalLayerDepthContext,
  PortalLayerRootContext,
  useFocusTrap,
  usePortalLayerRootId,
} from "@opencoven/research-host/lib/use-focus-trap";
import {
  MAX_X_ARTICLES_PER_INGEST,
  parseXArticleCandidateUrl,
  type XArticleIngestFailure,
} from "@opencoven/research-host/lib/x-articles";
import type { ResearchTabProps } from "./researcher-surface.tsx";
import { ResearchGithubRepoViewer } from "./research-github-repo-viewer.tsx";
import { ResearchUseInMenu } from "./research-use-in-menu.tsx";
import { ResearchXSources } from "./research-x-sources.tsx";
import { useResearchLinks } from "./use-research-links.ts";
import { useResearchResources } from "./use-research-resources.ts";

// pdf.js is browser-only (it dies on `DOMMatrix` under Node), so the paper
// viewer never renders on the server. The dynamic boundary also keeps the PDF
// machinery out of the bundle for anyone who never opens a paper.
const ResearchPaperViewer = dynamic(() => import("../research-paper-viewer.tsx"), {
  ssr: false,
});

const VIEW_STORAGE_KEY = "cave:research:res-view";

type ResourceView = "grid" | "rows";
type SaveFeedbackTone = "status" | "alert";

/** Stored layout preference; SSR-guarded so the module stays import-safe. */
function readStoredView(): ResourceView {
  if (typeof window === "undefined") return "grid";
  try {
    return window.localStorage.getItem(VIEW_STORAGE_KEY) === "rows" ? "rows" : "grid";
  } catch {
    return "grid";
  }
}

function linkDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return rawUrl;
  }
}

function linkSearchText(link: SavedLinkSummary): string {
  return [
    link.title,
    link.url,
    link.xArticle ? "X Article" : undefined,
    link.xArticle?.author.username,
    link.xArticle?.author.displayName,
    link.xArticle?.excerpt,
    link.xArticle?.publishedAt,
    link.githubRepo?.owner,
    link.githubRepo?.repo,
    link.githubRepo?.description,
    link.githubRepo?.primaryLanguage,
    link.githubRepo?.licenseSpdx,
    link.githubRepo?.commitSha,
  ].filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" ")
    .toLowerCase();
}

function ingestStateLabel(resource: ResourceManifestV1): string {
  return resource.ingest.state.replaceAll("_", " ");
}

function localResourceCount(count: number): string {
  return `${count} local ${count === 1 ? "resource" : "resources"}`;
}

/** What each usage group means, in the page's words (cave#7169). */
const USAGE_GROUP_COPY: Record<string, { label: string; description: string }> = {
  cited: { label: "Used in runs", description: "A source in at least one run" },
  uncited: { label: "Not used yet", description: "Saved, not a source in any run yet" },
};

function linkCount(count: number): string {
  return `${count} ${count === 1 ? "link" : "links"}`;
}

/** What a "Use in" step did, in one sentence (cave#7169). */
/** Why a run refused a link, in plain words. A running run is the usual
 *  reason, and the server says it in its own terms. */
function attachFailureReason(error: string | undefined, label: string): string {
  if (error && /active private session owner/i.test(error)) {
    return `“${label}” is still running. Try again when it finishes.`;
  }
  return error?.trim() || `Couldn’t add it to “${label}”.`;
}

function useInSummary(label: string, added: number, there: number, failedUrls: readonly string[], reason: string): string {
  const run = `“${label}”`;
  const sentences: string[] = [];
  if (added > 0) {
    sentences.push(there > 0
      ? `Added ${linkCount(added)} to ${run}; ${there} ${there === 1 ? "was" : "were"} already there.`
      : `Added ${linkCount(added)} to ${run}.`);
  } else if (there > 0) {
    sentences.push(`Already in ${run}.`);
  }
  // The links that didn't go in are named and stay in the box to try again.
  if (failedUrls.length === 1) sentences.push(`Couldn’t add ${failedUrls[0]}: ${reason}`);
  else if (failedUrls.length > 1) {
    sentences.push(`Couldn’t add ${failedUrls.length} links: ${reason} They’re still in the box.`);
  }
  return sentences.join(" ");
}

function saveFailureText(failure: XArticleIngestFailure): string {
  return `${failure.url}: ${failure.message}${failure.retryable ? " Try again." : ""}`;
}

type CardNote = { linkId: string; text: string; tone: "status" | "alert" };

type AttachableLink = Pick<SavedLinkSummary, "url" | "title"> & {
  id?: string;
  xArticle?: SavedLinkSummary["xArticle"];
};

// Distinct ids for sources attached in the same millisecond by one batch.
let attachSequence = 0;

export function ResearchTabResources({ research, context, onNavigate }: ResearchTabProps) {
  const { links, loading, error, load, save, loadDetail, remove } = useResearchLinks();
  const local = useResearchResources();
  const { announce } = useAnnouncer();

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LinkCategory | "all">("all");
  const [view, setView] = useState<ResourceView>(readStoredView);
  const [importOpen, setImportOpen] = useState(false);
  const importField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (importOpen) importField.current?.focus();
  }, [importOpen]);
  const [draft, setDraft] = useState("");
  // cave#7169: the run a batch is used in is chosen here, per save, and starts
  // unselected. It never reads or moves the Desk's selected run.
  const [useInId, setUseInId] = useState("");
  const [saving, setSaving] = useState(false);
  // Held from the first press until every link is in its run, so a second
  // press (or ⌘↵) can't start a second batch on the same draft.
  const savingRef = useRef(false);
  // A card's "Use in…" result, shown on that card wherever it lands, and the
  // card whose button should take focus back once the list re-renders.
  const [cardNote, setCardNote] = useState<CardNote | null>(null);
  const [focusLinkId, setFocusLinkId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [saveFailures, setSaveFailures] = useState<XArticleIngestFailure[]>([]);
  // A link that couldn't join its run is named only in the result line, so that
  // line has to be announced even when the list of failed saves is too.
  const [useInFailed, setUseInFailed] = useState(false);
  const [saveFeedbackTone, setSaveFeedbackTone] = useState<SaveFeedbackTone>("status");
  const [openId, setOpenId] = useState<string | null>(null);
  // The paper viewer is opt-in: mounting it pulls the pdfjs-dist chunk and
  // starts a multi-megabyte document fetch, and the overlay's cited-by content
  // sits below a 60vh PDF stage. Someone who opened the resource to read that
  // should not pay for the reader they never asked for.
  const [reading, setReading] = useState(false);
  const [readerExpanded, setReaderExpanded] = useState(false);
  const [articleDetail, setArticleDetail] = useState<Awaited<ReturnType<typeof loadDetail>>>(null);
  const [articleLoading, setArticleLoading] = useState(false);
  const [articleError, setArticleError] = useState<string | null>(null);
  const [githubDetail, setGithubDetail] = useState<Awaited<ReturnType<typeof loadDetail>>>(null);
  const [githubLoading, setGithubLoading] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [copied, setCopied] = useState(false);
  const [resourceMutationBusy, setResourceMutationBusy] = useState<string | null>(null);
  const [expandedResourceId, setExpandedResourceId] = useState<string | null>(null);
  const [confirmingResourceId, setConfirmingResourceId] = useState<string | null>(null);
  // Browser-capable preview: { title, url } of the resource whose source URL the
  // user chose to open in the modal. The modal itself enforces the
  // consent.allowRemoteContent gate before ever loading the URL.
  const [browserPreview, setBrowserPreview] = useState<{ title: string; url: string | null } | null>(null);
  const resourceSearchRef = useRef<HTMLInputElement | null>(null);
  const articleRequestRef = useRef(0);
  const githubRequestRef = useRef(0);
  const activeArticleIdRef = useRef<string | null>(null);
  const articleReaderRef = useRef<HTMLElement | null>(null);
  const pendingArticleFocusRef = useRef(false);
  const readerFocusControlRef = useRef<HTMLButtonElement>(null);
  const act = research.act;
  const intake = useMemo(() => summarizeLinkIntake(draft, links), [draft, links]);
  const runs = useMemo(() => runChoices(research.missions), [research.missions]);
  const useInRun = runs.find((run) => run.id === useInId) ?? null;

  const resourceByLegacyId = useMemo(() => new Map(
    local.resources.flatMap((resource) => resource.legacySavedLink
      ? [[resource.legacySavedLink.id, resource] as const]
      : []),
  ), [local.resources]);
  const xArticleCandidates = useMemo(() => {
    const candidates = new Map<string, string>();
    for (const item of [...intake.ready, ...intake.duplicates]) {
      const candidate = parseXArticleCandidateUrl(item.url);
      if (candidate) candidates.set(candidate.sourcePostId, item.url);
    }
    return [...candidates.values()];
  }, [intake.duplicates, intake.ready]);
  const xArticleOverLimit = xArticleCandidates.length > MAX_X_ARTICLES_PER_INGEST;
  // A batch of already-saved links has nothing new to save, but it can still
  // be used in a run, so naming a run makes it submittable (cave#7169).
  const canSave = !xArticleOverLimit && (
    intake.canSubmit
    || (useInRun !== null && intake.duplicates.length > 0 && !intake.overLimit)
  );

  const selectView = useCallback((next: ResourceView) => {
    setView(next);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Private mode / quota — the choice still holds for the session.
    }
  }, []);

  // ── Cited-by index: deduplicated link key → missions whose source ledger
  // holds that URL. savedLinkDedupeKey collapses X/twitter aliases so both
  // x.com and twitter.com links resolve to the same identity. This is the
  // honest cross-reference the design's "cited by runs" line is built from.
  const citedByIndex = useMemo(() => {
    const index = new Map<string, ResearchMission[]>();
    for (const mission of research.missions) {
      const urls = new Set<string>();
      for (const source of mission.sources) {
        if (source.url) urls.add(savedLinkDedupeKey(source.url));
      }
      for (const url of urls) {
        const bucket = index.get(url) ?? [];
        bucket.push(mission);
        index.set(url, bucket);
      }
    }
    return index;
  }, [research.missions]);

  const citingMissions = useCallback(
    (link: Pick<SavedLinkSummary, "url">) => citedByIndex.get(savedLinkDedupeKey(link.url)) ?? [],
    [citedByIndex],
  );

  const uncitedCount = useMemo(
    () => links.filter((link) => citingMissions(link).length === 0).length,
    [links, citingMissions],
  );

  // Filter chips carry real per-category counts (query-independent).
  const categoryCounts = useMemo(() => {
    const counts = new Map<LinkCategory, number>();
    for (const link of links) counts.set(link.category, (counts.get(link.category) ?? 0) + 1);
    return counts;
  }, [links]);

  // A filter whose category emptied out (last save removed) falls back to All.
  const activeFilter: LinkCategory | "all" =
    filter !== "all" && !categoryCounts.has(filter) ? "all" : filter;

  const trimmedQuery = query.trim();
  const updateResourceQuery = useCallback((next: string) => {
    // Query text and evidence authority change as one UI transaction. Invalidate
    // the previous generation before React renders the new text; the debounce
    // must never leave evidence from query A labelled as query B.
    local.clearSearch();
    setQuery(next);
  }, [local.clearSearch]);
  const clearResourceQuery = useCallback(() => {
    updateResourceQuery("");
    announce("Cleared local evidence search.", "polite");
    queueMicrotask(() => resourceSearchRef.current?.focus());
  }, [announce, updateResourceQuery]);
  const retryResourceSearch = useCallback(async () => {
    resourceSearchRef.current?.focus();
    announce("Retrying local evidence search.", "polite");
    const ok = await local.search(trimmedQuery);
    announce(
      ok ? "Local evidence search refreshed." : "Local evidence search is still unavailable.",
      ok ? "polite" : "assertive",
    );
  }, [announce, local.search, trimmedQuery]);
  useEffect(() => {
    const timer = setTimeout(() => { void local.search(trimmedQuery); }, 250);
    return () => clearTimeout(timer);
  }, [local.search, trimmedQuery]);
  const visibleLinks = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    return links.filter((link) =>
      (activeFilter === "all" || link.category === activeFilter) &&
      (!q || linkSearchText(link).includes(q)));
  }, [links, trimmedQuery, activeFilter]);

  const groups = useMemo(
    () => groupSavedLinksByUsage(visibleLinks, citedByIndex),
    [visibleLinks, citedByIndex],
  );
  const batchRows = useMemo(() => {
    const seen = new Set<string>();
    const saved = new Set(links.map((link) => savedLinkDedupeKey(link.url)));
    return draft.split(/\n+|,\s*(?=https?:\/\/|\n|$)/i).map((part) => part.trim()).filter(Boolean).flatMap((part) => {
      const entry = summarizeLinkIntake(part, []);
      if (!entry.ready.length) return [{ url: part, state: "Invalid" }];
      return entry.ready.map(({ url }) => {
        const key = savedLinkDedupeKey(url);
        const state = saved.has(key) ? "Already saved" : seen.has(key) ? "Duplicate" : "Ready";
        seen.add(key);
        return { url, state };
      });
    });
  }, [draft, links]);
  const intakeMessage = !draft.trim()
    ? "Paste links to preview the batch."
    : intake.detectedCount === 0
      ? "No links found. Paste full http:// or https:// URLs."
      : intake.overLimit
        ? `${intake.detectedCount} links detected · maximum ${MAX_LINKS_PER_SAVE}.`
          : xArticleOverLimit
            ? `X Articles ${xArticleCandidates.length} of ${MAX_X_ARTICLES_PER_INGEST} · maximum reached.`
          : intake.ready.length === 0
          ? intake.duplicates.length === 1
            ? "That link is already saved."
            : `All ${intake.duplicates.length} links are already saved.`
          : `${linkCount(intake.ready.length)} ready${
              intake.duplicates.length > 0
                ? ` · ${intake.duplicates.length} already saved`
                : ""
            }.`;

  // One attach path for every "Use in" (cave#7169): an X Article attaches by
  // its saved id so the run reads the ingested article; anything else lands
  // as a candidate source, exactly as the evidence ledger's manual attach.
  const attachLink = useCallback((run: ResearchMission, link: AttachableLink) => {
    attachSequence += 1;
    return link.xArticle && link.id
      ? act(run.id, {
          action: "attach-saved-link",
          savedLinkId: link.id,
          familiarId: run.familiarId,
        }, { select: false })
      : act(run.id, {
          action: "attach-source",
          source: {
            id: `save-${Date.now().toString(36)}-${attachSequence.toString(36)}`,
            title: link.title,
            url: link.url,
            sourceType: "web",
            status: "candidate",
          },
        }, { select: false });
  }, [act]);

  // A card's "Use in…": add this link to the run the person just named. The
  // result shows on the card itself; a used link moves to "Used in runs", so
  // focus follows it there (a card, not the open-link view, asks for that).
  const useLinkIn = useCallback(async (link: SavedLinkSummary, runId: string, fromCard = false) => {
    const run = research.missions.find((mission) => mission.id === runId);
    const note = (text: string, tone: CardNote["tone"]) => {
      setCardNote({ linkId: link.id, text, tone });
      announce(text, tone === "alert" ? "assertive" : "polite");
      if (fromCard) setFocusLinkId(link.id);
    };
    if (!run) {
      note("That run is no longer here. Choose another.", "alert");
      return;
    }
    const label = runs.find((choice) => choice.id === runId)?.label ?? cleanRunName(run.title);
    const result = await attachLink(run, link);
    if (result.ok) note(`Added to “${label}”.`, "status");
    else note(attachFailureReason(result.error, label), "alert");
  }, [research.missions, runs, attachLink, announce]);

  useEffect(() => {
    if (!focusLinkId || typeof document === "undefined" || typeof requestAnimationFrame !== "function") return;
    const frame = requestAnimationFrame(() => {
      const trigger = Array.from(document.querySelectorAll<HTMLElement>("[data-use-in-for]"))
        .find((element) => element.dataset.useInFor === focusLinkId);
      trigger?.focus();
      setFocusLinkId(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusLinkId, research.missions]);

  const usedInFor = (link: Pick<SavedLinkSummary, "url">): ReadonlySet<string> =>
    new Set(citingMissions(link).map((mission) => mission.id));

  // ── Batch intake: the client preview is advisory; this result line reports
  // exactly what the authoritative server accepted or skipped.
  const onSave = async (event: FormEvent) => {
    event.preventDefault();
    if (savingRef.current || saving || !canSave) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await saveBatch();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const saveBatch = async () => {
    const submittedDraft = draft;
    const submittedActualXArticleIds = new Set(
      intake.ready.flatMap((url) => {
        const candidate = parseXArticleCandidateUrl(url.url);
        return candidate ? [candidate.sourcePostId] : [];
      }),
    );
    setSaveFailures([]);
    setSaveFeedbackTone("status");
    const result = await save(submittedDraft);
    setSaveFailures(result.failed);
    const failedArticleIds = new Set(
      result.failed.flatMap((failure) => {
        const candidate = parseXArticleCandidateUrl(failure.url);
        return candidate ? [candidate.sourcePostId] : [];
      }),
    );
    const totalSaveFailure = !result.ok || (
      result.added === 0
      && submittedActualXArticleIds.size > 0
      && [...submittedActualXArticleIds].every((sourcePostId) => failedArticleIds.has(sourcePostId))
    );

    let message: string;
    if (!result.ok) {
      message = result.error ?? "Couldn’t save resources.";
    } else if (result.added === 0 && result.failed.length > 0) {
      message = `Couldn’t save ${result.failed.length} ${
        result.failed.length === 1 ? "X Article" : "X Articles"
      }.`;
    } else if (result.added === 0 && result.duplicates > 0) {
      message = result.duplicates === 1
        ? "That link was already saved."
        : `All ${result.duplicates} links were already saved.`;
    } else if (result.added === 0) {
      message = "No links found. Paste full http:// or https:// URLs.";
    } else {
      message = `Saved ${linkCount(result.added)}${
        result.duplicates > 0 ? ` · ${result.duplicates} already saved` : ""
      }${result.failed.length > 0
        ? ` · ${result.failed.length} ${
          result.failed.length === 1 ? "X Article couldn’t" : "X Articles couldn’t"
        } be saved`
        : ""
      }.`;
    }

    // cave#7169: with a run named in "Use in", every link this batch saved or
    // found already saved is added to that run, one at a time, skipping any
    // the run already has. The Desk's selected run is never consulted.
    let usedAny = false;
    let useInNote = "";
    const failedUrls: string[] = [];
    const run = useInRun
      ? research.missions.find((mission) => mission.id === useInRun.id) ?? null
      : null;
    if (result.ok && run && useInRun) {
      // The list as it stands after this save, so a link saved before the
      // page finished loading still goes in under its saved title.
      const saved = new Map([...links, ...result.savedLinks].map((link) => [savedLinkDedupeKey(link.url), link] as const));
      const targets = new Map<string, AttachableLink>();
      for (const link of result.addedLinks) targets.set(savedLinkDedupeKey(link.url), link);
      for (const url of result.duplicateUrls) {
        const key = savedLinkDedupeKey(url);
        if (!targets.has(key)) targets.set(key, saved.get(key) ?? { url, title: url });
      }
      const inRun = new Set(run.sources.flatMap((source) => source.url ? [savedLinkDedupeKey(source.url)] : []));
      const toAdd = [...targets.keys()].filter((key) => !inRun.has(key)).length;
      if (toAdd > 0) setSaveStatus(`Adding ${linkCount(toAdd)} to “${useInRun.label}”…`);
      let added = 0;
      let there = 0;
      let reason = "";
      for (const [key, link] of targets) {
        if (inRun.has(key)) {
          there += 1;
          continue;
        }
        const outcome = await attachLink(run, link);
        if (outcome.ok) added += 1;
        else {
          failedUrls.push(link.url);
          reason ||= attachFailureReason(outcome.error, useInRun.label);
        }
      }
      usedAny = added > 0 || there > 0;
      useInNote = useInSummary(useInRun.label, added, there, failedUrls, reason);
      if (useInNote) message = `${message} ${useInNote}`;
    }
    // An already-saved link that is now in the run is a result, so a failed
    // X Article beside it makes the batch partial, not a failure (cave#7174).
    const partial = result.ok && result.added === 0 && result.failed.length > 0 && usedAny;
    if (partial) {
      message = [
        result.duplicates > 0
          ? `${linkCount(result.duplicates)} ${result.duplicates === 1 ? "was" : "were"} already saved`
          : null,
        `${result.failed.length} ${result.failed.length === 1 ? "X Article" : "X Articles"} couldn’t be saved`,
      ].filter(Boolean).join(" · ") + `. ${useInNote}`;
    }
    const alert = (totalSaveFailure && !partial) || failedUrls.length > 0;
    setSaveFeedbackTone(alert ? "alert" : "status");
    setUseInFailed(failedUrls.length > 0);

    if (result.ok && (result.added > 0 || usedAny)) {
      const remaining = [...new Set([
        ...result.failed.map((failure) => failure.url),
        ...failedUrls,
        ...(result.invalid ?? []),
        ...batchRows.filter((row) => row.state === "Invalid").map((row) => row.url),
      ])];
      setDraft((current) => current === submittedDraft ? remaining.join("\n") : current);
    }
    // The list of failures isn't a live region when the batch is otherwise
    // fine, so what failed is said along with what worked.
    if (!alert) announce([message, ...result.failed.map(saveFailureText)].join(" "), "polite");
    setSaveStatus(message);
  };

  const onIntakeKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const submitsBatch = event.key === "Enter" && (event.metaKey || event.ctrlKey);
    if (!submitsBatch) return;
    event.preventDefault();
    if (canSave && !saving) event.currentTarget.form?.requestSubmit();
  };

  // ── Detail overlay: focus-trapped dialog over the open link.
  const openLink = openId ? links.find((link) => link.id === openId) ?? null : null;
  const openDurableResource = openLink ? resourceByLegacyId.get(openLink.id) : undefined;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeOverlay = useCallback(() => {
    articleRequestRef.current += 1;
    githubRequestRef.current += 1;
    setOpenId(null);
  }, []);
  const handleOverlayEscape = useCallback(() => {
    if (readerExpanded) {
      setReaderExpanded(false);
      return;
    }
    closeOverlay();
  }, [closeOverlay, readerExpanded]);
  // The open link's "Use in…" list portals to <body>; count it inside this
  // dialog's focus boundary and Escape order, as Studio's modals do.
  const overlayPortals = useRef(new Map<HTMLElement, number>());
  const overlayLayerDepth = useContext(PortalLayerDepthContext);
  const overlayPortalRootId = usePortalLayerRootId();
  const overlayPortalLayers = useMemo(() => ({
    register: (element: HTMLElement) => {
      overlayPortals.current.set(element, (overlayPortals.current.get(element) ?? 0) + 1);
      return () => {
        const count = (overlayPortals.current.get(element) ?? 1) - 1;
        if (count === 0) overlayPortals.current.delete(element);
        else overlayPortals.current.set(element, count);
      };
    },
    contains: (node: Node | null) => {
      if (!node) return false;
      for (const element of overlayPortals.current.keys()) if (element.contains(node)) return true;
      return false;
    },
    elements: () => Array.from(overlayPortals.current.keys()),
  }), []);
  useFocusTrap(Boolean(openLink), dialogRef, {
    onEscape: handleOverlayEscape,
    containTabFocus: true,
    portalLayers: overlayPortalLayers,
    portalRootId: overlayPortalRootId,
  });

  useEffect(() => {
    if (reading && readerExpanded) readerFocusControlRef.current?.focus();
  }, [reading, readerExpanded]);

  // A fresh overlay never inherits the previous one's confirm/copied/reading
  // state — closing the overlay or opening a different resource both land
  // here, so paper B never opens with paper A's viewer already expanded.
  useEffect(() => {
    articleRequestRef.current += 1;
    activeArticleIdRef.current = openId;
    pendingArticleFocusRef.current = false;
    setConfirmingRemove(false);
    setCopied(false);
    setReading(false);
    setReaderExpanded(false);
    setArticleDetail(null);
    setArticleLoading(false);
    setArticleError(null);
    setGithubDetail(null);
    setGithubLoading(false);
    setGithubError(null);
  }, [openId]);

  useEffect(() => {
    const requestedId = openLink?.githubRepo ? openLink.id : null;
    const request = ++githubRequestRef.current;
    if (!requestedId) return;
    setGithubLoading(true);
    setGithubError(null);
    void loadDetail(requestedId).then((detail) => {
      if (githubRequestRef.current !== request) return;
      setGithubLoading(false);
      if (!detail || detail.id !== requestedId || !detail.githubRepo) {
        setGithubError("Couldn’t load the saved repository snapshot. Try again.");
        return;
      }
      setGithubDetail(detail);
    });
  }, [loadDetail, openLink]);

  const retryGithubLoad = useCallback(() => {
    const requestedId = openLink?.githubRepo ? openLink.id : null;
    if (!requestedId) return;
    const request = ++githubRequestRef.current;
    setGithubLoading(true);
    setGithubError(null);
    void loadDetail(requestedId).then((detail) => {
      if (githubRequestRef.current !== request) return;
      setGithubLoading(false);
      if (!detail || detail.id !== requestedId || !detail.githubRepo) {
        setGithubError("Couldn’t load the saved repository snapshot. Try again.");
        return;
      }
      setGithubDetail(detail);
    });
  }, [loadDetail, openLink]);

  useLayoutEffect(() => {
    if (!articleDetail?.xArticle || !pendingArticleFocusRef.current) return;
    const reader = articleReaderRef.current;
    if (!reader) return;
    pendingArticleFocusRef.current = false;
    reader.focus();
  }, [articleDetail]);

  const readArticle = useCallback(async () => {
    if (!openLink?.xArticle) return;
    const requestedId = openLink.id;
    const request = ++articleRequestRef.current;
    pendingArticleFocusRef.current = false;
    setArticleDetail(null);
    setArticleError(null);
    setArticleLoading(true);
    const detail = await loadDetail(requestedId);
    if (articleRequestRef.current !== request || activeArticleIdRef.current !== requestedId) return;
    setArticleLoading(false);
    if (!detail || detail.id !== requestedId || !detail.xArticle) {
      pendingArticleFocusRef.current = false;
      setArticleError("Couldn’t load the full article. Try again.");
      return;
    }
    pendingArticleFocusRef.current = true;
    setArticleDetail(detail);
  }, [loadDetail, openLink]);

  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  const copyUrl = async (url: string) => {
    // copyText (lib/clipboard) falls back to execCommand where
    // navigator.clipboard doesn't exist — the packaged Tauri webview and
    // other non-secure contexts — and reports whether the copy landed, so
    // the ✓ feedback only shows on real success.
    const ok = await copyText(url);
    if (!ok) {
      announce("Couldn’t copy the link.", "assertive");
      return;
    }
    setCopied(true);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 1200);
    announce("Link copied.");
  };

  const removeOpenLink = async () => {
    if (!openLink) return;
    const resource = openDurableResource;
    setResourceMutationBusy(resource?.id ?? openLink.id);
    let ok = false;
    try {
      ok = resource ? await local.remove(resource.id) : await remove(openLink.id);
      if (ok && resource) await load();
    } finally {
      setResourceMutationBusy(null);
    }
    setConfirmingRemove(false);
    if (ok) {
      announce(resource
        ? `Deleted “${resource.title}” and its durable local evidence.`
        : "Removed from saves.");
      setOpenId(null);
    } else {
      announce("Couldn’t remove the save — try again.", "assertive");
    }
  };

  const retryResource = async (resource: ResourceManifestV1) => {
    setResourceMutationBusy(resource.id);
    let ok = false;
    try {
      ok = await local.retry(resource.id);
    } finally {
      setResourceMutationBusy(null);
    }
    announce(ok ? `Retry queued for “${resource.title}”.` : "Couldn’t retry ingestion.", ok ? "polite" : "assertive");
  };

  const deleteResource = async (resource: ResourceManifestV1) => {
    setResourceMutationBusy(resource.id);
    let ok = false;
    try {
      ok = await local.remove(resource.id);
      if (ok && resource.legacySavedLink) await load();
    } finally {
      setResourceMutationBusy(null);
    }
    if (ok) {
      setExpandedResourceId((current) => current === resource.id ? null : current);
      setConfirmingResourceId(null);
      announce(`Deleted “${resource.title}” and its durable local snapshots and evidence.`);
    } else {
      announce("Couldn’t delete the local resource — try again.", "assertive");
    }
  };

  const openCited = openLink ? citingMissions(openLink) : [];
  const openPaperId = openLink?.paper?.arxivId ?? null;

  // Two controls the detail overlay owns rather than any one resource type:
  // the destructive management action and the run attachment. The redesigned
  // GitHub modal renders its own action bar, so both are hoisted here and
  // handed to whichever footer is on screen.
  const removeControl = openLink ? (
    confirmingRemove ? (
      <>
        <span className="research-res-overlay__remove-warn">
          {openDurableResource
            ? "Delete this resource? This permanently deletes its durable local snapshots and evidence, and removes it from Resources and quick saves. This can’t be undone."
            : "Remove this save from Resources and quick saves?"}
        </span>
        <Button
          size="xs"
          variant="danger-ghost"
          loading={resourceMutationBusy !== null}
          onClick={() => void removeOpenLink()}
        >
          {openDurableResource ? "Delete resource" : "Remove save"}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => setConfirmingRemove(false)}>
          Keep
        </Button>
      </>
    ) : (
      <Button size="xs" variant="ghost" onClick={() => setConfirmingRemove(true)}>
        {openDurableResource ? "Delete resource" : "Remove from saves"}
      </Button>
    )
  ) : null;
  const useInControl = openLink ? (
    <ResearchUseInMenu
      runs={runs}
      usedIn={usedInFor(openLink)}
      linkTitle={openLink.title}
      onUse={(runId) => useLinkIn(openLink, runId)}
      size="sm"
      variant="primary"
    />
  ) : null;

  return (
    <section className="research-res" aria-label="Research resources">
      <header className="research-res__head">
        <h2>Resources</h2>
        <span className="research-res__count">
          {loading ? "Loading…" : `${links.length} saved`}
        </span>
        <Button size="sm" variant={links.length ? "secondary" : "primary"} aria-controls="research-resource-import"
          aria-expanded={importOpen} onClick={() => setImportOpen(!importOpen)}>
          {importOpen ? "Close" : "Add links"}
        </Button>
      </header>
      <p className="research-res__lede">
        Links you’ve saved. Use any of them as a source in a research run.
      </p>

      {/* cave-lsj8u: src/app/api/x/ never landed, so this section's every
          fetch (/api/x/sources, /posts/search, /posts/lookup) 404s and it
          renders a permanent ErrorState. Gate it on the capability flag the
          familiars API already returns — off by default, so the surface stays
          hidden until the routes exist. Delete this condition when they land;
          the component itself needs no change. */}
      {context.activeFamiliar?.xResearchEnabled ? (
        <ResearchXSources
          familiar={context.activeFamiliar}
          selectedMissionId={research.selected?.id ?? null}
          onMissionAttached={research.applyMission}
        />
      ) : null}

      {importOpen && <form id="research-resource-import" className="research-res__intake" onSubmit={onSave}>
        <div className="research-res__intake-head">
          <div>
            <label htmlFor="research-resource-intake">Add links</label>
            <p id="research-resource-intake-help">
              Paste up to {MAX_LINKS_PER_SAVE} links, separated by commas or line breaks.
            </p>
          </div>
          <kbd>⌘/Ctrl + Enter</kbd>
        </div>
        <textarea
          id="research-resource-intake"
          ref={importField}
          className="research-res__paste focus-ring"
          rows={3}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setSaveStatus(null);
            setSaveFailures([]);
            setSaveFeedbackTone("status");
          }}
          onKeyDown={onIntakeKeyDown}
          placeholder="e.g., https://docs.example.com, https://arxiv.org/…"
          aria-describedby="research-resource-intake-help research-resource-intake-preview"
          aria-keyshortcuts="Meta+Enter Control+Enter"
        />
        {batchRows.length > 0 && <ul className="research-import-preview" aria-label="Import preview">
          {batchRows.map((row, index) => <li key={index}><span>{row.url}</span><strong>{row.state}</strong></li>)}
        </ul>}
        <div className="research-res__intake-footer">
          <div
            id="research-resource-intake-preview"
            className="research-res__intake-preview"
            role="status"
          >
            <span>{intakeMessage}</span>
            {intake.detectedCount > 0 ? (
              <span className="research-res__intake-types">
                {LINK_CATEGORY_ORDER.filter((category) => intake.categoryCounts[category]).map(
                  (category) => (
                    <span key={category}>
                      {linkCategoryMeta(category).label} {intake.categoryCounts[category]}
                    </span>
                  ),
                )}
                {xArticleCandidates.length > 0 ? (
                  <span>
                    X Articles {xArticleCandidates.length} of {MAX_X_ARTICLES_PER_INGEST}
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
          <div className="research-res__intake-actions">
            {runs.length > 0 ? (
              <div className="research-res__use-in">
                <label className="research-res__use-in-label" htmlFor="research-resource-use-in">
                  Use in
                </label>
                <StandardSelect<string>
                  id="research-resource-use-in"
                  label="Use in"
                  aria-describedby="research-resource-use-in-choice"
                  className="research-res__use-in-select focus-ring"
                  value={useInId}
                  onChange={setUseInId}
                  options={[
                    { value: "", label: "Just save for now" },
                    ...runs.map((run) => ({ value: run.id, label: run.label })),
                  ]}
                />
                {/* The picker's name is "Use in"; this lets a screen reader say
                    the choice too. */}
                <span id="research-resource-use-in-choice" hidden>
                  {useInRun?.label ?? "Just save for now"}
                </span>
              </div>
            ) : null}
            <Button
              type="submit"
              variant="primary"
              className="research-res__save"
              loading={saving}
              disabled={saving || !canSave}
            >
              {useInRun
                ? (
                  <span className="research-res__save-text">
                    Save and use in “<span className="research-res__save-run">{useInRun.label}</span>”
                  </span>
                )
                : intake.ready.length > 0
                  ? `Save ${linkCount(intake.ready.length)}`
                  : "Save links"}
            </Button>
          </div>
        </div>
      </form>}
      {saveStatus ? (
        <p
          className="research-res__save-status"
          role={saveFeedbackTone === "status" ? "status" : saveFailures.length === 0 || useInFailed ? "alert" : undefined}
        >
          {saveStatus}
        </p>
      ) : null}
      {saveFailures.length > 0 ? (
        <ul className="research-res__save-failures" role={saveFeedbackTone === "alert" ? "alert" : undefined}>
          {saveFailures.map((failure) => (
            <li key={`${failure.url}-${failure.code}`}>
              {saveFailureText(failure)}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="research-res__toolbar">
        <SearchInput
          ref={resourceSearchRef}
          value={query}
          onValueChange={updateResourceQuery}
          onClear={clearResourceQuery}
          placeholder="Search resources…"
          aria-label="Search resources"
          containerClassName="research-res__search"
        />
        <div className="research-res__chips" role="group" aria-label="Filter resources by category">
          <button
            type="button"
            className="research-res__chip"
            aria-pressed={activeFilter === "all"}
            onClick={() => setFilter("all")}
          >
            All <span>{links.length}</span>
          </button>
          {LINK_CATEGORY_ORDER.filter((category) => categoryCounts.has(category)).map((category) => (
            <button
              key={category}
              type="button"
              className="research-res__chip"
              aria-pressed={activeFilter === category}
              onClick={() => setFilter(category)}
            >
              {linkCategoryMeta(category).label} <span>{categoryCounts.get(category)}</span>
            </button>
          ))}
        </div>
        <div className="research-res__seg" role="group" aria-label="Resource layout">
          <button type="button" aria-pressed={view === "grid"} onClick={() => selectView("grid")}>
            <Icon name="ph:squares-four" width={12} height={12} aria-hidden />
            Grid
          </button>
          <button type="button" aria-pressed={view === "rows"} onClick={() => selectView("rows")}>
            <Icon name="ph:rows" width={12} height={12} aria-hidden />
            Rows
          </button>
        </div>
      </div>

      {local.available && trimmedQuery.length >= 2 ? (
        <section className="research-res__evidence" aria-label="Local evidence results" aria-busy={local.searching}>
          <header className="research-res__evidence-head">
            <div>
              <h3>Local evidence</h3>
              <p>Exact and full-text matches from verified local snapshots.</p>
            </div>
            <span>{local.searching
              ? "Searching…"
              : `${local.result?.hits.length ?? 0} ${(local.result?.hits.length ?? 0) === 1 ? "match" : "matches"}`}</span>
          </header>
          {local.searchError ? (
            <div className="research-res__evidence-error" role="alert">
              <span>{local.searchError}</span>
              <div>
                <Button size="xs" variant="ghost" onClick={() => void retryResourceSearch()}>
                  Retry search
                </Button>
                <Button size="xs" variant="ghost" onClick={clearResourceQuery}>
                  Clear search
                </Button>
              </div>
            </div>
          ) : !local.searching && local.result?.hits.length === 0 ? (
            <p className="research-res__evidence-state">No ingested passages match this search.</p>
          ) : (
            <div className="research-res__evidence-list">
              {local.result?.hits.map((hit) => {
                const resource = resourceForQueryHit(local.resources, hit);
                const legacyId = resource?.legacySavedLink?.id;
                return (
                  <article className="research-res-evidence" key={`${hit.resourceId}:${hit.snapshotId}`}>
                    <div className="research-res-evidence__identity">
                      <strong>{resource?.title ?? "Local resource"}</strong>
                      <span>{resource
                        ? `${resource.kind.replaceAll("-", " ")} · revision ${hit.resourceRevision}`
                        : `revision ${hit.resourceRevision} · catalog metadata changed`}</span>
                    </div>
                    <p>{hit.excerpt}</p>
                    <footer>
                      <span>
                        {hit.retrieval.exact ? "Exact" : null}
                        {hit.retrieval.exact && hit.retrieval.lexical.matched ? " + " : null}
                        {hit.retrieval.lexical.matched ? "Full text" : null}
                        {hit.retrieval.semantic.state === "unavailable" ? " · Semantic unavailable" : null}
                      </span>
                      {legacyId ? (
                        <Button size="xs" variant="ghost" onClick={() => setOpenId(legacyId)}>
                          View resource
                        </Button>
                      ) : resource?.sourceUri ? (
                        <Button size="xs" variant="ghost" onClick={() => context.openUrl(resource.sourceUri!)}>
                          Open source
                        </Button>
                      ) : null}
                    </footer>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {local.error ? (
        <div className="research-res__catalog-error" role="alert">
          <span>{local.error}</span>
          <Button size="xs" variant="ghost" onClick={() => void local.load()}>Retry</Button>
        </div>
      ) : null}

      {local.available ? (
        <section className="research-res__catalog" aria-labelledby="research-local-catalog-title">
          <header className="research-res__catalog-head">
            <div>
              <h3 id="research-local-catalog-title">Local catalog</h3>
              <p>Ingest status and controls for every durable local resource.</p>
            </div>
            <span>{local.loading ? "Refreshing…" : localResourceCount(local.resources.length)}</span>
          </header>
          {local.resources.length === 0 ? (
            <p className="research-res__catalog-empty">No local resources yet.</p>
          ) : (
            <div className="research-res__catalog-list">
              {local.resources.map((resource, index) => {
                const detailId = `research-local-resource-${index}`;
                const expanded = expandedResourceId === resource.id;
                const confirmingDelete = confirmingResourceId === resource.id;
                const retryable = resource.ingest.state === "failed" && resource.ingest.retryable !== false;
                const previewUrl = researchResourceSourceUrl(resource);
                return (
                  <article className="research-res-catalog-row" key={`${resource.id}:${resource.revision}`}>
                    <div className="research-res-catalog-row__summary">
                      <div className="research-res-catalog-row__identity">
                        <strong>{resource.title}</strong>
                        <span>{resource.kind.replaceAll("-", " ")} · revision {resource.revision}</span>
                      </div>
                      <span className="research-res-catalog-row__state" data-state={resource.ingest.state}>
                        {ingestStateLabel(resource)}
                      </span>
                      <div className="research-res-catalog-row__actions">
                        <Button
                          size="xs"
                          variant="ghost"
                          aria-expanded={expanded}
                          aria-controls={detailId}
                          onClick={() => setExpandedResourceId(expanded ? null : resource.id)}
                        >
                          {expanded ? "Hide details" : "Details"}
                        </Button>
                        {retryable ? (
                          <Button
                            size="xs"
                            variant="ghost"
                            loading={resourceMutationBusy === resource.id}
                            onClick={() => void retryResource(resource)}
                          >
                            Retry
                          </Button>
                        ) : null}
                        <Button
                          size="xs"
                          variant="danger-ghost"
                          disabled={resourceMutationBusy === resource.id}
                          onClick={() => setConfirmingResourceId(resource.id)}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                    {expanded ? (
                      <div id={detailId} className="research-res-catalog-row__details">
                        <dl>
                          <div><dt>Source type</dt><dd>{resource.sourceType}</dd></div>
                          <div><dt>Sensitivity</dt><dd>{resource.sensitivity}</dd></div>
                          <div><dt>Ingest</dt><dd>{ingestStateLabel(resource)}</dd></div>
                          {resource.ingest.lastFailureCode ? (
                            <div><dt>Failure code</dt><dd>{resource.ingest.lastFailureCode}</dd></div>
                          ) : null}
                        </dl>
                        {previewUrl || resource.sourceUri ? (
                          <div className="flex items-center gap-2">
                            {previewUrl ? (
                              <Button
                                size="xs"
                                variant="ghost"
                                leadingIcon="ph:globe"
                                onClick={() => setBrowserPreview({ title: resource.title, url: previewUrl })}
                              >
                                Preview in browser
                              </Button>
                            ) : null}
                            {resource.sourceUri ? (
                              <Button
                                size="xs"
                                variant="ghost"
                                trailingIcon="ph:arrow-square-out"
                                onClick={() => context.openUrl(resource.sourceUri!)}
                              >
                                Open source
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {confirmingDelete ? (
                      <div className="research-res-catalog-row__confirm" role="alert">
                        <span>
                          Delete this resource? This permanently deletes its durable local snapshots and
                          evidence. This can’t be undone.
                        </span>
                        <Button
                          size="xs"
                          variant="danger-ghost"
                          loading={resourceMutationBusy === resource.id}
                          onClick={() => void deleteResource(resource)}
                        >
                          Delete resource
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => setConfirmingResourceId(null)}>
                          Keep resource
                        </Button>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {loading ? (
        <p className="research-res__empty">Loading saved links…</p>
      ) : error ? (
        <p className="research-res__error" role="alert">
          {error}{" "}
          <Button size="xs" variant="ghost" onClick={() => void load()}>Retry</Button>
        </p>
      ) : links.length === 0 ? (
        <p className="research-res__empty">
          Nothing saved yet. Choose Add links, or type /save and a link in chat.
        </p>
      ) : groups.length === 0 && (local.result?.hits.length ?? 0) > 0 ? null : groups.length === 0 ? (
        <div className="research-res__empty research-res__empty--filtered">
          <span>Nothing matches “{trimmedQuery}” — try a different term or clear the filter.</span>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              updateResourceQuery("");
              setFilter("all");
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : (
        groups.map((group) => (
          <section
            key={group.id}
            className="research-res__group"
            aria-label={`${USAGE_GROUP_COPY[group.id]?.label ?? group.label} resources`}
          >
            <header className="research-res__group-head">
              <i className="research-res__group-mark" data-group={group.id} aria-hidden />
              <h3>{USAGE_GROUP_COPY[group.id]?.label ?? group.label}</h3>
              <span className="research-res__group-count">{group.links.length}</span>
              <span className="research-res__group-desc">
                {USAGE_GROUP_COPY[group.id]?.description ?? group.description}
              </span>
            </header>
            <div className="research-res__items" data-view={view}>
              {group.links.map((link) => {
                const cited = citingMissions(link);
                const article = link.xArticle;
                const resource = resourceByLegacyId.get(link.id);
                return (
                  <article
                    key={link.id}
                    className="research-res-card"
                    data-view={view}
                    data-category={link.category}
                  >
                    <div className="research-res-card__head">
                      <span className={
                        "research-res-card__chip" +
                        (article ? " research-res-card__chip--x-article" : "")
                      }>
                        <Icon
                          name={article ? "ph:newspaper" : linkCategoryMeta(link.category).icon}
                          width={11}
                          height={11}
                          aria-hidden
                        />
                        {article ? "X Article" : linkCategoryMeta(link.category).label}
                      </span>
                      {article ? (
                        <span className="research-res-card__article-meta">
                          <span>{article.author.displayName ?? `@${article.author.username}`}</span>
                          <span>
                            <RelativeTime iso={article.publishedAt} fallback="date unavailable" />
                          </span>
                        </span>
                      ) : (
                        <span className="research-res-card__saved">
                          saved <RelativeTime iso={link.addedAt} fallback="just now" />
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className={
                        "research-res-card__title" +
                        (link.category === "github" ? " research-res-card__title--mono" : "")
                      }
                      onClick={() => setOpenId(link.id)}
                    >
                      {link.title}
                      <span className="sr-only"> — open details</span>
                    </button>
                    {article ? (
                      <p className="research-res-card__excerpt">{article.excerpt}</p>
                    ) : link.githubRepo?.description ? (
                      <p className="research-res-card__excerpt">{link.githubRepo.description}</p>
                    ) : null}
                    <span className="research-res-card__sub">{linkDomain(link.url)}</span>
                    <div className="research-res-card__footer">
                      <span className="research-res-card__meta">
                        {[
                          resource ? resource.ingest.state.replaceAll("_", " ") : null,
                          cited.length > 0 ? `Used in ${cited.length} ${cited.length === 1 ? "run" : "runs"}` : null,
                        ].filter(Boolean).join(" · ")}
                      </span>
                      <div className="research-res-card__buttons">
                        {resource?.ingest.state === "failed" && resource.ingest.retryable !== false ? (
                          <Button
                            size="xs"
                            variant="ghost"
                            loading={resourceMutationBusy === resource.id}
                            onClick={() => void retryResource(resource)}
                          >
                            Retry ingestion
                          </Button>
                        ) : null}
                        <Button
                          size="xs"
                          variant="ghost"
                          trailingIcon="ph:arrow-square-out"
                          onClick={() => context.openUrl(link.url)}
                        >
                          Open link
                        </Button>
                        <ResearchUseInMenu
                          runs={runs}
                          usedIn={usedInFor(link)}
                          linkTitle={link.title}
                          onUse={(runId) => useLinkIn(link, runId, true)}
                          focusId={link.id}
                        />
                      </div>
                    </div>
                    {cardNote?.linkId === link.id ? (
                      <p className="research-res-card__note" data-tone={cardNote.tone}>{cardNote.text}</p>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </section>
        ))
      )}

      {!loading && !error && links.length > 0 && uncitedCount > 0 ? (
        <div className="research-res__nudge">
          <span className="research-res__nudge-mark" aria-hidden>✦</span>
          <span className="research-res__nudge-text">
            {uncitedCount === 1
              ? "1 saved link isn’t used in any run yet. Start a brief with it?"
              : `${uncitedCount} saved links aren’t used in any run yet. Start a brief with them?`}
          </span>
          <Button size="xs" variant="primary" onClick={() => onNavigate("prompt")}>
            Draft the brief
          </Button>
        </div>
      ) : null}

      {openLink ? (
        <div
          className="research-res-overlay"
          data-reader={reading && readerExpanded || undefined}
          onClick={closeOverlay}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="research-res-overlay-title"
            className="research-res-overlay__dialog"
            data-expanded={readerExpanded || undefined}
            data-reader={reading && readerExpanded || undefined}
            data-github={openLink.githubRepo ? true : undefined}
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <FocusTrapPortalLayersContext.Provider value={overlayPortalLayers}>
            <PortalLayerRootContext.Provider value={overlayPortalRootId}>
            <PortalLayerDepthContext.Provider value={overlayLayerDepth + 1}>
            {openLink.githubRepo ? (
              <ResearchGithubRepoViewer
                summary={openLink.githubRepo}
                snapshot={githubDetail?.githubRepo ?? null}
                loadError={githubLoading ? null : githubError}
                onRetryLoad={retryGithubLoad}
                openUrl={context.openUrl}
                onClose={closeOverlay}
                onPreviewInBrowser={() => setBrowserPreview({
                  title: openLink.title,
                  url: (openDurableResource
                    ? researchResourceSourceUrl(openDurableResource)
                    : null) ?? openLink.url,
                })}
                removeSlot={removeControl}
                addToRunSlot={useInControl}
              />
            ) : (
              <>
            <header className="research-res-overlay__head">
              <span className="research-res-overlay__glyph" aria-hidden>
                <Icon
                  name={openLink.xArticle ? "ph:newspaper" : linkCategoryMeta(openLink.category).icon}
                  width={18}
                  height={18}
                />
              </span>
              <div className="research-res-overlay__heading">
                <div className="research-res-overlay__meta">
                  <span className={
                    "research-res-card__chip" +
                    (openLink.xArticle ? " research-res-card__chip--x-article" : "")
                  }>
                    {openLink.xArticle ? "X Article" : linkCategoryMeta(openLink.category).label}
                  </span>
                  {openLink.xArticle ? (
                    <span className="research-res-overlay__saved">
                      published <RelativeTime iso={openLink.xArticle.publishedAt} fallback="date unavailable" />
                    </span>
                  ) : (
                    <span className="research-res-overlay__saved">
                      saved <RelativeTime iso={openLink.addedAt} fallback="just now" />
                    </span>
                  )}
                </div>
                <h3
                  id="research-res-overlay-title"
                  className={
                    openLink.category === "github" && !openLink.githubRepo
                      ? "research-res-overlay__title--mono"
                      : undefined
                  }
                >
                  {openLink.title}
                </h3>
                <span className="research-res-overlay__sub">{linkDomain(openLink.url)}</span>
              </div>
              <div className="research-res-overlay__head-actions">
                {openPaperId && reading ? (
                  <>
                    {readerExpanded ? (
                      <button
                        type="button"
                        className="research-res-overlay__close focus-ring"
                        onClick={() => context.openUrl(paperDownloadUrl(openPaperId))}
                        aria-label="Download PDF"
                        title="Download PDF"
                      >
                        <Icon name="ph:download-simple" width={13} height={13} aria-hidden />
                      </button>
                    ) : null}
                    <button
                      ref={readerFocusControlRef}
                      type="button"
                      className="research-res-overlay__close focus-ring"
                      onClick={() => setReaderExpanded((current) => !current)}
                      aria-label={readerExpanded ? "Exit focus reader" : "Enter focus reader"}
                      aria-pressed={readerExpanded}
                      title={readerExpanded ? "Exit focus reader" : "Enter focus reader"}
                    >
                      <Icon
                        name={readerExpanded ? "ph:corners-in" : "ph:corners-out"}
                        width={13}
                        height={13}
                        aria-hidden
                      />
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className="research-res-overlay__close focus-ring"
                  onClick={closeOverlay}
                  aria-label={reading ? "Close paper reader" : "Close resource details"}
                >
                  <Icon name="ph:x" width={13} height={13} aria-hidden />
                </button>
              </div>
            </header>

            <div className="research-res-overlay__source">
              <Icon name="ph:link-simple" width={12} height={12} aria-hidden />
              <span className="research-res-overlay__url">{openLink.url}</span>
              <button
                type="button"
                className="research-res-overlay__source-btn"
                data-copied={copied || undefined}
                onClick={() => void copyUrl(openLink.url)}
              >
                <Icon name={copied ? "ph:check" : "ph:copy"} width={11} height={11} aria-hidden />
                {copied ? "Copied" : "Copy"}
              </button>
            </div>

            <div className="research-res-overlay__body">
              {openLink.xArticle ? (
                <>
                  {openLink.xArticle.coverImageUrl ? (
                    <AuthedImage
                      src={openLink.xArticle.coverImageUrl}
                      alt=""
                      className="research-res-overlay__cover"
                    />
                  ) : null}
                  <div className="research-res-overlay__article-provenance">
                    <span>
                      {openLink.xArticle.author.displayName ?? `@${openLink.xArticle.author.username}`}
                    </span>
                    <span>@{openLink.xArticle.author.username}</span>
                    <span>Source post {openLink.xArticle.sourcePostId}</span>
                    {openLink.xArticle.titleSource === "derived" ? (
                      <span className="research-res-overlay__title-source">
                        Title derived from the article text
                      </span>
                    ) : null}
                  </div>
                  <p className="research-res-overlay__excerpt">{openLink.xArticle.excerpt}</p>
                  {articleDetail?.xArticle ? (
                    <ResearchXArticleReader
                      ref={articleReaderRef}
                      title={articleDetail.title}
                      article={articleDetail.xArticle}
                    />
                  ) : articleLoading ? (
                    <p className="research-res__empty" role="status">Loading article…</p>
                  ) : articleError ? (
                    <p className="research-res__error" role="alert">
                      {articleError}{" "}
                      <Button size="xs" variant="ghost" onClick={() => void readArticle()}>
                        Retry
                      </Button>
                    </p>
                  ) : (
                    <div className="research-res-overlay__read">
                      <div className="research-res-overlay__read-copy">
                        <strong>Read this article here</strong>
                        <span>Opens the saved article text inline.</span>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        leadingIcon="ph:book-open"
                        onClick={() => void readArticle()}
                      >
                        Read article
                      </Button>
                    </div>
                  )}
                </>
              ) : null}

              {/* Papers ingested with arXiv metadata read in place. A link
                  saved before the feature — or one whose metadata fetch
                  degraded — carries no arxivId and keeps exactly the contents
                  it has always had. */}
              {openLink.paper?.arxivId ? (
                reading ? (
                  <ResearchPaperViewer
                    arxivId={openLink.paper.arxivId}
                    authors={openLink.paper.authors}
                    abstract={openLink.paper.abstract}
                    publishedAt={openLink.paper.publishedAt}
                  />
                ) : (
                  <div className="research-res-overlay__read">
                    <div className="research-res-overlay__read-copy">
                      <strong>Read this paper here</strong>
                      <span>
                        Opens the full PDF inline — selectable and searchable, page by page.
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon="ph:book-open"
                      onClick={() => {
                        setReading(true);
                        setReaderExpanded(true);
                      }}
                    >
                      Read
                    </Button>
                  </div>
                )
              ) : null}

              {/* A loaded Article reader replaces the normal resource stats
                  rather than stacking the generic metadata beneath the text. */}
              {!articleDetail?.xArticle && !openLink.githubRepo ? (
                <div className="research-res-overlay__stats">
                  <div>
                    <strong>{linkCategoryMeta(openLink.category).label}</strong>
                    <span>category</span>
                  </div>
                  <div>
                    <strong><RelativeTime iso={openLink.addedAt} fallback="just now" /></strong>
                    <span>saved</span>
                  </div>
                  <div>
                    <strong>{linkDomain(openLink.url)}</strong>
                    <span>domain</span>
                  </div>
                  <div>
                    <strong>{openCited.length} run{openCited.length === 1 ? "" : "s"}</strong>
                    <span>cited by</span>
                  </div>
                </div>
              ) : null}

              {openCited.length > 0 ? (
                <div className="research-res-overlay__runs">
                  <div className="research-res-overlay__runs-label">
                    <i aria-hidden />
                    <span>Used in runs</span>
                  </div>
                  <div className="research-res-overlay__runs-chips">
                    {openCited.map((mission) => (
                      <button
                        key={mission.id}
                        type="button"
                        onClick={() => {
                          closeOverlay();
                          onNavigate("desk", { missionId: mission.id });
                        }}
                      >
                        {runs.find((choice) => choice.id === mission.id)?.label ?? cleanRunName(mission.title)}{" "}
                        <span aria-hidden>→</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <footer className="research-res-overlay__actions">
              <div className="research-res-overlay__remove">
                {removeControl}
              </div>
              <div className="research-res-overlay__primary-actions">
                {/* An ingested paper's saved URL IS its Hugging Face page —
                    `collectIngestUrls` canonicalises every reference to
                    huggingface.co/papers/<id> — so "Open link" already covers
                    the HF half of the spec's link-out set. These two add the
                    other half: the arXiv record, and the PDF itself for
                    saving. Both point at arxiv.org rather than the loopback
                    proxy, which means nothing once the URL leaves the app. */}
                {openPaperId ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      trailingIcon="ph:arrow-square-out"
                      onClick={() => context.openUrl(paperArxivUrl(openPaperId))}
                    >
                      arXiv
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      leadingIcon="ph:download-simple"
                      onClick={() => context.openUrl(paperDownloadUrl(openPaperId))}
                    >
                      Download PDF
                    </Button>
                  </>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  leadingIcon="ph:globe"
                  onClick={() => setBrowserPreview({
                    title: openLink.title,
                    url: (openDurableResource
                      ? researchResourceSourceUrl(openDurableResource)
                      : null) ?? openLink.url,
                  })}
                >
                  Preview in browser
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  trailingIcon="ph:arrow-square-out"
                  onClick={() => context.openUrl(openLink.url)}
                >
                  Open link
                </Button>
                {useInControl}
              </div>
            </footer>
              </>
            )}
            {cardNote?.linkId === openLink.id ? (
              <p className="research-res-card__note research-res-overlay__note" data-tone={cardNote.tone}>
                {cardNote.text}
              </p>
            ) : null}
            </PortalLayerDepthContext.Provider>
            </PortalLayerRootContext.Provider>
            </FocusTrapPortalLayersContext.Provider>
          </div>
        </div>
      ) : null}

      <ResearchResourceBrowserModal
        open={browserPreview !== null}
        onClose={() => setBrowserPreview(null)}
        title={browserPreview?.title ?? ""}
        url={browserPreview?.url ?? null}
        remoteContentRolloutEnabled={caveResearchRemoteContent()}
        /* Resources has no authoritative, explicitly selected Context Pack.
         * The Topic Discovery picker owns private local state and auto-selects
         * its first result, so it cannot be lifted here as consent. Keep the
         * optional consent absent until an explicit owner threads it through. */
        contextPackConsent={undefined}
      />
    </section>
  );
}
