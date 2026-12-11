import assert from "node:assert/strict";
import test from "node:test";
import type { ResearchMission } from "@opencoven/research-host/lib/research-missions";
import {
  RESEARCH_ATTENTION_GROUPS,
  filterResearchMissionsByText,
  groupResearchMissions,
  matchesResearchMissionScope,
  researchAttentionGroup,
  researchMissionScopeCounts,
} from "./research-desk-view.ts";

const mission = (
  id: string,
  status: ResearchMission["status"],
) => ({ id, status }) as ResearchMission;

const missions = [
  mission("checkpoint", "checkpoint"),
  mission("running", "running"),
  mission("failed", "failed"),
  mission("completed", "completed"),
  mission("archived", "archived"),
];

const EVERY_STATUS: ResearchMission["status"][] = [
  "queued",
  "planning",
  "running",
  "checkpoint",
  "paused",
  "completed",
  "failed",
  "cancelled",
  "archived",
];

test("every status belongs to exactly one attention group (Cave #6917)", () => {
  assert.deepEqual(
    Object.fromEntries(EVERY_STATUS.map((status) => [status, researchAttentionGroup(status)])),
    {
      queued: "running",
      planning: "running",
      running: "running",
      checkpoint: "waiting",
      paused: "waiting",
      completed: "finished",
      failed: "failed",
      cancelled: "finished",
      archived: "finished",
    },
  );
  assert.deepEqual(
    RESEARCH_ATTENTION_GROUPS.map(({ id, label }) => [id, label]),
    [
      ["running", "Running"],
      ["waiting", "Waiting on you"],
      ["failed", "Failed"],
      ["finished", "Finished"],
    ],
  );
});

test("status scopes match their attention group", () => {
  assert.equal(matchesResearchMissionScope(missions[0], "waiting"), true);
  assert.equal(matchesResearchMissionScope(missions[0], "running"), false);
  assert.equal(matchesResearchMissionScope(missions[1], "running"), true);
  assert.equal(matchesResearchMissionScope(missions[2], "failed"), true);
  assert.equal(matchesResearchMissionScope(missions[2], "waiting"), false);
  assert.equal(matchesResearchMissionScope(missions[3], "finished"), true);
  assert.equal(matchesResearchMissionScope(missions[4], "finished"), true);
  assert.equal(matchesResearchMissionScope(missions[4], "all"), true);
});

test("scope counts derive from the full mission set and the groups sum to All", () => {
  assert.deepEqual(researchMissionScopeCounts(missions), {
    all: 5,
    running: 1,
    waiting: 1,
    failed: 1,
    finished: 2,
  });
  const every = EVERY_STATUS.map((status) => mission(status, status));
  const counts = researchMissionScopeCounts(every);
  assert.equal(
    counts.running + counts.waiting + counts.failed + counts.finished,
    counts.all,
  );
  assert.deepEqual(counts, { all: 9, running: 3, waiting: 2, failed: 1, finished: 3 });
});

test("text filtering is case-insensitive across mission title and intent", () => {
  const searchable = [
    {
      ...mission("memory", "running"),
      title: "Agent memory survey",
      intent: "Compare durable context systems.",
    },
    {
      ...mission("vector", "checkpoint"),
      title: "Vector database pricing",
      intent: "Review vendor plans.",
    },
  ];

  assert.deepEqual(
    filterResearchMissionsByText(searchable, "DURABLE").map(({ id }) => id),
    ["memory"],
  );
  assert.deepEqual(
    filterResearchMissionsByText(searchable, " vector ").map(({ id }) => id),
    ["vector"],
  );
  assert.equal(filterResearchMissionsByText(searchable, "").length, 2);
});

test("groups preserve source order inside the priority order", () => {
  const groups = groupResearchMissions(missions);
  assert.deepEqual(
    groups.map((group) => [
      group.id,
      group.missions.map(({ id }) => id),
    ]),
    [
      ["needs-review", ["checkpoint", "failed"]],
      ["in-progress", ["running"]],
      ["recent", ["completed"]],
      ["archived", ["archived"]],
    ],
  );
});
