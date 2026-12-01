/**
 * Builds the Craft CMS model for the site's page wording, straight from the typed files
 * in /content, and exports every current value so Craft can be filled with it.
 *
 *   pnpm craft:export
 *
 * Writes:
 *  - src/lib/cms/page-spec.json        structure of each page (used by the site to read Craft)
 *  - ../cms-nairobi-chapel/migrations/data/page-spec.json   same file, used by the CMS migration
 *  - ../cms-nairobi-chapel/migrations/data/content.json     every current value (pages + collections)
 *  - ../cms-nairobi-chapel/migrations/data/media/…          the images and PDFs those values point to
 *
 * Re-run it after changing the shape of a page in /content, then apply the CMS migration again.
 */
import { mkdirSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import credits from "../../content/media-credits.json" with { type: "json" };

import { site } from "../../content/site";
import { home } from "../../content/home";
import { about, compass, financials, team } from "../../content/about";
import { beliefs } from "../../content/beliefs";
import { contact } from "../../content/contact";
import { give, GIVING_REASONS } from "../../content/give";
import { newHere, visit, visitFacts, nextSteps } from "../../content/new-here";
import { getInvolved, serve, kinara, schoolOfMinistry, logosScholarship } from "../../content/get-involved";
import { groupsIntro, joinGroupAside, groupAreas, groupAreasTodo, groups } from "../../content/groups";
import { bannsPage, banns } from "../../content/banns";
import { policies } from "../../content/policies";
import { watchServices, sermons } from "../../content/sermons";
import { ministriesOverview, quest, nextGen, blitz, prayer, discipleship, outreach, socialJustice, counselling, marketplace, enzi } from "../../content/ministries";
import { whatsOn } from "../../content/events";
import { posts } from "../../content/posts";
import { publications } from "../../content/publications";
import { series } from "../../content/library/series";
import { seasons } from "../../content/library/seasons";
import { allResources } from "../../content/library/resources";

const ROOT = process.cwd(); // run from the project root (pnpm craft:export)
const CMS = resolve(ROOT, "../cms-nairobi-chapel");
const DATA = join(CMS, "migrations/data");

/* ------------------------------------------------------------ pages in Craft */

/** key → [Craft section name, value]. Each becomes one Craft "Single" with tabs per top-level key. */
const PAGES: Record<string, [string, unknown]> = {
  site: ["Site details", site],
  home: ["Home", home],
  about: ["About", about],
  compass: ["Our Compass", compass],
  financials: ["Financials", financials],
  teamPage: ["Our team (page text)", {
    title: team.title, intro: team.intro, welcome: team.welcome,
    groups: team.allGroups.map((g) => Object.fromEntries(Object.entries(g).filter(([k]) => k !== "members"))),
    officeBearers: { title: team.officeBearers.title, intro: team.officeBearers.intro },
  }],
  beliefs: ["What we believe", beliefs],
  contact: ["Contact", contact],
  give: ["Give", { ...give, reasons: GIVING_REASONS }],
  newHere: ["New here", newHere],
  visit: ["Plan your visit", { ...visit, facts: visitFacts }],
  nextSteps: ["Next steps", nextSteps],
  getInvolved: ["Get involved", getInvolved],
  serve: ["Serve on a team", serve],
  kinara: ["Kinara", kinara],
  schoolOfMinistry: ["School of Ministry", schoolOfMinistry],
  logosScholarship: ["LOGOS Scholarship", logosScholarship],
  groupsPage: ["Find a group (page text)", { intro: groupsIntro, aside: joinGroupAside, areas: groupAreas, areasTodo: groupAreasTodo }],
  bannsPage: ["Marriage banns (page text)", bannsPage],
  policies: ["Policies", policies],
  watch: ["Watch (page text)", { services: watchServices }],
  ministries: ["Ministries overview", ministriesOverview],
  quest: ["Ministry: Quest", quest],
  nextGen: ["Ministry: Next Gen", nextGen],
  blitz: ["Ministry: BLITZ 5:16", blitz],
  prayer: ["Ministry: Prayer", prayer],
  discipleship: ["Ministry: Discipleship", discipleship],
  outreach: ["Ministry: Outreach", outreach],
  socialJustice: ["Ministry: Social justice", socialJustice],
  counselling: ["Ministry: Counselling and care", counselling],
  marketplace: ["Ministry: Marketplace", marketplace],
  enzi: ["Ministry: Enzi", enzi],
};

/* The whole image library (media-credits.json), one image field per photo, grouped by area
   ("home.hero" → tab Home, field Hero). Replacing a photo here changes it everywhere it's used. */
const photoTree: Record<string, Record<string, string>> = {};
for (const m of credits.items as { key: string; file: string }[]) {
  if (m.file.endsWith(".svg")) continue; // drawn placeholders, not photos
  const i = m.key.indexOf(".");
  const [area, name] = i > 0 ? [m.key.slice(0, i), m.key.slice(i + 1)] : ["other", m.key];
  (photoTree[area] ??= {})[name] = m.key;
}
PAGES.pagePhotos = ["Photo library", photoTree];

/* ------------------------------------------------------------ schema inference */

const mediaKeys = new Set((credits.items as { key: string }[]).map((m) => m.key));
const isMedia = (v: unknown) => typeof v === "string" && mediaKeys.has(v);

type Leaf = { kind: "line" | "text" | "number" | "bool" | "image"; path: string[]; handle: string; label: string };
type Table = { kind: "table"; path: string[]; handle: string; label: string; field: string; columns: { key: string; type: "line" | "text" | "number" | "bool" }[]; strings?: boolean; tuple?: boolean };
type Matrix = { kind: "matrix"; path: string[]; handle: string; label: string; field: string; entryType: string; fields: Node[] };
type Node = Leaf | Table | Matrix;
export type PageSpec = { key: string; section: string; name: string; entryType: string; tabs: { name: string; fields: Node[] }[] };

const tables = new Map<string, Table["columns"]>();
const matrices = new Map<string, Node[]>();

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_]/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
function handleFor(path: string[]): string {
  const h = "f" + path.map((p) => cap(p.replace(/[^A-Za-z0-9]+(.)?/g, (_m, c: string | undefined) => (c ? c.toUpperCase() : "")))).join("");
  return h.length <= 60 ? h : h.slice(0, 50) + createHash("md5").update(h).digest("hex").slice(0, 8);
}
const textKind = (v: string): Leaf["kind"] => (isMedia(v) ? "image" : v.length > 90 || v.includes("\n") ? "text" : "line");
const sig = (s: unknown) => createHash("md5").update(JSON.stringify(s)).digest("hex").slice(0, 8);

