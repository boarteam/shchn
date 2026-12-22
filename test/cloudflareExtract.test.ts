import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadModel, parseFragment } from "../src/core/system/model";
import { type ApiAnswers, cloudflareFragment, parseReading, readingFromApi, readingYaml } from "../tools/lib/extract/cloudflare";
import { fragmentYaml } from "../tools/lib/extract/fragment";

// The cloudflare extractor on the invented Shop's zone, shop.example: what its API
// answered, in test/fixtures/system/cloudflare-api.json. No network.

const answers = (): ApiAnswers => JSON.parse(readFileSync(new URL("fixtures/system/cloudflare-api.json", import.meta.url), "utf8")) as ApiAnswers;
const FILE = ".shchn/sources/cloudflare.yaml";
const reading = readingFromApi(answers(), "2026-12-22");

describe("the reading of Cloudflare's API", () => {
  it("keeps no expression, rate limit, address, header or note", () => {
    const text = readingYaml(reading);
    for (const kept of ["ip.src", "203.0.113", "198.51.100", "64500", "64501", "/signup", "/search", "47", "X-Shop-Origin-Token", "s3cr3t", "scanner from"]) {
      expect(text).not.toContain(kept);
    }
  });

  it("keeps each rule's id, name, action and whether it is enabled, and its ruleset's version and day", () => {
    const custom = reading.phases.find((p) => p.phase === "http_request_firewall_custom");
    expect(custom).toMatchObject({ version: "7", updated: "2026-11-02" });
    expect(custom?.rules).toEqual([
      { id: "a1b2c3d4e5f60718293a4b5c6d7e8f90", name: "block known scrapers", action: "block", enabled: true },
      { id: "b2c3d4e5f60718293a4b5c6d7e8f90a1", name: "challenge sign-ups from hosting networks", action: "managed_challenge", enabled: true },
      { id: "c3d4e5f60718293a4b5c6d7e8f90a1b2", name: "", action: "block", enabled: false },
    ]);
  });

  it("counts a transform's headers and keeps an access rule's mode and the kind of thing it names", () => {
    expect(reading.phases.find((p) => p.phase === "http_request_late_transform")?.rules[0]).toMatchObject({ action: "rewrite", headers: 1 });
    expect(reading.access).toEqual([
      { id: "f60718293a4b5c6d7e8f90a1b2c3d4e5", mode: "block", target: "ip" },
      { id: "0718293a4b5c6d7e8f90a1b2c3d4e5f6", mode: "managed_challenge", target: "asn" },
    ]);
  });

  it("tells a phase the zone has no ruleset for from one the token could not read", () => {
    expect(reading.absent).toEqual(["http_request_firewall_managed"]);
    const api = answers();
    api.entrypoints.http_ratelimit = { status: 403, body: { success: false, errors: [{ code: 10000, message: "Authentication error" }] } };
    const refused = readingFromApi(api, "2026-12-22");
    expect(refused.phases.map((p) => p.phase)).not.toContain("http_ratelimit");
    expect(refused.absent).not.toContain("http_ratelimit");
    expect(refused.unread).toEqual([{ what: "http_ratelimit", why: "HTTP 403: 10000 Authentication error" }]);
  });

  it("names the managed ruleset a rule runs", () => {
    const api = answers();
    api.entrypoints.http_request_firewall_managed = {
      status: 200,
      body: { result: { version: "1", last_updated: "2026-01-05T00:00:00Z", rules: [{ id: "9a8b7c6d5e4f30211203f4e5d6c7b8a9", action: "execute", action_parameters: { id: "77825d0000000000000000000000f4ee" }, expression: "true", enabled: true }] } },
    };
    expect(readingFromApi(api, "2026-12-22").phases.find((p) => p.phase === "http_request_firewall_managed")?.rules[0]?.runs).toBe("Cloudflare Managed Free Ruleset");
  });

  it("reads back what it wrote", () => {
    expect(parseReading(readingYaml(reading), FILE)).toEqual(reading);
  });
});

