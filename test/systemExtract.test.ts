import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SystemModelError, loadModel, parseFragment } from "../src/core/system/model";
import { composeFragment, imageName, interpolate, parseEnvFile, published } from "../tools/lib/extract/compose";
import { type ExtractedElement, fragmentYaml } from "../tools/lib/extract/fragment";
import { parseNginx, proxyFragment } from "../tools/lib/extract/proxy";

// The extractors on the invented Shop's installation (test/fixtures/system/): no
// Docker, no network. compose.json is what Docker printed for compose.yml beside it.

const fixture = (name: string): string => readFileSync(new URL(`fixtures/system/${name}`, import.meta.url), "utf8");

const versions = parseEnvFile(fixture("versions.env"));
const compose = composeFragment(JSON.parse(fixture("compose.json")), { file: "deploy/compose.yml", env: versions, envFiles: ["deploy/versions.env"] });
const proxy = proxyFragment(fixture("proxy.conf.template"), { file: "deploy/proxy.conf.template", service: "proxy", env: { WEB_HOST: "web", WEB_PORT: "3000" } });

const element = (id: string): ExtractedElement | undefined => compose.fragment.elements.find((e) => e.id === id);

describe("the compose extractor", () => {
  it("writes networks as zones and named volumes as stores", () => {
    expect(element("shop")).toEqual({ id: "shop", kind: "zone", type: "network", source: "deploy/compose.yml: networks.shop" });
    // the network Compose adds for a service that names none
    expect(element("default")).toMatchObject({ kind: "zone", type: "network" });
    expect(element("exports")).toEqual({ id: "exports", kind: "store", type: "volume", source: "deploy/compose.yml: volumes.exports" });
  });

  it("writes a service whose image is a database as a database", () => {
    expect(element("db")).toEqual({
      id: "db",
      kind: "store",
      type: "database",
      in: "shop",
      image: "postgres",
      tech: "postgresql",
      healthcheck: true,
      source: "deploy/compose.yml: services.db",
    });
  });

  it("says how a service runs, and its profile", () => {
    expect(element("api")).toEqual({ id: "api", kind: "service", in: "shop", runs: "always", image: "shop-api", healthcheck: true, source: "deploy/compose.yml: services.api" });
    // no restart policy, and restart: "no"
    expect(element("migrate")).toMatchObject({ runs: "one-shot", profile: "migrate" });
    expect(element("reports")?.runs).toBe("one-shot");
    expect(element("payments-emulator")).toMatchObject({ runs: "always", profile: "payments" });
  });

  it("puts a service in its network only when it is on exactly one", () => {
    expect(element("cache")?.in).toBe("default");
    expect(element("reports")).not.toHaveProperty("in");
  });

  it("names an image without its registry, prefix or tag, from the env files", () => {
    expect(element("web")?.image).toBe("shop-web");
    expect(element("cache")).toMatchObject({ image: "redis", tech: "redis" });
    expect(element("proxy")).toMatchObject({ image: "nginx", tech: "nginx" });
    expect(element("payments-emulator")?.image).toBe("shop/payments-emulator");
    // a disabled health check is none
    expect(element("web")).not.toHaveProperty("healthcheck");
    // all variables, none of them given: no image, and a note
    expect(element("reports")).not.toHaveProperty("image");
    expect(compose.notes).toEqual([expect.stringContaining("services.reports.image")]);
  });

  it("resolves image names as Compose would", () => {
    const prefix = { IMAGE_PREFIX: "registry.example.com/shop/" };
    expect(imageName("${IMAGE_PREFIX:-}shop-api:${SHOP_VERSION:?the version is given}", prefix)).toBe("shop-api");
    expect(imageName("${IMAGE_PREFIX:-}shop-api:1.4.0", {})).toBe("shop-api");
    expect(imageName("${IMAGE_PREFIX}shop-api:1.4.0", {})).toBe("shop-api");
    // a prefix that is part of the name stays
    expect(imageName("${NAME_PREFIX:-shop-}api:1", {})).toBe("shop-api");
    expect(imageName("${DB_IMAGE:-postgres:17}", {})).toBe("postgres");
    expect(imageName("${DB_IMAGE:-postgres:17}", { DB_IMAGE: "mariadb:11" })).toBe("mariadb");
    expect(imageName("registry.example.com:5000/shop/api@sha256:0123", {})).toBe("shop/api");
    expect(imageName("${REPORTS_IMAGE:?named later}", {})).toBeUndefined();
    // a name with a variable inside: what is written around it
    expect(imageName("shop-${FLAVOUR}:1", {})).toBe("shop");
  });

  it("fills variables as Compose does, and tells an unknown one from an empty one", () => {
    const env = { SET: "x", EMPTY: "" };
    expect(interpolate("${SET}-${EMPTY:-d}-${EMPTY-d}-${UNSET:-d}-$$-$SET", env, "?")).toBe("x-d--d-$-x");
    expect(interpolate("${SET:+yes}${UNSET:+yes}|${UNSET}|${UNSET:?error}|${DB_DATA:-db-data}", env, "?")).toBe("yes|?|?|db-data");
    expect(interpolate("${OUTER:-${INNER:-deep}}", {}, "?")).toBe("deep");
  });

  it("writes published ports as written", () => {
    expect(element("proxy")?.ports).toEqual(["${HTTP_PORT:-8080}:8080", "8443:8443"]);
    expect(element("payments-emulator")?.ports).toEqual(["9000"]);
    expect(published({ target: 53, published: "53", protocol: "udp" })).toBe("53:53/udp");
    expect(published("127.0.0.1:8080:80")).toBe("8080:80");
  });

  it("writes start order and what each service mounts", () => {
    const relations = compose.fragment.relations;
    expect(relations).toContainEqual({ from: "api", to: "db", kind: "starts-after", source: "deploy/compose.yml: services.api.depends_on" });
    expect(relations).toContainEqual({ from: "proxy", to: "web", kind: "starts-after", source: "deploy/compose.yml: services.proxy.depends_on" });
    // ${DB_DATA:-db-data}, by its default
    expect(relations).toContainEqual({ from: "db", to: "db-data", kind: "writes", source: "deploy/compose.yml: services.db.volumes" });
    expect(relations).toContainEqual({ from: "reports", to: "db-data", kind: "reads", source: "deploy/compose.yml: services.reports.volumes" });
    expect(relations).toContainEqual({ from: "reports", to: "exports", kind: "writes", source: "deploy/compose.yml: services.reports.volumes" });
    // a bind mount, and a volume whose source has no value, are left out
    expect(relations.filter((r) => r.from === "proxy" && r.kind !== "starts-after")).toEqual([]);
    expect(relations.filter((r) => r.from === "reports")).toHaveLength(2);
  });

  it("writes no titles and no states", () => {
    for (const e of compose.fragment.elements) expect(e).not.toHaveProperty("title");
    expect(fragmentYaml(compose.fragment)).not.toContain("states:");
  });

  it("refuses a name that cannot be an id", () => {
    expect(() => composeFragment({ services: { Api: { image: "x" } } }, { file: "compose.yml" })).toThrow(/services\.Api: "Api" cannot name an element/);
  });
});

