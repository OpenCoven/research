import { hostSourceUrl } from "../../../tests/host-fixture.ts";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./research-tab-resources.tsx", import.meta.url), "utf8");
const xSources = readFileSync(new URL("./research-x-sources.tsx", import.meta.url), "utf8");
const emptyState = readFileSync(hostSourceUrl("src/components/ui/empty-state.tsx"), "utf8");
const styles = readFileSync(
  new URL("../../styles/globals/surface-research-resources.css", import.meta.url),
  "utf8",
);
const readerStyles = readFileSync(
  new URL("../../styles/research-paper-focus-reader.css", import.meta.url),
  "utf8",
);
const researchLinksHook = readFileSync(new URL("./use-research-links.ts", import.meta.url), "utf8");
const xArticles = readFileSync(hostSourceUrl("src/lib/x-articles.ts"), "utf8");
const readerUrl = new URL("../research-x-article-reader.tsx", import.meta.url);

test("resources render real SavedLink fields only — no fabricated stats", () => {
  // The store holds url/title/category/addedAt/source; everything shown is
  // one of those or derived (domain, cited-by). The design's invented
  // stars/forks/read-times/comment-counts must never appear.
  for (const fabricated of [/stars/i, /\bforks\b/i, /read.time/i, /comment count/i, /★/]) {
    assert.doesNotMatch(source, fabricated);
  }
  // Real fields drive the cards and the overlay stats strip.
  assert.match(source, /RelativeTime iso=\{link\.addedAt\}/);
  assert.match(source, /RelativeTime iso=\{openLink\.addedAt\}/);
  assert.match(source, /linkDomain\(link\.url\)/);
  assert.match(source, /linkDomain\(openLink\.url\)/);
  assert.match(source, /linkCategoryMeta\(link\.category\)/);
  // Mono title styling is reserved for GitHub links, per the design.
  assert.match(source, /link\.category === "github" \? " research-res-card__title--mono"/);
  // Honest counts: never "0 saved" while loading, and one plain line on what
  // the page is for (cave#7169).
  assert.match(source, /\{loading \? "Loading…" : `\$\{links\.length\} saved`\}/);
  assert.match(source, /Links you’ve saved\. Use any of them as a source in a research run\./);
});

test("cited-by is derived by cross-referencing normalized mission source urls", () => {
  // The index maps savedLinkDedupeKey(source.url) → citing missions, and links
  // look themselves up through the same key — never a stored count.
  assert.match(source, /for \(const mission of research\.missions\)/);
  assert.match(source, /if \(source\.url\) urls\.add\(savedLinkDedupeKey\(source\.url\)\)/);
  assert.match(source, /citedByIndex\.get\(savedLinkDedupeKey\(link\.url\)\)/);
  // Cards count the runs that use a link, and say nothing when none do
  // (cave#7169: one quiet line instead of "Not cited yet" on every card).
  assert.match(
    source,
    /cited\.length > 0 \? `Used in \$\{cited\.length\} \$\{cited\.length === 1 \? "run" : "runs"\}` : null/,
  );
  assert.doesNotMatch(source, /Not cited yet|Cited by|uncited by/);
  // Overlay chips jump to the citing run on the Desk.
  assert.match(source, /onNavigate\("desk", \{ missionId: mission\.id \}\)/);
  // The uncited nudge is derived from the same cross-reference and routes to
  // the Prompt tab — no invented report names in the copy.
  assert.match(source, /links\.filter\(\(link\) => citingMissions\(link\)\.length === 0\)\.length/);
  assert.match(source, /uncitedCount > 0 \?/);
  assert.match(source, /onNavigate\("prompt"\)/);
  assert.match(source, /Draft the brief/);
});

