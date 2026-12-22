import { Document, parse } from "yaml";
import { SystemModelError } from "../../../src/core/system/model";
import { type ExtractedElement, type ExtractedRelation, type ExtractedState, type Extraction, ID } from "./fragment";

// The cloudflare extractor: the checks a Cloudflare zone runs on every request,
// read from a reading of Cloudflare's API. `npm run system -- fetch` takes the
// reading and keeps it under .shchn/, where it is a source like a committed file:
// a pinned picture reads it as its commit has it, and a rule changed in the
// dashboard shows as a change to that file. This file is pure: the API's answers
// in, the reading out; the reading in, the fragment out. The tests feed it
// fixtures; systemExtract.ts does the asking.
//
// The reading keeps an allow-list (readingFromApi): each rule's id, name, action
// and whether it is enabled; its ruleset's version and day; the name of a managed
// ruleset a rule runs; how many headers a transform sets; an IP access rule's
// mode and the kind of thing it names. Never a rule's expression, a rate limit's
// numbers, an address, a header's name or value, or a note someone typed: a
// picture has no use for them, and a header set on the way to the origin is often
// a secret.
//
// Cloudflare runs the phases of its Ruleset Engine in a fixed order: custom rules,
// then rate limiting, then the managed rules, and a request one of them stops
// reaches no later phase. Each phase the zone uses is a check inside the zone, with
// a call to the next. IP access rules are evaluated outside that order, so they are
// a check with no call. A request header transform is not a check (it adds headers
// on the way to the origin) and is written only when `checks` names it. With
// `rules: true` each rule is an element too, `part_of` its check, with the link to
// its own page in the dashboard, so that a picture of one check can draw its rules;
// and each enabled rule calls the next in its ruleset's order, the last of a phase
// the first of the next phase's, as a request meets them. A disabled rule is in no call.

export type CheckKey = "custom" | "ratelimit" | "managed" | "access" | "transform";

export interface CloudflareSettings {
  /** The reading `fetch` writes and this extractor reads, relative to the project's root. */
  file: string;
  /** The zone's element id. */
  id?: string;
  /** An element id per check, when the model names them already. */
  ids?: Partial<Record<CheckKey, string>>;
  /** The checks to write, in any order; the default leaves the transform out. */
  checks?: CheckKey[];
  /** Each rule as an element of its own, part_of its check. */
  rules?: boolean;
}

export const CHECK_KEYS: readonly CheckKey[] = ["custom", "ratelimit", "managed", "access", "transform"];
const DEFAULT_CHECKS: readonly CheckKey[] = ["custom", "ratelimit", "managed", "access"];

/** The phases this extractor reads, in the order Cloudflare runs them. */
export const PHASES: ReadonlyArray<{ key: CheckKey; phase: string; title: string; page: string; rule?: string; check: boolean }> = [
  { key: "custom", phase: "http_request_firewall_custom", title: "Custom rules", page: "security/security-rules", rule: "security/security-rules/custom-rules/", check: true },
  { key: "ratelimit", phase: "http_ratelimit", title: "Rate limit", page: "security/security-rules", rule: "security/security-rules/rate-limiting-rules/", check: true },
  { key: "managed", phase: "http_request_firewall_managed", title: "Managed rules", page: "security/security-rules", check: true },
  { key: "transform", phase: "http_request_late_transform", title: "Request header transforms", page: "rules/overview", check: false },
];

/** Where the dashboard lists the zone's IP access rules: the security settings, filtered to web application exploits. */
const ACCESS_PAGE = "security/settings%3Ftabs%3Dweb-application-exploits";

/** What a rule's action, or an access rule's mode, does to a request, as a check's `does` says it. */
const DOES: Record<string, string> = {
  block: "blocks",
  managed_challenge: "challenges",
  challenge: "challenges",
  js_challenge: "challenges",
  log: "logs",
  skip: "skips",
  whitelist: "allows",
};

const TARGETS: Record<string, string> = { ip: "an address", ip6: "an address", ip_range: "a range of addresses", asn: "a network (ASN)", country: "a country" };
const MODES: Record<string, string> = { block: "Block", challenge: "Challenge", js_challenge: "Challenge", managed_challenge: "Challenge", whitelist: "Allow" };

// ---------- the reading ----------

export interface CloudflareRule {
  id: string;
  name: string;
  action: string;
  enabled: boolean;
  /** For a rule that runs a managed ruleset: that ruleset's name. */
  runs?: string;
  /** For a transform: how many headers it sets. */
  headers?: number;
}

export interface CloudflarePhase {
  phase: string;
  version: string;
  /** The day the ruleset last changed. */
  updated: string;
  rules: CloudflareRule[];
}

