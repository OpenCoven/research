/**
 * Run names as a person reads them in a picker (cave#7169).
 *
 * A run's title is often the first line of its prompt, so it can carry
 * markdown marks ("## Deep Research Prompt: …", `USER.md`). Pickers show the
 * words, not the marks, and runs that share a name are told apart by the day
 * they started so every choice is distinct.
 */

export type RunChoiceSource = {
  id: string;
  title: string;
  createdAt?: string;
  updatedAt?: string;
};

export type RunChoice = { id: string; label: string };

const UNTITLED = "Untitled run";

export function cleanRunName(title: string): string {
  const words = title
    .replace(/^\s*#{1,6}(?:\s+|$)/, "")
    .replace(/`/g, "")
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return words || UNTITLED;
}

function startedOn(mission: RunChoiceSource): string | null {
  for (const value of [mission.createdAt, mission.updatedAt]) {
    if (!value) continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    }
  }
  return null;
}

export function runChoices(missions: readonly RunChoiceSource[]): RunChoice[] {
  const names = missions.map((mission) => cleanRunName(mission.title));
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);

  // What tells two same-named runs apart leads the label, so a long name cut
  // short at the end of a picker, a button or a menu row still says which run
  // it is.
  const seen = new Map<string, number>();
  return missions.map((mission, index) => {
    const name = names[index]!;
    const day = (counts.get(name) ?? 0) > 1 ? startedOn(mission) : null;
    const key = day ? `${day}\u0000${name}` : name;
    const repeat = (seen.get(key) ?? 0) + 1;
    seen.set(key, repeat);
    const tag = [day, repeat > 1 ? `(${repeat})` : null].filter(Boolean).join(" ");
    return { id: mission.id, label: tag ? `${tag} · ${name}` : name };
  });
}