describe("the cloudflare extractor", () => {
  const { fragment, notes } = cloudflareFragment(reading, { file: FILE });
  const element = (id: string) => fragment.elements.find((e) => e.id === id);

  it("writes the zone, and each check in it with what it does and where it is in the dashboard", () => {
    expect(element("cloudflare")).toEqual({ id: "cloudflare", kind: "zone", type: "owner", tech: "cloudflare", title: "Cloudflare", home: "https://dash.cloudflare.com/?to=/:account/shop.example/", source: `${FILE}: shop.example` });
    expect(element("cloudflare-custom")).toEqual({
      id: "cloudflare-custom",
      kind: "service",
      in: "cloudflare",
      role: "check",
      does: ["blocks", "challenges"],
      title: "Custom rules",
      rules: 3,
      home: "https://dash.cloudflare.com/?to=/:account/shop.example/security/security-rules",
      source: `${FILE}: http_request_firewall_custom`,
    });
    expect(element("cloudflare-ratelimit")).toMatchObject({ title: "Rate limit", does: ["blocks"], rules: 1 });
  });

  it("calls each phase from the one Cloudflare runs before it, and none to the access rules", () => {
    expect(fragment.relations).toEqual([
      { from: "cloudflare-custom", to: "cloudflare-ratelimit", kind: "calls", source: `${FILE}: http_request_firewall_custom, then http_ratelimit: the order Cloudflare runs its phases in` },
    ]);
    expect(element("cloudflare-access")).toMatchObject({ role: "check", does: ["blocks", "challenges"], title: "IP access rules", rules: 2 });
    expect(notes).toContain("IP access rules: Cloudflare evaluates them outside its phase order, so no call is written to or from them");
  });

  it("says a check is live only while one of its rules is enabled in an active zone, proved by its ruleset", () => {
    expect(fragment.states).toContainEqual({
      of: "cloudflare-custom",
      is: "live",
      proof: "Cloudflare's API: the http_request_firewall_custom ruleset, version 7 of 2026-11-02, 2 of 3 rules enabled; read 2026-12-22",
    });
    const pending = cloudflareFragment({ ...reading, status: "pending" }, { file: FILE });
    expect(pending.fragment.states?.every((s) => s.is === "deployed")).toBe(true);
    expect(pending.notes[0]).toMatch(/not active/);
  });

  it("leaves out a phase the zone does not use, and the transform unless asked", () => {
    expect(element("cloudflare-managed")).toBeUndefined();
    expect(notes).toContain("Managed rules: the zone has no http_request_firewall_managed ruleset; a managed ruleset that runs with no rule in the zone is not seen here");
    expect(element("cloudflare-transform")).toBeUndefined();
    const withTransform = cloudflareFragment(reading, { file: FILE, checks: ["transform"] });
    expect(withTransform.fragment.elements.find((e) => e.id === "cloudflare-transform")).toMatchObject({ title: "Request header transforms", home: "https://dash.cloudflare.com/?to=/:account/shop.example/rules/overview" });
    expect(withTransform.fragment.elements.find((e) => e.id === "cloudflare-transform")?.role).toBeUndefined();
  });

  it("writes each rule with its own link, under the ids the model already uses", () => {
    const { fragment: f } = cloudflareFragment(reading, { file: FILE, ids: { custom: "edge-rules" }, rules: true });
    const rule = (id: string) => f.elements.find((e) => e.id === id);
    expect(rule("edge-rules-a1b2c3d4")).toEqual({
      id: "edge-rules-a1b2c3d4",
      kind: "service",
      in: "cloudflare",
      part_of: "edge-rules",
      role: "check",
      does: ["blocks"],
      title: "Block known scrapers",
      home: "https://dash.cloudflare.com/?to=/:account/shop.example/security/security-rules/custom-rules/a1b2c3d4e5f60718293a4b5c6d7e8f90",
      source: `${FILE}: http_request_firewall_custom.a1b2c3d4e5f60718293a4b5c6d7e8f90`,
    });
    expect(rule("edge-rules-c3d4e5f6")).toMatchObject({ title: "Rule c3d4e5f6", off: true });
    expect(f.states).toContainEqual(expect.objectContaining({ of: "edge-rules-c3d4e5f6", is: "deployed" }));
    expect(rule("cloudflare-ratelimit-d4e5f607")?.home).toBe("https://dash.cloudflare.com/?to=/:account/shop.example/security/security-rules/rate-limiting-rules/d4e5f60718293a4b5c6d7e8f90a1b2c3");
    expect(rule("cloudflare-access-0718293a")).toMatchObject({ title: "Challenge a network (ASN)", does: ["challenges"], part_of: "cloudflare-access" });
  });

  it("with rules, calls each enabled rule from the one before it, in its ruleset's order and on into the next phase", () => {
    const { fragment: f } = cloudflareFragment(reading, { file: FILE, ids: { custom: "edge-rules" }, rules: true });
    const calls = f.relations.map((r) => `${r.from} -> ${r.to}`);
    expect(calls).toContain("edge-rules-a1b2c3d4 -> edge-rules-b2c3d4e5");
    expect(calls).toContain("edge-rules-b2c3d4e5 -> cloudflare-ratelimit-d4e5f607");
    // the disabled rule is on no path, and the IP access rules stay outside the order
    expect(calls.filter((c) => c.includes("c3d4e5f6") || c.includes("access"))).toEqual([]);
    // the phases' own call is still there, for a picture that shows the checks whole
    expect(calls).toContain("edge-rules -> cloudflare-ratelimit");
    expect(f.relations.find((r) => r.to === "edge-rules-b2c3d4e5")?.source).toBe(`${FILE}: http_request_firewall_custom: the ruleset's order`);
  });

  it("chains the managed rules after the rate limit when the zone runs a managed ruleset", () => {
    const api = answers();
    api.entrypoints.http_request_firewall_managed = {
      status: 200,
      body: { result: { version: "1", last_updated: "2026-01-05T00:00:00Z", rules: [{ id: "9a8b7c6d5e4f30211203f4e5d6c7b8a9", action: "execute", action_parameters: { id: "77825d0000000000000000000000f4ee" }, enabled: true }] } },
    };
    const { fragment: f } = cloudflareFragment(readingFromApi(api, "2026-12-22"), { file: FILE });
    expect(f.relations.map((r) => `${r.from} -> ${r.to}`)).toEqual(["cloudflare-custom -> cloudflare-ratelimit", "cloudflare-ratelimit -> cloudflare-managed"]);
    expect(f.elements.find((e) => e.id === "cloudflare-managed")).toMatchObject({ executes: ["Cloudflare Managed Free Ruleset"] });
    expect(f.elements.find((e) => e.id === "cloudflare-managed")?.does).toBeUndefined();
  });

  it("writes a fragment the model reads, beside a hand fragment that adds a reader's words", () => {
    const text = fragmentYaml(fragment);
    expect(parseFragment(text, "model/cloudflare.yaml").states).toHaveLength(3);
    const hand = ["writer: hand", "read: []", "elements:", "  - { id: cloudflare-custom, stops: networks that attacked before }", "relations: []"].join("\n");
    const model = loadModel([
      { file: "model/cloudflare.yaml", text },
      { file: "model/hand.yaml", text: hand },
    ]);
    expect(model.elements.get("cloudflare-custom")?.facts.stops?.value).toBe("networks that attacked before");
    expect(model.elements.get("cloudflare-custom")?.facts.title?.writer).toBe("cloudflare");
  });
});
