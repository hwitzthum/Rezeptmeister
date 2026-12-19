import type { Wunsch, WunschEingabe, WunschStatus } from "./schema";

/**
 * Wünsche der Nutzerinnen als GitHub-Issues. Nur serverseitig verwenden:
 * der Token darf nie in den Browser gelangen.
 *
 * Das Repo ist öffentlich. Ins Issue kommt deshalb nur, was im Formular steht,
 * dazu Gerätetyp und App-Version — nie Name, E-Mail oder Benutzer-ID.
 */
const ISSUES_URL =
  "https://api.github.com/repos/hwitzthum/Rezeptmeister/issues";

/**
 * Einziges Label. Bewusst neutral: die Factory startet nur bei `ready`
 * (.github/workflows/factory-ready.yml), und das setzt ein Mensch.
 */
const LABEL = "wunsch";

const PRAEFIX = { wunsch: "Wunsch: ", problem: "Problem: " } as const;
const ZERO_WIDTH_SPACE = "\u{200b}";

export interface GitHubIssue {
  number: number;
  title: string;
  state: string;
  state_reason?: string | null;
  created_at: string;
  pull_request?: unknown;
}

export function issuesToken(): string | undefined {
  return process.env.GITHUB_ISSUES_TOKEN?.trim() || undefined;
}

/**
 * Macht aus Nutzertext reinen Text: keine Bilder, kein HTML, keine Links mit
 * verdecktem Ziel (ausgeschriebene URLs bleiben anklickbar). Vor allem
 * keine unsichtbaren Kommentare, die beim Lesen des Issues nicht auffallen,
 * ein Coding-Agent aber mitliest. `@name` und `#12` verlieren ihre Wirkung,
 * damit niemand benachrichtigt und kein fremdes Issue verknüpft wird.
 */
export function alsReinerText(text: string): string {
  return text
    .replace(/[\\`*_[\]<&~]/g, "\\$&")
    .replace(/[@#]/g, `$&${ZERO_WIDTH_SPACE}`);
}

/** Grober Gerätetyp. iPads geben sich im User-Agent als Mac aus. */
export function geraetAus(userAgent: string | null): string {
  if (!userAgent) return "unbekannt";
  if (/iPhone/.test(userAgent)) return "iPhone";
  if (/Android/.test(userAgent)) return "Android";
  if (/iPad|Macintosh/.test(userAgent)) return "iPad oder Mac";
  if (/Windows/.test(userAgent)) return "Windows";
  return "unbekannt";
}

export function baueIssue(eingabe: WunschEingabe, userAgent: string | null) {
  const version = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "lokal";
  return {
    title: PRAEFIX[eingabe.art] + eingabe.titel.replace(/\s+/g, " "),
    body: [
      alsReinerText(eingabe.text),
      "",
      "---",
      `Über die App gemeldet. Gerät: ${geraetAus(userAgent)}, App-Version: ${version}`,
    ].join("\n"),
    labels: [LABEL],
  };
}

function statusAus(issue: GitHubIssue): WunschStatus {
  if (issue.state !== "closed") return "offen";
  return issue.state_reason === "not_planned" ||
    issue.state_reason === "duplicate"
    ? "nicht_geplant"
    : "umgesetzt";
}

export function alsWunsch(issue: GitHubIssue): Wunsch {
  const art = issue.title.startsWith(PRAEFIX.problem) ? "problem" : "wunsch";
  return {
    nummer: issue.number,
    art,
    titel: issue.title.startsWith(PRAEFIX[art])
      ? issue.title.slice(PRAEFIX[art].length)
      : issue.title,
    status: statusAus(issue),
    erstelltAm: issue.created_at,
  };
}

async function github(url: string, token: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "rezeptmeister",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`GitHub antwortet mit HTTP ${res.status}`);
  return res.json();
}

export async function erstelleWunsch(
  token: string,
  eingabe: WunschEingabe,
  userAgent: string | null,
): Promise<Wunsch> {
  const issue = (await github(ISSUES_URL, token, {
    method: "POST",
    body: JSON.stringify(baueIssue(eingabe, userAgent)),
  })) as GitHubIssue;
  return alsWunsch(issue);
}

/** Die 100 neusten Wünsche, neuste zuerst. */
export async function ladeWuensche(token: string): Promise<Wunsch[]> {
  const issues = (await github(
    `${ISSUES_URL}?labels=${LABEL}&state=all&per_page=100`,
    token,
  )) as GitHubIssue[];
  // Die Issues-API liefert Pull Requests mit.
  return issues.filter((issue) => !issue.pull_request).map(alsWunsch);
}