export interface CloudflareAccessRule {
  id: string;
  mode: string;
  /** The kind of thing the rule names (ip, ip_range, asn, country), never the thing. */
  target: string;
}

export interface CloudflareReading {
  /** The zone, by the name Cloudflare gives it. */
  zone: string;
  /** Cloudflare's status of the zone: "active" while it answers for the domain. */
  status: string;
  /** The day it was read. */
  read: string;
  phases: CloudflarePhase[];
  /** Phases the zone has no ruleset for. */
  absent: string[];
  /** What the token could not read, and why: never taken for absent. */
  unread: Array<{ what: string; why: string }>;
  /** The zone's IP access rules; left out when they could not be read. */
  access?: CloudflareAccessRule[];
}

/** One answer of Cloudflare's API: its HTTP status and its JSON. */
export interface ApiAnswer {
  status: number;
  body: unknown;
}

export interface ApiAnswers {
  zone: { name: string; status: string };
  /** Each phase's entry point ruleset, by phase. */
  entrypoints: Record<string, ApiAnswer>;
  /** The zone's rulesets, for the names of the managed rulesets a rule runs. */
  rulesets?: ApiAnswer;
  /** The pages of the zone's IP access rules. */
  access?: ApiAnswer[];
}

const isDict = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** Why an answer was refused, in Cloudflare's own words, never anything that was sent. */
function why(answer: ApiAnswer): string {
  const errors = isDict(answer.body) && Array.isArray(answer.body.errors) ? answer.body.errors : [];
  const messages = errors.map((e) => (isDict(e) ? `${str(e.code)} ${str(e.message)}`.trim() : "")).filter(Boolean);
  return [`HTTP ${answer.status}`, ...messages].join(": ");
}

/** The answers, cut down to the allow-list above. */
export function readingFromApi(api: ApiAnswers, read: string): CloudflareReading {
  const names = new Map<string, string>();
  if (api.rulesets?.status === 200 && isDict(api.rulesets.body) && Array.isArray(api.rulesets.body.result)) {
    for (const r of api.rulesets.body.result) if (isDict(r) && str(r.id) && str(r.name)) names.set(str(r.id), str(r.name));
  }

  const phases: CloudflarePhase[] = [];
  const absent: string[] = [];
  const unread: Array<{ what: string; why: string }> = [];
  for (const { phase } of PHASES) {
    const answer = api.entrypoints[phase];
    if (!answer) continue;
    if (answer.status === 404) {
      absent.push(phase);
      continue;
    }
    const result = isDict(answer.body) ? answer.body.result : undefined;
    if (answer.status !== 200 || !isDict(result)) {
      unread.push({ what: phase, why: why(answer) });
      continue;
    }
    const rules = (Array.isArray(result.rules) ? result.rules : []).filter(isDict).map((r): CloudflareRule => {
      const action = str(r.action);
      const params = isDict(r.action_parameters) ? r.action_parameters : {};
      const ruleset = str(params.id);
      return {
        id: str(r.id),
        name: str(r.description),
        action,
        enabled: r.enabled !== false,
        ...(action === "execute" && ruleset ? { runs: names.get(ruleset) ?? ruleset } : {}),
        ...(action === "rewrite" && isDict(params.headers) ? { headers: Object.keys(params.headers).length } : {}),
      };
    });
    phases.push({ phase, version: str(result.version), updated: str(result.last_updated).slice(0, 10), rules });
  }

  let access: CloudflareAccessRule[] | undefined;
  if (api.access) {
    const refused = api.access.find((page) => page.status !== 200 || !isDict(page.body) || !Array.isArray(page.body.result));
    if (refused) unread.push({ what: "ip access rules", why: why(refused) });
    else {
      access = api.access.flatMap((page) => ((page.body as Record<string, unknown>).result as unknown[]).filter(isDict)).map((r) => ({
        id: str(r.id),
        mode: str(r.mode),
        target: isDict(r.configuration) ? str(r.configuration.target) : "",
      }));
    }
  }

  return { zone: api.zone.name, status: api.zone.status, read, phases, absent, unread, ...(access ? { access } : {}) };
}

/** The reading as the file `fetch` writes. */
export function readingYaml(reading: CloudflareReading): string {
  const doc = new Document(reading);
  doc.commentBefore = [
    " Fetched by `npm run system -- fetch` in shchn from Cloudflare's API: what its cloudflare extractor",
    " reads, and nothing more. No expression, rate limit, address, header or note is kept. Do not edit it",
    " by hand: fetch again to read it afresh.",
  ].join("\n");
  return doc.toString({ lineWidth: 0 });
}