/** Merge the shapes of every item in an array so optional keys all get a field. */
function mergeShape(items: unknown[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    for (const [k, v] of Object.entries(it)) {
      const prev = out[k];
      if (prev === undefined || prev === null) out[k] = v;
      else if (Array.isArray(prev) && Array.isArray(v)) out[k] = [...prev, ...v];
      else if (typeof prev === "string" && typeof v === "string" && v.length > prev.length) out[k] = v;
      else if (prev && typeof prev === "object" && !Array.isArray(prev) && v && typeof v === "object" && !Array.isArray(v)) out[k] = mergeShape([prev, v]);
    }
  }
  return out;
}

/** `scope` keeps handles unique across the whole CMS (Craft names its API types after them). */
function infer(value: Record<string, unknown>, base: string[], labelBase: string[], scope: string[]): Node[] {
  const nodes: Node[] = [];
  for (const [k, v] of Object.entries(value)) {
    const path = [...base, k];
    const h = handleFor([...scope, ...path]);
    const label = [...labelBase, words(k)].join(" › ");
    if (v === null || v === undefined) continue;
    if (typeof v === "string") nodes.push({ kind: textKind(v), path, handle: h, label });
    else if (typeof v === "number") nodes.push({ kind: "number", path, handle: h, label });
    else if (typeof v === "boolean") nodes.push({ kind: "bool", path, handle: h, label });
    else if (Array.isArray(v)) {
      const objs = v.filter((x) => x && typeof x === "object" && !Array.isArray(x));
      if (v.length && v.every((x) => Array.isArray(x))) {
        // list of pairs/tuples, e.g. sectors: [["Education", "Family"], …]
        const width = Math.max(...v.map((x) => (x as unknown[]).length));
        const columns: Table["columns"] = Array.from({ length: width }, (_, i) => ({ key: `item${i + 1}`, type: "line" as const }));
        const field = "pcTuple" + width;
        tables.set(field, columns);
        nodes.push({ kind: "table", path, handle: h, label, field, columns, tuple: true });
        continue;
      }
      if (objs.length === 0) {
        // list of strings / numbers
        const columns: Table["columns"] = [{ key: "text", type: v.some((x) => typeof x === "string" && (x.length > 90 || x.includes("\n"))) ? "text" : "line" }];
        const field = "pcList" + (columns[0].type === "text" ? "Long" : "");
        tables.set(field, columns);
        nodes.push({ kind: "table", path, handle: h, label, field, columns, strings: true });
        continue;
      }
      const shape = mergeShape(objs);
      const flat = Object.values(shape).every((x) => x === null || ["string", "number", "boolean"].includes(typeof x));
      const anyMedia = Object.values(shape).some(isMedia);
      if (flat && !anyMedia) {
        const columns = Object.entries(shape).map(([ck, cv]) => ({
          key: ck,
          type: (typeof cv === "number" ? "number" : typeof cv === "boolean" ? "bool" : typeof cv === "string" && (cv.length > 90 || cv.includes("\n")) ? "text" : "line") as Table["columns"][number]["type"],
        }));
        const field = "pcT" + sig(columns);
        tables.set(field, columns);
        nodes.push({ kind: "table", path, handle: h, label, field, columns });
      } else {
        const inner = infer(shape, [], [], [...scope, ...path]);
        const s = sig(inner.map((n) => [n.kind, n.handle, "field" in n ? n.field : ""]));
        matrices.set(s, inner);
        nodes.push({ kind: "matrix", path, handle: h, label, field: "pcM" + s, entryType: "pcE" + s, fields: inner });
      }
    } else if (typeof v === "object") {
      nodes.push(...infer(v as Record<string, unknown>, path, [...labelBase, words(k)], scope));
    }
  }
  return nodes;
}