describe("the proxy extractor", () => {
  const relation = (to: string) => proxy.fragment.relations.find((r) => r.to === to);

  it("follows a literal URL, and joins the locations that reach one host", () => {
    expect(relation("api")).toEqual({
      from: "proxy",
      to: "api",
      kind: "calls",
      // the second has a port the request chooses: the host is still api
      source: "deploy/proxy.conf.template:30 location /api/; :35 location ~ ^/live/(?<rest>.*)$",
    });
  });

  it("follows an upstream block to its servers", () => {
    expect(relation("payments-emulator")?.source).toBe("deploy/proxy.conf.template:44 location /pay/");
  });

  it("follows a variable a set gives, with the template's placeholders filled in", () => {
    expect(relation("web")?.source).toBe("deploy/proxy.conf.template:54 location /");
    expect(proxy.fragment.read).toEqual(["deploy/proxy.conf.template", ".shchn/config.yaml"]);
  });

  it("leaves out a host the request chooses, with a note", () => {
    expect(proxy.fragment.relations.map((r) => r.to)).toEqual(["api", "payments-emulator", "web"]);
    expect(proxy.notes).toEqual([expect.stringMatching(/:49 location \/regional\/: .*\$regional_api, which a map sets from the request/)]);
  });

  it("leaves out a placeholder it is not given, with a note", () => {
    const bare = proxyFragment(fixture("proxy.conf.template"), { file: "proxy.conf", service: "proxy" });
    expect(bare.fragment.relations.map((r) => r.to)).toEqual(["api", "payments-emulator"]);
    expect(bare.notes).toContainEqual(expect.stringMatching(/:54 location \/: .*\$WEB_HOST, which has no fixed value here/));
    expect(bare.fragment.read).toEqual(["proxy.conf"]);
  });

  it("writes relations only", () => {
    expect(proxy.fragment.elements).toEqual([]);
    expect(parseFragment(fragmentYaml(proxy.fragment), "model/proxy.yaml").elements).toEqual([]);
  });

  it("reads nginx's configuration: blocks, quotes, comments and lines", () => {
    const [upstream, , , server] = parseNginx(fixture("proxy.conf.template"), "proxy.conf");
    expect(upstream).toMatchObject({ name: "upstream", args: ["payments"], line: 5, block: [{ name: "server", args: ["payments-emulator:9000", "max_fails=3"], line: 6 }] });
    expect(server?.block?.[1]).toEqual({ name: "set", args: ["$web_upstream", "http://${WEB_HOST}:${WEB_PORT}"], line: 22 });
    expect(server?.block?.[2]?.block?.[1]).toEqual({ name: "return", args: ["200", "ok; {fine}n"], line: 26 });
  });

  it("says where a configuration is broken", () => {
    const broken = (text: string): string => {
      try {
        parseNginx(text, "proxy.conf");
      } catch (error) {
        if (error instanceof SystemModelError) return error.message;
      }
      return "no error";
    };
    expect(broken("server {\n  listen 80;\n")).toBe("proxy.conf:1: the block opened here is never closed");
    expect(broken("server {\n  listen 80\n}")).toBe('proxy.conf:2: listen has no ";" before the "}" on line 3');
    expect(broken("}")).toBe('proxy.conf:1: a "}" closes no block');
  });
});

describe("the extractors' fragments", () => {
  it("are read back as written, and merge into one model", () => {
    const files = [
      { file: "model/compose.yaml", text: fragmentYaml(compose.fragment) },
      { file: "model/proxy.yaml", text: fragmentYaml(proxy.fragment) },
    ];
    expect(files[0]?.text).toMatch(/^# Written by `npm run system -- extract` in shchn/);
    const model = loadModel(files);
    expect(model.elements.get("proxy")?.facts.ports?.value).toEqual(["${HTTP_PORT:-8080}:8080", "8443:8443"]);
    expect(model.elements.get("db")?.facts.healthcheck).toEqual({ value: true, writer: "compose", source: "deploy/compose.yml: services.db" });
    expect(model.relations.filter((r) => r.writer === "proxy")).toHaveLength(3);
    expect(model.relations.find((r) => r.from === "proxy" && r.to === "api" && r.kind === "calls")?.source).toContain(":35 location ~ ^/live/");
  });
});
