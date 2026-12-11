import type { PlanData, PlanPhase } from "./plan";
import { planStatus } from "./plan";
import type { View } from "./view";

// The text of the post that takes a report to the team's chat, beside its picture: which
// plan and phase, the phase's status, the report's goal, the plan's next phase, and the
// link to the page opened on the phase. Made from the view and its plan alone, so the
// same report gives the same words; a person reads it and posts it. Markdown, short:
//
//   **Installation · phase 1: in review**
//   Which services phase 1 builds, and which of them calls which.
//   Next: phase 2a, Back it up, and bring it back.
//   https://example.com/progress#installation-1

export interface PostOptions {
  /** The page opened on the phase; left out when there is none yet. */
  link?: string;
}

const sentence = (s: string): string => {
  const t = s.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

/** The phase that comes after the report's, in the plan's order, and is not done yet. */
export function nextPhase(plan: PlanData, phase: string): PlanPhase | undefined {
  const at = plan.phases.findIndex((p) => p.id === phase);
  return at < 0 ? undefined : plan.phases.slice(at + 1).find((p) => p.status !== "done");
}

export function postText(view: View, plan: PlanData | undefined, o: PostOptions = {}): string {
  const lines: string[] = [];
  if (view.plan) {
    const name = plan?.title ?? view.plan.id.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
    const status = view.status ? planStatus(view.status, `view ${view.id}: status`) : undefined;
    lines.push(`**${name} · phase ${view.plan.phase}${status ? `: ${status}` : ""}**`);
  } else {
    lines.push(`**${view.frame.title}**`);
  }
  lines.push(sentence(view.goal));
  if (view.plan && plan) {
    const next = nextPhase(plan, view.plan.phase);
    lines.push(next ? sentence(`Next: phase ${next.id}${next.name ? `, ${next.name}` : ""}`) : "That was the plan's last phase.");
  }
  if (o.link) lines.push(o.link);
  return `${lines.join("\n")}\n`;
}
