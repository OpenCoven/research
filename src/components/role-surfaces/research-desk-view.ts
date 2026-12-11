import type { ResearchMission } from "@opencoven/research-host/lib/research-missions";

/**
 * The one attention classifier (Cave #6917). Every run belongs to exactly one
 * group, so the groups always add up to All. The Desk's scope chips, the review
 * pill, the runs-rail banner and the running count the room header shows all
 * read these groups and use these words.
 */
export type ResearchAttentionGroupId =
  | "running"
  | "waiting"
  | "failed"
  | "finished";

export const RESEARCH_ATTENTION_GROUPS: ReadonlyArray<{
  id: ResearchAttentionGroupId;
  label: string;
}> = [
  { id: "running", label: "Running" },
  { id: "waiting", label: "Waiting on you" },
  { id: "failed", label: "Failed" },
  { id: "finished", label: "Finished" },
];

export function researchAttentionGroup(
  status: ResearchMission["status"],
): ResearchAttentionGroupId {
  switch (status) {
    case "queued":
    case "planning":
    case "running":
      return "running";
    case "checkpoint":
    case "paused":
      return "waiting";
    case "failed":
      return "failed";
    case "completed":
    case "cancelled":
    // An archived run is settled; the rail still files it under Archived.
    case "archived":
      return "finished";
    default: {
      // A new status must be classified here; the host parser rejects
      // unknown ones, so this branch is a compile-time guard only.
      const unclassified: never = status;
      return unclassified;
    }
  }
}

export type ResearchMissionScope = "all" | ResearchAttentionGroupId;

export type ResearchMissionGroupId =
  | "needs-review"
  | "in-progress"
  | "recent"
  | "archived";

export type ResearchMissionGroup = {
  id: ResearchMissionGroupId;
  label: string;
  missions: ResearchMission[];
};

export function filterResearchMissionsByText(
  missions: ResearchMission[],
  filter = "",
): ResearchMission[] {
  const query = filter.trim().toLowerCase();
  if (!query) return missions;
  return missions.filter((mission) =>
    `${mission.title} ${mission.intent}`.toLowerCase().includes(query));
}

export function matchesResearchMissionScope(
  mission: Pick<ResearchMission, "status">,
  scope: ResearchMissionScope,
): boolean {
  return scope === "all" || researchAttentionGroup(mission.status) === scope;
}

export function researchMissionScopeCounts(
  missions: readonly Pick<ResearchMission, "status">[],
): Record<ResearchMissionScope, number> {
  const counts: Record<ResearchMissionScope, number> = {
    all: missions.length,
    running: 0,
    waiting: 0,
    failed: 0,
    finished: 0,
  };
  for (const mission of missions) counts[researchAttentionGroup(mission.status)] += 1;
  return counts;
}

export function groupResearchMissions(
  missions: ResearchMission[],
): ResearchMissionGroup[] {
  // Rail sections are ordered by priority: runs waiting on you or failed come
  // first, then the ones still running.
  const review = missions.filter((mission) =>
    matchesResearchMissionScope(mission, "waiting")
    || matchesResearchMissionScope(mission, "failed"));
  const progress = missions.filter((mission) =>
    matchesResearchMissionScope(mission, "running"));
  const archived = missions.filter((mission) =>
    mission.status === "archived");
  const assignedIds = new Set(
    [...review, ...progress, ...archived].map(({ id }) => id),
  );
  const recent = missions.filter((mission) => !assignedIds.has(mission.id));

  const groups: ResearchMissionGroup[] = [
    { id: "needs-review", label: "Needs review", missions: review },
    { id: "in-progress", label: "In progress", missions: progress },
    { id: "recent", label: "Recent", missions: recent },
    { id: "archived", label: "Archived", missions: archived },
  ];

  return groups.filter((group) => group.missions.length > 0);
}
