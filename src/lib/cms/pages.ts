/**
 * Page wording from Craft.
 *
 * Every page's text lives in a Craft "Single" whose fields were generated from the
 * matching /content file (see scripts/craft/export-content.ts and page-spec.json).
 *
 * `withCraft("home", "site")` fetches those pages from Craft and copies every filled-in
 * value into the imported /content objects, in place, before the page renders. Components
 * keep importing from @content as before. Empty fields in Craft keep the /content value,
 * so nothing breaks while staff edit. Call it at the top of each page (and in
 * generateMetadata where the page's metadata uses page text).
 */
import { cache } from "react";
import { craftQuery } from "@/lib/craft/client";
import { craftMediaKey, setMediaOverride } from "@content/media";
import specJson from "./page-spec.json";
import { formatBytes } from "./html";
import { series as librarySeries } from "@content/library/series";
import { seasons as librarySeasons } from "@content/library/seasons";
import { allResources, resources as libraryResources } from "@content/library/resources";
import type { LibraryAudience, Resource, ResourceType, Season, Series } from "@content/library/types";

import { site } from "@content/site";
import { home } from "@content/home";
import { about, compass, financials, team } from "@content/about";
import { beliefs } from "@content/beliefs";
import { contact } from "@content/contact";
import { give, GIVING_REASONS } from "@content/give";
import { newHere, visit, visitFacts, nextSteps } from "@content/new-here";
import { getInvolved, serve, kinara, schoolOfMinistry, logosScholarship } from "@content/get-involved";
import * as groupsModule from "@content/groups";
import { bannsPage } from "@content/banns";
import { policies } from "@content/policies";
import { watchServices } from "@content/sermons";
import { ministriesOverview, quest, nextGen, blitz, prayer, discipleship, outreach, socialJustice, counselling, marketplace, enzi } from "@content/ministries";

type Leaf = { kind: "line" | "text" | "number" | "bool" | "image"; path: string[]; handle: string };
type TableNode = { kind: "table"; path: string[]; handle: string; columns: { key: string; type: string }[]; strings?: boolean; tuple?: boolean };
type MatrixNode = { kind: "matrix"; path: string[]; handle: string; entryType: string; fields: SpecNode[] };
type SpecNode = Leaf | TableNode | MatrixNode;
type PageSpec = { key: string; section: string; entryType: string; tabs: { fields: SpecNode[] }[] };

const specs = specJson as unknown as PageSpec[];
const byKey = new Map(specs.map((s) => [s.key, s]));

type Obj = Record<string, unknown>;

/**
 * The live /content objects each page key fills. Craft values are written into these.
 * Pages that combine several values (teamPage, groupsPage, give, visit, watch) map their
 * parts back to the original objects.
 */
const targets: Record<string, () => Obj> = {
  site: () => site as unknown as Obj,
  home: () => home as unknown as Obj,
  about: () => about as unknown as Obj,
  compass: () => compass as unknown as Obj,
  financials: () => financials as unknown as Obj,
  beliefs: () => beliefs as unknown as Obj,
  contact: () => contact as unknown as Obj,
  newHere: () => newHere as unknown as Obj,
  nextSteps: () => nextSteps as unknown as Obj,
  getInvolved: () => getInvolved as unknown as Obj,
  serve: () => serve as unknown as Obj,
  kinara: () => kinara as unknown as Obj,
  schoolOfMinistry: () => schoolOfMinistry as unknown as Obj,
  logosScholarship: () => logosScholarship as unknown as Obj,
  bannsPage: () => bannsPage as unknown as Obj,
  policies: () => policies as unknown as Obj,
  ministries: () => ministriesOverview as unknown as Obj,
  quest: () => quest as unknown as Obj,
  nextGen: () => nextGen as unknown as Obj,
  blitz: () => blitz as unknown as Obj,
  prayer: () => prayer as unknown as Obj,
  discipleship: () => discipleship as unknown as Obj,
  outreach: () => outreach as unknown as Obj,
  socialJustice: () => socialJustice as unknown as Obj,
  counselling: () => counselling as unknown as Obj,
  marketplace: () => marketplace as unknown as Obj,
  enzi: () => enzi as unknown as Obj,
};

