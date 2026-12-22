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

/** `*emphasis*`, `**strong**`, `_emphasis_`, `__strong__` and `~~struck~~`,
 *  only where the marks sit outside a word: `snake_case`, `2*3*4` and
 *  `__init__.py` keep every character. */
const EMPHASIS = [
  /(?<![\p{L}\p{N}*])(\*{1,3})(?=[^\s*])(.*?[^\s*])\1(?![\p{L}\p{N}*])/gu,
  /(?<![\p{L}\p{N}_])(_{1,3})(?=[^\s_])(.*?[^\s_])\1(?![\p{L}\p{N}_]|\.[\p{L}\p{N}])/gu,
  /(~~)(?=\S)(.*?\S)\1/gu,
];

/** A link or image: its text, then a target that may hold one level of
 *  brackets. A title cut short can end inside the target. */
const LINK = /!?\[([^\]]+)\]\((?:[^()]|\([^()]*\))*(?:\)|$)/g;

export function cleanRunName(title: string): string {
  // Text in backticks is literal, so set it aside while the marks come off.
  const code: string[] = [];
  let words = title
    .replace(/[\uE000\uE001]/g, "")
    .replace(/(`+)([^`]+)\1/g, (_match, _ticks: string, text: string) => `\uE000${code.push(text) - 1}\uE001`)
    .replace(/`/g, "")
    // Quote, heading and bullet marks lead a line, and can lead each other.
    .replace(/^\s*(?:>\s*|#{1,6}(?:\s+|$)|[-*+]\s+)*/, "")
    .replace(LINK, "$1");
  for (const marks of EMPHASIS) {
    // Marks nest (**bold with *more* inside**), so repeat until none are left.
    for (let before = ""; before !== words;) {
      before = words;
      words = words.replace(marks, "$2");
    }
  }
  words = words
    // A first line cut short leaves an opening mark with no partner.
    .replace(/^(?:\*{2,3}|__)(?=\S)/, "")
    .replace(/\uE000(\d+)\uE001/g, (_match, index: string) => code[Number(index)] ?? "")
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

/** Oldest first, then by id: an order no re-sort or later activity changes. */
function byStart(a: RunChoiceSource, b: RunChoiceSource): number {
  const start = (mission: RunChoiceSource) => {
    const time = mission.createdAt ? Date.parse(mission.createdAt) : Number.NaN;
    return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
  };
  const [first, second] = [start(a), start(b)];
  if (first !== second) return first < second ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function runChoices(missions: readonly RunChoiceSource[]): RunChoice[] {
  const names = new Map(missions.map((mission) => [mission.id, cleanRunName(mission.title)]));
  const counts = new Map<string, number>();
  for (const name of names.values()) counts.set(name, (counts.get(name) ?? 0) + 1);

  // What tells two same-named runs apart leads the label, so a long name cut
  // short at the end of a picker, a button or a menu row still says which run
  // it is. Runs from the same day are numbered in the order they started, not
  // the order they are listed, so a label stays put when the list re-sorts or
  // a newer run joins (cave#7174).
  const seen = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const mission of [...missions].sort(byStart)) {
    const name = names.get(mission.id)!;
    const day = (counts.get(name) ?? 0) > 1 ? startedOn(mission) : null;
    const key = day ? `${day}\u0000${name}` : name;
    const repeat = (seen.get(key) ?? 0) + 1;
    seen.set(key, repeat);
    const tag = [day, repeat > 1 ? `(${repeat})` : null].filter(Boolean).join(" ");
    labels.set(mission.id, tag ? `${tag} · ${name}` : name);
  }
  return missions.map((mission) => ({ id: mission.id, label: labels.get(mission.id)! }));
}