/** A reading file, checked for the shape this extractor needs. */
export function parseReading(text: string, file: string): CloudflareReading {
  const d = parse(text) as unknown;
  const fail = (what: string): never => {
    throw new SystemModelError(`${file}: ${what}. Fetch it again: npm run system -- fetch <project> cloudflare`);
  };
  if (!isDict(d)) return fail("expected a reading of Cloudflare's API");
  for (const key of ["zone", "status", "read"]) if (typeof d[key] !== "string") fail(`${key}: expected text`);
  if (!Array.isArray(d.phases) || !Array.isArray(d.absent) || !Array.isArray(d.unread)) fail("expected phases, absent and unread");
  const phases = (d.phases as unknown[]).map((p, i): CloudflarePhase => {
    if (!isDict(p) || !Array.isArray(p.rules)) return fail(`phases[${i}]: expected a phase and its rules`);
    return {
      phase: str(p.phase),
      version: str(p.version),
      updated: str(p.updated),
      rules: p.rules.map((r, j): CloudflareRule => {
        if (!isDict(r) || typeof r.id !== "string") return fail(`phases[${i}].rules[${j}]: expected a rule with an id`);
        return {
          id: r.id,
          name: str(r.name),
          action: str(r.action),
          enabled: r.enabled !== false,
          ...(r.runs === undefined ? {} : { runs: str(r.runs) }),
          ...(typeof r.headers === "number" ? { headers: r.headers } : {}),
        };
      }),
    };
  });
  const access = Array.isArray(d.access) ? d.access.filter(isDict).map((r) => ({ id: str(r.id), mode: str(r.mode), target: str(r.target) })) : undefined;
  return {
    zone: d.zone as string,
    status: d.status as string,
    read: d.read as string,
    phases,
    absent: (d.absent as unknown[]).map(str),
    unread: (d.unread as unknown[]).filter(isDict).map((u) => ({ what: str(u.what), why: str(u.why) })),
    ...(access ? { access } : {}),
  };
}

// ---------- the fragment ----------

/** A rule's name as a picture's title: Cloudflare's names are often lower case. */
function titleOf(name: string, id: string): string {
  const t = name.trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : `Rule ${id.slice(0, 8)}`;
}

const unique = (xs: string[]): string[] => [...new Set(xs)];