const specs: PageSpec[] = Object.entries(PAGES).map(([key, [name, value]]) => {
  const v = value as Record<string, unknown>;
  const all = infer(v, [], [], [key]);
  // one tab per top-level key (simple values share a "Main" tab)
  const tabs = new Map<string, Node[]>();
  for (const n of all) {
    const top = n.path[0];
    const isGroup = v[top] !== null && typeof v[top] === "object";
    const tab = isGroup ? words(top) : "Main";
    tabs.set(tab, [...(tabs.get(tab) ?? []), n]);
  }
  return { key, section: "page" + cap(key), name, entryType: "page" + cap(key), tabs: [...tabs].map(([name, fields]) => ({ name, fields })) };
});

/* ------------------------------------------------------------ values */

function valueOf(n: Node, src: unknown): unknown {
  const v = n.path.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), src);
  if (v === undefined || v === null) return null;
  if (n.kind === "table") return (v as unknown[]).map((row) =>
    n.strings ? { text: String(row) }
    : n.tuple ? Object.fromEntries((row as unknown[]).map((x, i) => [`item${i + 1}`, x]))
    : typeof row === "string" ? { [n.columns[0].key]: row } // a plain line in a list of titled items
    : row);
  if (n.kind === "matrix") return (v as unknown[]).map((item) => Object.fromEntries(n.fields.map((f) => [f.handle, valueOf(f, item)])));
  return v;
}

const pageValues = Object.fromEntries(specs.map((s) => [s.key, Object.fromEntries(s.tabs.flatMap((t) => t.fields).map((n) => [n.handle, valueOf(n, PAGES[s.key][1])]))]));

/* ------------------------------------------------------------ files */

const files = new Set<string>();
const collect = (v: unknown): void => {
  if (typeof v === "string") {
    if (isMedia(v)) files.add((credits.items as { key: string; file: string }[]).find((m) => m.key === v)!.file);
    else if (/^\/(pdfs|reports|media)\/.+\.\w+$/.test(v)) files.add(v);
  } else if (Array.isArray(v)) v.forEach(collect);
  else if (v && typeof v === "object") Object.values(v).forEach(collect);
};

const collections = {
  events: whatsOn, sermons, posts, banns: banns.filter((b) => !b.sample), publications, groups,
  people: team.allGroups.flatMap((g) => g.members.map((m) => ({ ...m, team: g.id }))).concat(team.officeBearers.members.map((m) => ({ ...m, team: "officeBearers" }))),
  series, seasons, resources: allResources,
};
collect(pageValues);
collect(collections);

const media = Object.fromEntries((credits.items as { key: string; file: string; altText: string; focus?: string }[]).map((m) => [m.key, { file: m.file, alt: m.altText, focus: m.focus ?? null }]));

mkdirSync(join(DATA, "media"), { recursive: true });
writeFileSync(join(ROOT, "src/lib/cms/page-spec.json"), JSON.stringify(specs));
writeFileSync(join(DATA, "page-spec.json"), JSON.stringify({ specs, tables: Object.fromEntries(tables), matrices: Object.fromEntries([...matrices].map(([s, f]) => ["pcM" + s, { entryType: "pcE" + s, fields: f }])) }, null, 1));
writeFileSync(join(DATA, "content.json"), JSON.stringify({ pages: pageValues, collections, media }, null, 1));

let copied = 0;
for (const f of files) {
  const from = join(ROOT, "public", f);
  if (!existsSync(from)) continue;
  const to = join(DATA, "media", f);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  copied++;
}
const count = (ns: Node[]): number => ns.reduce((n, x) => n + (x.kind === "matrix" ? 1 + count(x.fields) : 1), 0);
console.log(`${specs.length} pages, ${specs.reduce((n, s) => n + s.tabs.reduce((m, t) => m + count(t.fields), 0), 0)} fields, ${tables.size} table types, ${matrices.size} block types, ${copied} files copied.`);