/** Composite pages: the spec's top-level keys → [object, key] they belong to. */
const composite: Record<string, Record<string, [Obj, string] | [Obj]>> = {
  give: { reasons: [GIVING_REASONS as unknown as Obj, "*"], "*": [give as unknown as Obj] },
  visit: { facts: [visitFacts as unknown as Obj, "*"], "*": [visit as unknown as Obj] },
  watch: { services: [watchServices as unknown as Obj, "*"] },
  teamPage: { groups: [team.allGroups as unknown as Obj, "*groups"], officeBearers: [team.officeBearers as unknown as Obj, "*obj"], "*": [team as unknown as Obj] },
  groupsPage: {
    intro: [groupsModule.groupsText as unknown as Obj, "intro"], aside: [groupsModule.joinGroupAside as unknown as Obj, "*obj"],
    areas: [groupsModule.groupAreas as unknown as Obj, "*"], areasTodo: [groupsModule.groupsText as unknown as Obj, "areasTodo"],
  },
};

/* ------------------------------------------------------------------ page photos */

/** Photos chosen in Craft's "Page photos" form, by slot key. Filled by withCraft("pagePhotos"). */
const photoOverrides = new Map<string, string>();

/** The image to show for a page photo slot: Craft's choice, or the built-in one. Server components only. */
export const photo = (slot: string): string => photoOverrides.get(slot) ?? slot;

/* ------------------------------------------------------------------ query */

const ASSET = "url width height alt title";

function selection(nodes: SpecNode[]): string {
  return nodes
    .map((n) => {
      if (n.kind === "image") return `${n.handle} { ${ASSET} }`;
      if (n.kind === "table") return `${n.handle} { ${n.columns.map((c) => c.key).join(" ")} }`;
      if (n.kind === "matrix") return `${n.handle} { ... on ${n.entryType}_Entry { ${selection(n.fields)} } }`;
      return n.handle;
    })
    .join(" ");
}

const fetchPages = cache(async (keys: string): Promise<Record<string, Obj | null>> => {
  const list = keys.split(",").map((k) => byKey.get(k)).filter((s): s is PageSpec => Boolean(s));
  if (!list.length) return {};
  const query = `{ ${list.map((s) => `${s.key}: entry(section: "${s.section}") { ... on ${s.entryType}_Entry { ${selection(s.tabs.flatMap((t) => t.fields))} } }`).join(" ")} }`;
  const data = await craftQuery<Record<string, Obj | null>>(query);
  if (data || list.length === 1) return data ?? {};
  // one page's error shouldn't block the others: retry them one at a time
  const parts = await Promise.all(list.map((s) => fetchPages(s.key)));
  return Object.assign({}, ...parts);
});

/* ------------------------------------------------------------------ mapping */

type Asset = { url: string; width?: number; height?: number; alt?: string; title?: string };
const filled = (v: unknown) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0);

/** Craft value for one spec node → the shape /content uses, or undefined when empty. */
function convert(n: SpecNode, v: unknown, fallback: unknown): unknown {
  if (!filled(v)) return undefined;
  switch (n.kind) {
    case "image": {
      const a = (v as Asset[])[0];
      return a?.url ? craftMediaKey({ url: a.url, width: a.width, height: a.height, alt: a.alt || a.title || "" }) : undefined;
    }
    case "number":
      return typeof v === "number" ? v : Number(v);
    case "table": {
      const rows = (v as Obj[]).filter((r) => Object.values(r).some(filled));
      if (!rows.length) return undefined;
      if (n.strings) return rows.map((r) => String(r.text ?? ""));
      if (n.tuple) return rows.map((r) => n.columns.map((c) => String(r[c.key] ?? "")).filter((x, i, a) => x !== "" || i < a.length - 1));
      const fb = Array.isArray(fallback) ? fallback : [];
      return rows.map((r, i) => {
        // lists that mix plain lines and titled items: keep a plain line where the original had one
        if (typeof fb[i] === "string") return String(r[n.columns[0].key] ?? "");
        const out: Obj = {};
        for (const c of n.columns) {
          const cell = r[c.key];
          if (!filled(cell)) continue;
          out[c.key] = c.type === "number" ? Number(cell) : c.type === "bool" ? Boolean(cell) : cell;
        }
        return out;
      });
    }
    case "matrix": {
      const items = v as Obj[];
      const fb = Array.isArray(fallback) ? fallback : [];
      return items.map((item, i) => {
        const base = structuredClone((fb[i] ?? {}) as Obj);
        for (const f of n.fields) {
          const cv = convert(f, item[f.handle], get(base, f.path));
          if (cv !== undefined) set(base, f.path, cv);
        }
        return base;
      });
    }
    default:
      return v;
  }
}