export function cloudflareFragment(reading: CloudflareReading, settings: CloudflareSettings): Extraction {
  const { file } = settings;
  const zoneId = settings.id ?? "cloudflare";
  if (!ID.test(zoneId)) throw new SystemModelError(`cloudflare: id: "${zoneId}" is not an id of the model`);
  for (const [key, id] of Object.entries(settings.ids ?? {})) {
    if (!CHECK_KEYS.includes(key as CheckKey)) throw new SystemModelError(`cloudflare: ids.${key}: not a check. Checks: ${CHECK_KEYS.join(", ")}`);
    if (typeof id !== "string" || !ID.test(id)) throw new SystemModelError(`cloudflare: ids.${key}: "${id}" is not an id of the model`);
  }
  const wanted = new Set(settings.checks ?? DEFAULT_CHECKS);
  const idOf = (key: CheckKey): string => settings.ids?.[key] ?? `${zoneId}-${key}`;
  const base = `https://dash.cloudflare.com/?to=/:account/${reading.zone}/`;
  const src = (what: string): string => `${file}: ${what}`;
  const active = reading.status === "active";
  const stateOf = (enabled: boolean): string => (active && enabled ? "live" : "deployed");

  const elements: ExtractedElement[] = [];
  const relations: ExtractedRelation[] = [];
  const states: ExtractedState[] = [];
  const notes: string[] = [];
  if (!active) notes.push(`${reading.zone}: the zone's status is "${reading.status}", not active: no check is said to be live`);

  elements.push({ id: zoneId, kind: "zone", type: "owner", tech: "cloudflare", title: "Cloudflare", home: base, source: src(reading.zone) });

  const chain: Array<{ id: string; phase: string; rules: string[] }> = [];
  for (const p of PHASES) {
    if (!wanted.has(p.key)) continue;
    const refused = reading.unread.find((u) => u.what === p.phase);
    if (refused) {
      notes.push(`${p.title}: not read (${refused.why}), so left out rather than said to be absent`);
      continue;
    }
    const phase = reading.phases.find((x) => x.phase === p.phase);
    if (!phase || phase.rules.length === 0) {
      const runsAnyway = p.key === "managed" ? "; a managed ruleset that runs with no rule in the zone is not seen here" : "";
      notes.push(`${p.title}: the zone has ${phase ? "an empty" : "no"} ${p.phase} ruleset${runsAnyway}`);
      continue;
    }
    const id = idOf(p.key);
    const enabled = phase.rules.filter((r) => r.enabled);
    const does = unique(enabled.map((r) => DOES[r.action]).filter((d): d is string => Boolean(d)));
    const executes = unique(enabled.map((r) => r.runs).filter((r): r is string => Boolean(r)));
    elements.push({
      id,
      kind: "service",
      in: zoneId,
      ...(p.check ? { role: "check" } : {}),
      ...(does.length > 0 ? { does } : {}),
      ...(executes.length > 0 ? { executes } : {}),
      title: p.title,
      rules: phase.rules.length,
      home: base + p.page,
      ...(enabled.length === 0 ? { off: true } : {}),
      source: src(p.phase),
    });
    const proof = `Cloudflare's API: the ${p.phase} ruleset, version ${phase.version} of ${phase.updated}, ${enabled.length} of ${phase.rules.length} rules enabled; read ${reading.read}`;
    states.push({ of: id, is: stateOf(enabled.length > 0), proof });
    const link = { id, phase: p.phase, rules: [] as string[] };
    if (p.check) chain.push(link);

    if (!settings.rules) continue;
    for (const r of phase.rules) {
      const rid = `${id}-${r.id.slice(0, 8)}`;
      const verb = DOES[r.action];
      elements.push({
        id: rid,
        kind: "service",
        in: zoneId,
        part_of: id,
        ...(p.check ? { role: "check" } : {}),
        ...(verb ? { does: [verb] } : {}),
        ...(r.runs ? { executes: [r.runs] } : {}),
        title: titleOf(r.name, r.id),
        ...(p.rule ? { home: base + p.rule + r.id } : {}),
        ...(r.enabled ? {} : { off: true }),
        source: src(`${p.phase}.${r.id}`),
      });
      states.push({ of: rid, is: stateOf(r.enabled), proof: `Cloudflare's API: rule ${r.id} of the ${p.phase} ruleset, version ${phase.version}, ${r.enabled ? "enabled" : "disabled"}; read ${reading.read}` });
      if (r.enabled) link.rules.push(rid);
    }
  }
  for (const [i, next] of chain.entries()) {
    const before = chain[i - 1];
    if (before) relations.push({ from: before.id, to: next.id, kind: "calls", source: src(`${before.phase}, then ${next.phase}: the order Cloudflare runs its phases in`) });
  }
  // Rule by rule, as a request meets them: in each ruleset's order, then on into the next phase that has one
  let last: { rule: string; phase: string } | undefined;
  for (const link of chain) {
    for (const [j, rule] of link.rules.entries()) {
      const previous = j > 0 ? link.rules[j - 1] : last?.rule;
      if (previous) {
        const how = j > 0 ? `${link.phase}: the ruleset's order` : `${last?.phase}, then ${link.phase}: the order Cloudflare runs its phases in`;
        relations.push({ from: previous, to: rule, kind: "calls", source: src(how) });
      }
    }
    const end = link.rules[link.rules.length - 1];
    if (end) last = { rule: end, phase: link.phase };
  }

  if (wanted.has("access")) {
    const refused = reading.unread.find((u) => u.what === "ip access rules");
    if (refused) notes.push(`IP access rules: not read (${refused.why}), so left out rather than said to be absent`);
    else if (!reading.access || reading.access.length === 0) notes.push("IP access rules: the zone has none");
    else {
      const id = idOf("access");
      const does = unique(reading.access.map((r) => DOES[r.mode]).filter((d): d is string => Boolean(d)));
      elements.push({
        id,
        kind: "service",
        in: zoneId,
        role: "check",
        ...(does.length > 0 ? { does } : {}),
        title: "IP access rules",
        rules: reading.access.length,
        home: base + ACCESS_PAGE,
        source: src("ip access rules"),
      });
      states.push({ of: id, is: stateOf(true), proof: `Cloudflare's API: ${reading.access.length} IP access rules; read ${reading.read}` });
      notes.push("IP access rules: Cloudflare evaluates them outside its phase order, so no call is written to or from them");
      if (settings.rules) {
        for (const r of reading.access) {
          const rid = `${id}-${r.id.slice(0, 8)}`;
          const verb = DOES[r.mode];
          elements.push({
            id: rid,
            kind: "service",
            in: zoneId,
            part_of: id,
            role: "check",
            ...(verb ? { does: [verb] } : {}),
            title: `${MODES[r.mode] ?? titleOf(r.mode, r.id)} ${TARGETS[r.target] ?? r.target}`.trim(),
            source: src(`ip access rules.${r.id}`),
          });
          states.push({ of: rid, is: stateOf(true), proof: `Cloudflare's API: IP access rule ${r.id}; read ${reading.read}` });
        }
      }
    }
  }

  return { fragment: { writer: "cloudflare", read: [file], elements, relations, states }, notes };
}
