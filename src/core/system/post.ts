import { type SiteData } from "./site";

// The post that brings a report to the team's chat (docs/system-site.md): one or two
// sentences saying the phase, its status and what it built, and a link that opens the
// page on the phase. It says nothing of what comes next. Two images go with it, the
// teaser card and the full picture; they are the pictures' to draw. A person posts it.

export interface Post {
  /** The sentences, plain. */
  text: string;
  /** Where the link opens the page: the page's address, then `#<plan>-<phase>`. */
  url: string;
  /** The link's own words, for a chat that lets a link carry a text: a raw link wraps badly on a phone. */
  label: string;
  /** The text and the link as Markdown, ready to paste. */
  markdown: string;
}

const PHRASE: Record<string, string> = {
  done: "is done",
  "in review": "is in review",
  "in progress": "is in progress",
  "not started": "has not started",
};

/** "in-review", "In review" and "in review" are one status. */
const normal = (status: string): string => status.trim().toLowerCase().replace(/[-_]+/g, " ");

/** The post on a report; `page` is the address the site is published at. */
export function postOf(data: SiteData, reportId: string, page: string): Post {
  const report = data.reports.find((r) => r.id === reportId);
  if (!report) throw new Error(`no report "${reportId}". Reports: ${data.reports.map((r) => r.id).join(", ") || "none"}`);
  const plan = data.plans.find((p) => p.id === report.plan);
  const phase = plan?.phases.find((p) => p.id === report.phase);
  if (!plan || !phase) throw new Error(`report "${reportId}" names a phase the site does not have`);
  const status = normal(report.status ?? phase.status);
  const phrase = PHRASE[status] ?? `is ${status}`;
  const built = report.built ? ` ${report.built}` : "";
  const text = `${plan.title}, phase ${phase.id} ${phrase}.${built}`;
  const url = `${page.replace(/#.*$/, "")}#${report.id}`;
  const label = `Open phase ${phase.id}`;
  return { text, url, label, markdown: `${text}\n\n[${label}](${url})\n` };
}