const get = (o: unknown, path: string[]) => path.reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Obj)[k] : undefined), o);
function set(o: Obj, path: string[], v: unknown) {
  let x = o;
  for (const k of path.slice(0, -1)) {
    if (!x[k] || typeof x[k] !== "object") x[k] = {};
    x = x[k] as Obj;
  }
  x[path[path.length - 1]] = v;
}
/** Replace an array's contents in place (consumers hold a reference to it). */
function replaceArray(target: unknown[], next: unknown[]) {
  target.splice(0, target.length, ...next);
}

/** Where a spec node of a composite page writes: [object, path within it]. */
function locate(pageKey: string, n: SpecNode): [Obj, string[]] | [unknown[], null] | null {
  const map = composite[pageKey];
  if (!map) return [targets[pageKey](), n.path];
  const [top, ...rest] = n.path;
  const hit = map[top] ?? map["*"];
  if (!hit) return null;
  const [obj, key] = hit;
  if (key === "*") return [obj as unknown as unknown[], null]; // whole array
  if (key === "*groups") return [obj as unknown as unknown[], null];
  if (key === "*obj") return [obj, rest];
  if (key) return [obj, [key, ...rest]];
  return [obj, n.path];
}

function apply(pageKey: string, data: Obj) {
  const spec = byKey.get(pageKey)!;
  if (pageKey === "pagePhotos") {
    for (const n of spec.tabs.flatMap((t) => t.fields)) {
      const v = convert(n, data[n.handle], undefined) as string | undefined;
      if (v) {
        const key = n.path.join(".");
        photoOverrides.set(key, v);
        setMediaOverride(key, v);
      }
    }
    return;
  }
  for (const n of spec.tabs.flatMap((t) => t.fields)) {
    const loc = locate(pageKey, n);
    if (!loc) continue;
    const [obj, path] = loc;
    if (path === null) {
      // the node is a whole list (e.g. GIVING_REASONS, visitFacts, team groups)
      const current = obj as unknown[];
      const value = convert(n, data[n.handle], current) as unknown[] | undefined;
      if (!value) continue;
      if (composite[pageKey]?.[n.path[0]]?.[1] === "*groups") {
        // team groups: keep members (they come from the People section), update titles and intros
        value.forEach((g, i) => current[i] && Object.assign(current[i] as Obj, { ...(g as Obj), members: (current[i] as Obj).members }));
      } else {
        replaceArray(current, value);
      }
      continue;
    }
    const target = obj as Obj;
    const current = get(target, path);
    const value = convert(n, data[n.handle], current);
    if (value === undefined) continue;
    if (Array.isArray(current) && Array.isArray(value)) replaceArray(current, value);
    else set(target, path, value);
  }
}

/* ------------------------------------------------------------------ Resource Library */

type CraftLib = Record<string, unknown> & { slug: string; title: string; enabled?: boolean };
const num = (v: unknown) => (typeof v === "number" ? v : v ? Number(v) : undefined);
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const lines = (v: unknown) => (s(v) ? String(v).split(/\n+/).map((x) => x.trim()).filter(Boolean) : undefined);
const asset = (v: unknown) => (Array.isArray(v) && v[0]?.url ? (v[0] as Asset & { size?: number }) : undefined);
const mediaKey = (v: unknown) => {
  const a = asset(v);
  return a ? craftMediaKey({ url: a.url, width: a.width, height: a.height, alt: a.alt || a.title || "" }) : undefined;
};