test("Use in attaches through the evidence ledger's attach-source candidate mechanism (cave#7169)", () => {
  // Same action, same shape: candidate status, web sourceType, on the run the
  // person named, via research.act.
  assert.match(source, /action: "attach-source"/);
  assert.match(source, /status: "candidate"/);
  assert.match(source, /sourceType: "web"/);
  assert.match(source, /: act\(run\.id, \{\s*action: "attach-source"/);
  // Cards and the open link offer one "Use in…" menu; the run is named at the
  // moment of use, never taken from the Desk's selection.
  assert.equal(source.match(/<ResearchUseInMenu\b/g)?.length, 2);
  assert.doesNotMatch(source, /Add to run|Select a run|In this run|\bselectedMission\b/);
  // A run that already has the link (deduped key) is marked, not re-added.
  assert.match(source, /new Set\(citingMissions\(link\)\.map\(\(mission\) => mission\.id\)\)/);
  assert.match(source, /const inRun = new Set\(run\.sources\.flatMap\(\(source\) => source\.url \? \[savedLinkDedupeKey\(source\.url\)\] : \[\]\)\)/);
});

test("remove is a two-step inline confirm wired to durable resources with compatibility fallback", () => {
  assert.match(source, /Remove from saves/);
  assert.match(source, /permanently deletes its durable local snapshots and evidence/);
  assert.match(source, /This can’t be undone/);
  assert.match(source, /Delete resource/);
  assert.match(source, /Remove save/);
  // The confirm is hoisted out of the footer JSX so the redesigned GitHub
  // modal can host the same control in its own action bar rather than
  // reimplementing a second, divergent delete path.
  assert.match(source, /const removeControl = openLink \? \(\s*confirmingRemove \? \(/);
  assert.match(source, /removeSlot=\{removeControl\}/);
  assert.match(source, /addToRunSlot=\{useInControl\}/);
  assert.match(source, />\s*Keep\s*<\/Button>/);
  assert.match(source, /setConfirmingRemove\(true\)/);
  assert.match(source, /resource \? await local\.remove\(resource\.id\) : await remove\(openLink\.id\)/);
  // Opening a different resource never inherits a pending confirm — nor an
  // already-expanded paper or repository viewer, which would otherwise show
  // resource A's detail under resource B's title.
  assert.match(
    source,
    /setConfirmingRemove\(false\);\s*setCopied\(false\);\s*setReading\(false\);\s*setReaderExpanded\(false\);\s*setArticleDetail\(null\);\s*setArticleLoading\(false\);\s*setArticleError\(null\);\s*setGithubDetail\(null\);\s*setGithubLoading\(false\);\s*setGithubError\(null\);\s*\}, \[openId\]\)/,
  );
});

test("local evidence search is authoritative, truthful, and operational", () => {
  assert.match(source, /useResearchResources\(\)/);
  assert.match(source, /void local\.search\(trimmedQuery\)/);
  assert.match(source, /Exact and full-text matches from verified local snapshots\./);
  assert.match(source, /Semantic unavailable/);
  assert.match(source, /hit\.resourceRevision/);
  assert.match(source, /resourceForQueryHit\(local\.resources, hit\)/);
  assert.match(source, /catalog metadata changed/);
  assert.match(source, /=== 1 \? "match" : "matches"/);
  assert.match(source, /Retry ingestion/);
  assert.match(source, /await local\.retry\(resource\.id\)/);
  assert.match(source, /finally \{\s*setResourceMutationBusy\(null\)/);
  assert.match(source, /"Couldn’t retry ingestion\.", ok \? "polite" : "assertive"/);
  assert.match(styles, /Local evidence: dense authority-first rows/);
  assert.match(styles, /@container research-desk \(max-width: 560px\)/);
});

test("the durable local catalog renders every manifest with truthful operations", () => {
  assert.match(source, /local\.resources\.map\(\(resource, index\) =>/);
  assert.match(source, /Ingest status and controls for every durable local resource\./);
  assert.match(source, /resource\.ingest\.state === "failed" && resource\.ingest\.retryable !== false/);
  assert.match(source, /await local\.retry\(resource\.id\)/);
  assert.match(source, /await local\.remove\(resource\.id\)/);
  assert.match(source, /aria-expanded=\{expanded\}/);
  assert.match(source, /context\.openUrl\(resource\.sourceUri!\)/);
  assert.match(source, /Delete this resource\? This permanently deletes its durable local snapshots and/);
  assert.match(source, /role="alert"[\s\S]{0,200}\{local\.error\}/);
  assert.match(source, /onClick=\{\(\) => void local\.load\(\)\}>Retry/);
  assert.match(styles, /Durable local catalog: every manifest remains visible and operable/);
  assert.match(styles, /\.research-res-catalog-row__confirm/);
});

test("grid/rows view persists under cave:research:res-view with an SSR guard", () => {
  assert.match(source, /const VIEW_STORAGE_KEY = "cave:research:res-view"/);
  // Read and write are both guarded for import-safety under node --test.
  assert.match(source, /function readStoredView\(\): ResourceView \{\s*if \(typeof window === "undefined"\) return "grid";/);
  assert.match(source, /setView\(next\);\s*if \(typeof window === "undefined"\) return;/);
  assert.match(source, /window\.localStorage\.setItem\(VIEW_STORAGE_KEY, next\)/);
  // Unknown stored values fall back to grid instead of crashing the layout.
  assert.match(source, /=== "rows" \? "rows" : "grid"/);
  // The seg toggle exposes a pressed state on both options.
  assert.match(source, /aria-pressed=\{view === "grid"\}/);
  assert.match(source, /aria-pressed=\{view === "rows"\}/);
});

test("detail overlay is a focus-trapped dialog with honest copy/open actions", () => {
  // The open link's "Use in…" list portals to <body>; the trap counts it in
  // (cave#7169), so the list is reachable by keyboard and Escape closes it first.
  assert.match(
    source,
    /useFocusTrap\(Boolean\(openLink\), dialogRef, \{\s*onEscape: handleOverlayEscape,\s*containTabFocus: true,\s*portalLayers: overlayPortalLayers,\s*portalRootId: overlayPortalRootId,\s*\}\)/,
  );
  assert.match(source, /<FocusTrapPortalLayersContext\.Provider value=\{overlayPortalLayers\}>/);
  assert.match(source, /role="dialog"/);
  assert.match(source, /aria-modal="true"/);
  assert.match(source, /aria-labelledby="research-res-overlay-title"/);
  assert.match(source, /tabIndex=\{-1\}/);
  // Copy goes through lib/clipboard's copyText — navigator.clipboard is
  // undefined outside secure contexts (packaged Tauri, plain-http LAN), so
  // the raw API silently no-ops there while copyText falls back to
  // execCommand and reports whether the copy landed. The ✓ flash (1200ms
  // text/icon swap — reduced-motion safe) only shows on real success, and a
  // failure is announced assertively. Open goes through the surface context,
  // not a raw anchor.
  assert.match(source, /import \{ copyText \} from "@opencoven\/research-host\/lib\/clipboard"/);
  assert.match(source, /const ok = await copyText\(url\)/);
  assert.match(source, /announce\("Couldn’t copy the link\.", "assertive"\)/);
  assert.doesNotMatch(source, /navigator\.clipboard\.writeText/);
  assert.match(source, /setTimeout\(\(\) => setCopied\(false\), 1200\)/);
  assert.match(source, /context\.openUrl\(openLink\.url\)/);
});

test("browser preview keeps rollout availability separate from Context Pack consent", () => {
  assert.match(
    source,
    /remoteContentRolloutEnabled=\{caveResearchRemoteContent\(\)\}/,
    "the public flag is passed only as rollout availability",
  );
  assert.match(
    source,
    /contextPackConsent=\{undefined\}/,
    "Resources fails closed while it has no authoritative explicit pack selection",
  );
  assert.doesNotMatch(
    source,
    /allowRemoteContent=\{caveResearchRemoteContent\(\)\}/,
    "the rollout flag must never be wired directly as consent",
  );
});

test("the paper reader opens directly into a near-bezelless focus mode", () => {
  assert.match(
    source,
    /import "\.\.\/\.\.\/styles\/research-paper-focus-reader\.css"/,
    "reader chrome loads with the Resources surface, before the lazy PDF chunk mounts",
  );
  assert.match(source, /const \[readerExpanded, setReaderExpanded\] = useState\(false\)/);
  assert.match(source, /const readerFocusControlRef = useRef<HTMLButtonElement>\(null\)/);
  assert.match(
    source,
    /if \(reading && readerExpanded\) readerFocusControlRef\.current\?\.focus\(\)/,
    "focus moves from the removed Read button to a surviving reader control",
  );
  assert.match(
    source,
    /if \(readerExpanded\) \{\s*setReaderExpanded\(false\);\s*return;\s*\}\s*closeOverlay\(\)/,
  );
  assert.match(
    source,
    /onClick=\{\(\) => \{\s*setReading\(true\);\s*setReaderExpanded\(true\);\s*\}\}/,
    "Read enters focus mode without requiring a second expansion click",
  );
  assert.match(source, /data-reader=\{reading && readerExpanded \|\| undefined\}/);
  assert.match(source, /data-expanded=\{readerExpanded \|\| undefined\}/);
  assert.match(source, /aria-label=\{readerExpanded \? "Exit focus reader" : "Enter focus reader"\}/);
  assert.match(source, /name=\{readerExpanded \? "ph:corners-in" : "ph:corners-out"\}/);
  assert.match(source, /aria-label="Download PDF"/);
  assert.match(readerStyles, /\.research-res-overlay\[data-reader\]/);
  assert.match(readerStyles, /\.research-res-overlay__dialog\[data-reader\]/);
  assert.match(
    readerStyles,
    /\.research-res-overlay__dialog\[data-reader\] \.research-res-overlay__source[\s\S]*display: none/,
  );
  assert.match(
    readerStyles,
    /\.research-res-overlay__dialog\[data-reader\] \.research-res-overlay__actions[\s\S]*display: none/,
  );
  assert.match(
    readerStyles,
    /\.research-res-overlay__dialog\[data-reader\] \.research-paper-view__stage[\s\S]*max-height: none/,
  );
  assert.match(readerStyles, /var\(--sai-top\)/);
  assert.match(readerStyles, /var\(--sai-right\)/);
  assert.match(readerStyles, /var\(--sai-bottom\)/);
  assert.match(readerStyles, /var\(--sai-left\)/);
});

test("resources expose a labeled multiline batch intake with truthful preview", () => {
  assert.match(source, /summarizeLinkIntake\(draft, links\)/);
  assert.match(source, /<label htmlFor="research-resource-intake">Add links<\/label>/);
  assert.match(source, /<textarea[\s\S]*id="research-resource-intake"/);
  assert.match(
    source,
    /className="research-res__paste focus-ring"/,
    "the new textarea uses the shared focus-ring contract",
  );
  assert.doesNotMatch(
    styles,
    /\.research-res__paste:focus-visible/,
    "surface CSS must not override the shared focus-ring token",
  );
  assert.match(
    source,
    /aria-describedby="research-resource-intake-help research-resource-intake-preview"/,
  );
  assert.match(
    source,
    /aria-keyshortcuts="Meta\+Enter Control\+Enter"/,
    "the advertised submit shortcut is exposed to assistive technology",
  );
  assert.match(
    source,
    /Paste up to \{MAX_LINKS_PER_SAVE\} links, separated by commas or line breaks\./,
  );
  assert.match(source, /event\.metaKey \|\| event\.ctrlKey/);
  assert.match(source, /event\.currentTarget\.form\?\.requestSubmit\(\)/);
  // The button says what Save will do: save, or save and use in a named run.
  assert.match(source, /Save and use in “<span className="research-res__save-run">\{useInRun\.label\}<\/span>”/);
  assert.match(source, /`Save \$\{linkCount\(intake\.ready\.length\)\}`/);
  assert.match(source, /: "Save links"\}/);
  assert.doesNotMatch(source, /research-res__saverow/);
});

test("batch save feedback speaks of links and keeps a duplicate-only draft unless it was used in a run", () => {
  assert.match(
    source,
    /savingRef\.current = true;\s*setSaving\(true\);\s*try \{\s*await saveBatch\(\);\s*\} finally \{\s*savingRef\.current = false;\s*setSaving\(false\);/,
  );
  // Save stays busy through the run attaches, not just the save (cave#7169).
  assert.match(source, /const submittedDraft = draft;[\s\S]{0,600}const result = await save\(submittedDraft\)/);
  assert.match(source, /const totalSaveFailure = !result\.ok \|\| \(/);
  assert.match(source, /const alert = \(totalSaveFailure && !partial\) \|\| failedUrls\.length > 0;/);
  assert.match(source, /if \(!alert\) announce\(\[message, \.\.\.result\.failed\.map\(saveFailureText\)\]\.join\(" "\), "polite"\);/);
  assert.doesNotMatch(source, /announce\(message, totalSaveFailure \? "assertive" : "polite"\)/);
  assert.match(source, /No links found\. Paste full http:\/\/ or https:\/\/ URLs\./);
  assert.match(source, /All \$\{result\.duplicates\}[\s\S]{0,160}already saved/);
  assert.match(source, /Saved \$\{linkCount\(result\.added\)\}/);
  assert.match(
    source,
    /if \(result\.ok && \(result\.added > 0 \|\| usedAny\)\)[\s\S]*setDraft\(\(current\) => current === submittedDraft \? remaining\.join\("\\n"\) : current\)/,
    "a completed save only clears the batch that was actually submitted",
  );
  assert.match(
    source,
    /role=\{\s*saveFeedbackTone === "status"\s*\?\s*"status"\s*:\s*saveFailures\.length === 0 \|\| useInFailed\s*\?\s*"alert"\s*:\s*undefined\s*\}/,
    "the aggregate status line stays polite for success/partial and flips to alert when no detailed failures render, or when only it names a link that couldn't join the run",
  );
  assert.match(
    source,
    /role=\{\s*saveFeedbackTone === "alert"\s*\?\s*"alert"\s*:\s*undefined\s*\}/,
    "the detailed failure list owns the visible alert role for total failure states",
  );
});

test("resources filter by type before workflow-first grouping", () => {
  assert.match(
    source,
    /groupSavedLinksByUsage\(\s*visibleLinks,\s*citedByIndex\)/,
  );
  assert.doesNotMatch(source, /groupSavedLinks\(/);
  assert.match(source, /<SearchInput/);
  assert.match(source, /placeholder="Search resources…"/);
  assert.match(source, /function linkSearchText\(link: SavedLinkSummary\)/);
  assert.match(source, /link\.xArticle \? "X Article" : undefined/);
  assert.match(source, /link\.xArticle\?\.author\.username/);
  assert.match(source, /link\.xArticle\?\.author\.displayName/);
  assert.match(source, /link\.xArticle\?\.excerpt/);
  assert.match(source, /link\.xArticle\?\.publishedAt/);
  assert.match(source, /linkSearchText\(link\)\.includes\(q\)/);
  assert.match(
    source,
    /updateResourceQuery\(""\);\s*setFilter\("all"\)/,
    "clearing legacy filters synchronously invalidates local evidence before the debounce",
  );
  assert.match(source, />\s*Clear filters\s*<\/Button>/);
});

test("resource cards and details keep actions in predictable footers", () => {
  assert.match(source, /className="research-res-card__footer"/);
  assert.match(source, /context\.openUrl\(link\.url\)/);
  assert.match(source, />\s*Open link\s*<\/Button>/);
  assert.match(source, /<ResearchUseInMenu\s+runs=\{runs\}\s+usedIn=\{usedInFor\(link\)\}/);
  assert.match(source, /className="research-res-overlay__primary-actions"/);
  assert.match(source, /context\.openUrl\(openLink\.url\)/);
  assert.match(styles, /\.research-res-card__footer/);
  assert.match(styles, /@container research-desk \(max-width: 560px\)/);
});

test("Resources mounts Grab from X inline without changing the five-tab host", () => {
  assert.match(source, /import \{ ResearchXSources \} from "\.\/research-x-sources\.tsx"/);
  assert.match(
    source,
    /<ResearchXSources\s+familiar=\{context\.activeFamiliar\}\s+selectedMissionId=\{research\.selected\?\.id \?\? null\}\s+onMissionAttached=\{research\.applyMission\}/,
  );
  assert.match(source, /<ResearchXSources[\s\S]*<form id="research-resource-import" className="research-res__intake"/);
});

test("X source links use theme-aware text contrast instead of the fixed research accent", () => {
  assert.match(styles, /\.research-x-post__link:hover\s*\{\s*color: var\(--text-primary\);/);
  assert.doesNotMatch(
    styles,
    /\.research-x-post__link:hover\s*\{\s*color: var\(--research-accent\);/,
  );
});

test("X source ownership remounts by familiar/grant and same-scope retries claim a new generation", () => {
  assert.match(
    xSources,
    /return <ResearchXSourcesScope key=\{scopeKey\} \{\.\.\.props\} \/>;/,
  );
  assert.match(xSources, /const generation = \+\+generationRef\.current;/);
  assert.match(xSources, /setLookupBusy\(false\);[\s\S]*setSearchBusy\(false\);/);
});

test("X source mutations validate mission identity and preserve newer reads without stealing focus", () => {
  assert.match(xSources, /const mission = parseResearchMission\(value\.mission\);/);
  assert.match(xSources, /mission\.id === requestedMissionId/);
  assert.match(xSources, /mission\.familiarId === familiar\.id/);
  assert.doesNotMatch(xSources, /value\.mission as ResearchMission/);
  assert.match(xSources, /const sourceReadEpoch = sourceMutationEpochRef\.current;/);
  assert.match(xSources, /mergeSourceRead\(current, parsed as SavedXSourceView\[\]\)/);
  assert.match(xSources, /const refreshButtonRefs = useRef\(new Map<string, HTMLButtonElement>\(\)\);/);
  assert.match(xSources, /function focusBelongsToSourceCard\(/);
  assert.match(xSources, /sourceCard\?\.contains\(activeElement as Node\) === true/);
  assert.match(xSources, /function trackRefreshFocus\(/);
  assert.match(xSources, /ownerDocument\.addEventListener\("pointerdown", onPointerDown, true\);/);
  assert.match(xSources, /ownerDocument\.addEventListener\("focusin", onFocusIn, true\);/);
  assert.match(xSources, /!focusOwnership\.movedElsewhere/);
  assert.match(xSources, /focusOwnership\.ownerDocument\.body/);
  assert.match(xSources, /\|\| retainedDisabledFocus\) \{\s*sourceCard\?\.focus\(\);/);
  assert.match(xSources, /pendingRefreshFocusRef\.current = \{\s*sourceId: source\.id,/);
  assert.match(xSources, /if \(activeElement === null \|\| activeElement === pending\.ownerDocument\.body\) \{\s*refreshButton\.focus\(\);/);
  assert.match(xSources, /sourceMutationEpochRef\.current \+= 1;\s*setSources/);
});

test("manual zero-result announcements suppress duplicate EmptyState live output", () => {
  assert.match(xSources, /<EmptyState\s+compact\s+live=\{false\}\s+headline="No X posts found"/);
  assert.match(emptyState, /live = true/);
  assert.match(emptyState, /role=\{live \? "status" : undefined\}/);
});

test("the grid collapses empty tracks, and the card cap is grid-only (cave-93jz1)", () => {
  // Assertions are scoped to ONE rule body each. An unbounded [\s\S]*? from a
  // selector runs to the end of the sheet, which both false-FAILS (an
  // unrelated later `auto-fill` reads as this rule regressing) and
  // false-PASSES (a later `auto-fit` satisfies the check even if this rule
  // was reverted). Slice the body, then assert inside it.
  const ruleBody = (selector: string, from = 0): string => {
    const at = styles.indexOf(selector, from);
    assert.notEqual(at, -1, `missing rule: ${selector}`);
    const open = styles.indexOf("{", at);
    const close = styles.indexOf("}", open);
    assert.ok(open !== -1 && close !== -1, `unterminated rule: ${selector}`);
    return styles.slice(open + 1, close);
  };

  // The base grid rule (the one that declares `display: grid`, not the 560px
  // single-column override that shares its selector).
  const grid = ruleBody('.research-res__items[data-view="grid"]');
  assert.match(grid, /display: grid/, "sliced the base rule, not an override");
  // auto-FILL creates and KEEPS empty tracks, so a group holding fewer links
  // than the row fits leaves its cards stranded at the 250px minimum beside
  // dead space. auto-fit collapses them.
  assert.match(grid, /grid-template-columns: repeat\(auto-fit, minmax\(250px, 1fr\)\)/);
  assert.doesNotMatch(grid, /auto-fill/, "auto-fill strands single-item groups — cave-93jz1");

  // Collapsing alone would stretch ONE saved link across the whole row, so the
  // card carries a cap. Measured: a lone card renders 360px against 255px in a
  // packed row — recognisably the same component.
  assert.match(ruleBody('.research-res-card[data-view="grid"]'), /max-width: 360px/);

  // The cap must not reach the rows view, whose cards span the full surface
  // (measured 1314px at 1440) — capping there shrinks every row to a quarter.
  assert.doesNotMatch(ruleBody(".research-res-card {"), /max-width/);

  // …nor the phone breakpoint's single column (measured 496px filling a 520px
  // viewport), where a cap re-creates the very gap this fixes. Search from the
  // start of that container block so the override, not the base rule, is read.
  const narrowAt = styles.indexOf("@container research-desk (max-width: 560px)");
  assert.notEqual(narrowAt, -1);
  assert.match(ruleBody('.research-res-card[data-view="grid"]', narrowAt), /max-width: none/);
});

test("X Article intake and reading keep the saved-link contract source-pinned", () => {
  assert.match(xArticles, /export const MAX_X_ARTICLES_PER_INGEST = 10/);
  assert.match(xArticles, /export function parseXArticleCandidateUrl\(raw: string\)/);
  assert.match(
    researchLinksHook,
    /failed: XArticleIngestFailure\[\]/,
    "the save result exposes typed per-article failures",
  );
  assert.match(researchLinksHook, /loadDetail/, "the hook can fetch an article's full snapshot");
  assert.match(source, /result\.failed/, "the intake keeps per-URL failures after a save");
  assert.match(source, /MAX_X_ARTICLES_PER_INGEST/, "the preview names the Article cap");
  assert.match(source, /parseXArticleCandidateUrl/, "the preview dedupes X aliases by source post");
  assert.match(
    source,
    /article \? \(\s*<p className="research-res-card__excerpt">\{article\.excerpt\}<\/p>\s*\) : link\.githubRepo\?\.description \? \(\s*<p className="research-res-card__excerpt">\{link\.githubRepo\.description\}<\/p>\s*\) : null/,
    "Article and GitHub cards render only body-free saved summaries",
  );
  assert.match(source, /<ResearchXArticleReader\b/, "the detail mounts a dedicated text reader");
  assert.match(source, />\s*Read article\s*<\/Button>/);
  assert.match(source, /action: "attach-saved-link"/);
  assert.match(source, /savedLinkId: link\.id/);
  assert.match(source, /action: "attach-source"/, "ordinary links keep their source attachment route");
  assert.match(styles, /\.research-x-article-reader\b/);
  assert.doesNotMatch(styles, /#[0-9a-f]{3,8}\b/i, "the Resources surface uses theme tokens");
});

test("X Article card excerpts are tokenized and bounded without affecting ordinary cards", () => {
  const excerptRule = styles.match(/\.research-res-card__excerpt\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(excerptRule, /font-size: var\(--text-sm\)/);
  assert.match(excerptRule, /color: var\(--text-secondary\)/);
  assert.match(excerptRule, /overflow: hidden/);
  assert.match(excerptRule, /overflow-wrap: anywhere/);
  assert.match(excerptRule, /-webkit-line-clamp: 3/);
  assert.match(excerptRule, /line-clamp: 3/);
  assert.match(
    source,
    /\{article \? \(\s*<p className="research-res-card__excerpt">/,
    "ordinary and Hugging Face cards do not gain an empty excerpt row",
  );
});

test("the X Article reader is plain selectable text, never embedded remote markup", () => {
  assert.ok(existsSync(readerUrl), "the article reader component exists");
  if (!existsSync(readerUrl)) return;
  const reader = readFileSync(readerUrl, "utf8");
  assert.match(reader, /import \{ forwardRef \} from "react"/);
  assert.match(
    reader,
    /export const ResearchXArticleReader = forwardRef<HTMLElement, ResearchXArticleReaderProps>\(/,
  );
  assert.match(
    reader,
    /<article[\s\S]*ref=\{ref\}[\s\S]*className="research-x-article-reader focus-ring"[\s\S]*aria-label=\{`Reading \$\{title\}`\}[\s\S]*tabIndex=\{-1\}/,
  );
  assert.match(reader, /aria-label=\{`Reading \$\{title\}`\}/);
  assert.match(reader, /article/);
  assert.match(reader, /X Article · via \{article\.provider\}/);
  assert.match(reader, /@\{article\.author\.username\}/);
  assert.match(reader, /Published <RelativeTime iso=\{article\.publishedAt\} fallback="date unavailable" \/>/);
  assert.match(reader, /split\(\/\\r\?\\n\\s\*\\r\?\\n\//);
  assert.match(reader, /key=\{`\$\{article\.contentSha256\}-\$\{index\}`\}/);
  assert.doesNotMatch(reader, /dangerouslySetInnerHTML|<iframe|Markdown/);
  assert.match(reader, /research-x-article-reader__body/);
});

test("the X Article reader renders a fallback username only once", () => {
  const reader = readFileSync(readerUrl, "utf8");
  assert.match(
    reader,
    /\{article\.author\.displayName \? \(\s*<>\s*<span>\{article\.author\.displayName\}<\/span>\s*<span>@\{article\.author\.username\}<\/span>\s*<\/>\s*\) : \(\s*<span>@\{article\.author\.username\}<\/span>\s*\)\}/,
  );
  assert.doesNotMatch(reader, /function authorName\(/);
});

test("article detail reads reject stale payloads and reset per open resource", () => {
  assert.match(source, /const articleRequestRef = useRef\(0\)/);
  assert.match(source, /const activeArticleIdRef = useRef<string \| null>\(null\)/);
  assert.match(source, /const request = \+\+articleRequestRef\.current;/);
  assert.match(
    source,
    /if \(articleRequestRef\.current !== request \|\| activeArticleIdRef\.current !== requestedId\) return;/,
  );
  assert.match(source, /articleRequestRef\.current \+= 1;\s*activeArticleIdRef\.current = openId;/);
});

test("article detail focus transfers only after the mounted reader commits a successful current load", () => {
  assert.match(source, /import[\s\S]*useLayoutEffect/);
  assert.match(source, /const articleReaderRef = useRef<HTMLElement \| null>\(null\)/);
  assert.match(source, /const pendingArticleFocusRef = useRef\(false\)/);
  assert.match(
    source,
    /activeArticleIdRef\.current = openId;\s*pendingArticleFocusRef\.current = false;[\s\S]{0,120}setConfirmingRemove\(false\)/,
  );
  assert.match(
    source,
    /if \(!detail \|\| detail\.id !== requestedId \|\| !detail\.xArticle\) \{\s*pendingArticleFocusRef\.current = false;[\s\S]{0,160}setArticleError\("Couldn’t load the full article\. Try again\."\);/,
  );
  assert.match(source, /pendingArticleFocusRef\.current = true;\s*setArticleDetail\(detail\);/);
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \{\s*if \(!articleDetail\?\.xArticle \|\| !pendingArticleFocusRef\.current\) return;[\s\S]{0,200}const reader = articleReaderRef\.current;[\s\S]{0,120}pendingArticleFocusRef\.current = false;[\s\S]{0,120}reader\.focus\(\);[\s\S]{0,40}\}, \[articleDetail\]\);/,
  );
  assert.match(source, /<ResearchXArticleReader[\s\S]*ref=\{articleReaderRef\}/);
});

test("article load states stay polite while loading and escalate to alert on failure", () => {
  assert.match(source, /<p className="research-res__empty" role="status">Loading article…<\/p>/);
  assert.match(source, /<p className="research-res__error" role="alert">/);
  assert.match(source, /Couldn’t load the full article\. Try again\./);
  assert.match(source, />\s*Retry\s*<\/Button>/);
});

test("dedicated Article and GitHub readers replace the normal resource stats strip", () => {
  assert.match(
    source,
    /\{!articleDetail\?\.xArticle && !openLink\.githubRepo \? \(\s*<div className="research-res-overlay__stats">[\s\S]*?<\/div>\s*\) : null\}/,
  );
});

test("the X Article reader keeps focus, selection, and overflow on the same bounded region", () => {
  const ruleBody = (selector: string, from = 0): string => {
    const at = styles.indexOf(selector, from);
    assert.notEqual(at, -1, `missing rule: ${selector}`);
    const open = styles.indexOf("{", at);
    const close = styles.indexOf("}", open);
    assert.ok(open !== -1 && close !== -1, `unterminated rule: ${selector}`);
    return styles.slice(open + 1, close);
  };

  const readerRegion = ruleBody(".research-x-article-reader");
  assert.match(readerRegion, /max-block-size: 50vh/);
  assert.match(readerRegion, /overflow-y: auto/);
  assert.match(readerRegion, /user-select: text/);

  const body = ruleBody(".research-x-article-reader__body");
  assert.doesNotMatch(body, /overflow-y: auto/);

  const narrowAt = styles.indexOf("@container research-desk (max-width: 560px)");
  assert.notEqual(narrowAt, -1);
  assert.match(ruleBody(".research-x-article-reader", narrowAt), /max-block-size: 44vh/);
});

test("Use in is an optional, labelled run picker in the Add panel that never moves the Desk selection (cave#7169)", () => {
  // cave#7169 supersedes cave#6921's page-level "Adding to" picker: the run is
  // named at the moment of the action, so nothing acts on a hidden selection.
  assert.doesNotMatch(source, /research-resource-target|Adding to/);
  assert.doesNotMatch(source, /research\.select\b/);
  assert.match(source, /htmlFor="research-resource-use-in">\s*Use in\s*<\/label>/);
  assert.match(source, /<StandardSelect<string>\s*id="research-resource-use-in"\s*label="Use in"/);
  assert.match(source, /\{ value: "", label: "Just save for now" \}/);
  assert.match(source, /const \[useInId, setUseInId\] = useState\(""\)/);
  assert.match(source, /runs\.length > 0 \?/);
  // It lives inside the Add panel, beside Save.
  const useIn = source.indexOf('id="research-resource-use-in"');
  assert.ok(useIn > source.indexOf('id="research-resource-import"'));
  assert.ok(useIn < source.indexOf("</form>"));
  // Semantic tokens only, and motion honours reduced-motion.
  const rule = styles.match(/\.research-res__use-in-select \{([^}]*)\}/)?.[1] ?? "";
  assert.ok(rule.length > 0);
  assert.doesNotMatch(rule, /#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
  assert.match(styles, /\.research-res__use-in-select,\s*\.research-res-use-in__run \{ transition: none; \}/);
});

test("Use in picker draws one arrow: the shared select's own (cave#7169)", () => {
  const rule = styles.match(/\.research-res__use-in-select \{([^}]*)\}/)?.[1] ?? "";
  assert.ok(rule, "the Use in select keeps its own sizing rule");
  // StandardSelect renders ph:caret-down-bold inside the trigger; a second,
  // painted caret (a leftover from the native <select>) doubles it.
  assert.doesNotMatch(rule, /background-image|appearance/);
  assert.match(source, /className="research-res__use-in-select focus-ring"/);
});

test("long run names keep their room: menu rows never shrink, the phone picker never outgrows the panel (cave#7169)", () => {
  const row = styles.match(/\.research-res-use-in__run \{([^}]*)\}/)?.[1] ?? "";
  // The list caps its height and scrolls; a shrinkable row is squeezed to its
  // 44px minimum and cuts a two-line name in half.
  assert.match(row, /flex-shrink: 0;/);
  // A wrapping column sizes its line to the widest item, so "stretch" fills
  // that line rather than the panel; on phones the actions never wrap.
  const phone = styles.slice(styles.indexOf("@container research-desk (max-width: 560px)"));
  assert.match(phone, /\.research-res__intake-actions \{\s*flex-wrap: nowrap;\s*\}/);
});

test("Save cuts a long run name short with one inline line, so its spoken name has no stray spaces (cave#7169)", () => {
  const text = styles.match(/\.research-res__save-text \{([^}]*)\}/)?.[1] ?? "";
  // Flex items get a space around each piece in the accessible name, which
  // turned “Run” into “ Run ”; one block line with an ellipsis does not.
  assert.doesNotMatch(text, /display: (inline-)?flex/);
  assert.match(text, /display: block;/);
  assert.match(text, /text-overflow: ellipsis;/);
  assert.match(text, /white-space: nowrap;/);
});