const fetchLibrary = cache(async () => {
  const lib = `title slug`;
  return craftQuery<{ series: CraftLib[]; seasons: CraftLib[]; resources: CraftLib[] }>(`{
    series: entries(section: "series", limit: null) { ${lib} ... on series_Entry { book libraryType libraryAudience summary image { ${ASSET} } isCurrent listOrder yearNumber whenText } }
    seasons: entries(section: "seasons", limit: null) { ${lib} ... on season_Entry { yearNumber monthNumber seasonKind summary relatedPublication } }
    resources: entries(section: "library", limit: null) { ${lib} ... on resource2_Entry { libraryType libraryAudience seriesRef weekLabel monthNumber yearNumber seasonRef publishDateText summary
      document { url size } fileSizeText image { ${ASSET} } passageReference passageText reflection discussionQuestions prayerText
      craftPhoto { ${ASSET} } materials steps ageRange duration } }
  }`);
});

/** Replace the Resource Library lists (series, seasons, resources) with Craft's, in place. */
async function withLibrary() {
  const d = await fetchLibrary();
  if (!d) return;
  if (d.series?.length) {
    replaceArray(librarySeries, d.series.map((x): Series => ({
      title: x.title, slug: x.slug, book: s(x.book), type: (s(x.libraryType) ?? "bible-study") as ResourceType,
      audience: (x.libraryAudience as LibraryAudience[]) ?? [], description: s(x.summary) ?? "[TODO: series description]",
      coverImage: mediaKey(x.image) ?? "TODO", isCurrent: Boolean(x.isCurrent), sortOrder: num(x.listOrder) ?? 99,
      year: num(x.yearNumber), when: s(x.whenText),
    })).sort((a, b) => a.sortOrder - b.sortOrder));
  }
  if (d.seasons?.length) {
    replaceArray(librarySeasons, d.seasons.map((x): Season => ({
      title: x.title, slug: x.slug, year: num(x.yearNumber) ?? 0, month: num(x.monthNumber) ?? 1,
      kind: (s(x.seasonKind) ?? "monthly") as Season["kind"], description: s(x.summary) ?? "", relatedPublicationSlug: s(x.relatedPublication),
    })));
  }
  if (d.resources?.length) {
    const list = d.resources.map((x): Resource => {
      const doc = asset(x.document);
      const week = s(x.weekLabel);
      const passage = s(x.passageReference) ? { reference: s(x.passageReference)!, text: s(x.passageText) } : undefined;
      const body = passage || s(x.reflection) || s(x.discussionQuestions) || s(x.prayerText)
        ? { passage, reflection: s(x.reflection)?.split(/\n\s*\n/), discussionQuestions: lines(x.discussionQuestions), prayer: s(x.prayerText) }
        : undefined;
      return {
        title: x.title, slug: x.slug, seriesSlug: s(x.seriesRef), type: (s(x.libraryType) ?? "bible-study") as ResourceType,
        audience: (x.libraryAudience as LibraryAudience[]) ?? [], week: week && /^\d+$/.test(week) ? Number(week) : week,
        month: num(x.monthNumber), year: num(x.yearNumber), season: s(x.seasonRef), publishDate: s(x.publishDateText) ?? null,
        summary: s(x.summary) ?? "", pdfUrl: doc?.url ?? "TODO", fileSize: s(x.fileSizeText) ?? formatBytes(doc?.size),
        coverImage: mediaKey(x.image), body, craftPhoto: mediaKey(x.craftPhoto), materials: lines(x.materials), steps: lines(x.steps),
        ageRange: s(x.ageRange), duration: s(x.duration),
      };
    });
    replaceArray(allResources, list);
    replaceArray(libraryResources, list); // Craft only returns enabled entries
  }
}

/**
 * Fill the given pages' /content objects from Craft. Cheap to call many times per render
 * (requests are cached and deduplicated).
 */
export async function withCraft(...keys: string[]): Promise<void> {
  if (keys.includes("library")) await withLibrary();
  keys = keys.filter((k) => k !== "library");
  const data = await fetchPages(keys.sort().join(","));
  for (const k of keys) {
    const d = data[k];
    if (d) apply(k, d);
  }
}
