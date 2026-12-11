/**
 * Talks to the Craft CMS GraphQL API (https://cms.nairobichapelngongroad.org/api).
 *
 * - Requests go out as POST (the CMS host caches GETs and serves stale data); Next.js
 *   still caches them via force-cache. Every Craft request is tagged
 *   "craft", so one call to /api/revalidate refreshes everything at once.
 * - Cached results are refreshed in the background every CRAFT_REVALIDATE seconds
 *   (default 300 = 5 minutes).
 * - If Craft is unreachable or returns an error, the caller gets `null` and falls
 *   back to the typed content in /content, so the site never goes blank.
 */

const ENDPOINT = process.env.CRAFT_GRAPHQL_URL ?? "";
const TOKEN = process.env.CRAFT_GRAPHQL_TOKEN ?? "";
const REVALIDATE = Number(process.env.CRAFT_REVALIDATE ?? 300);

export const CRAFT_TAG = "craft";

/** True when a Craft endpoint is configured. */
export const craftEnabled = ENDPOINT !== "";

export async function craftQuery<T>(query: string, variables: Record<string, unknown> = {}): Promise<T | null> {
  if (!craftEnabled) return null;

  const compact = query.replace(/\s+/g, " ").trim();
  const hasVars = Object.keys(variables).length > 0;
  const url = new URL(ENDPOINT);
  url.searchParams.set("query", compact);
  if (hasVars) url.searchParams.set("variables", JSON.stringify(variables));
  // Always POST. The CMS host has a proxy cache in front of /api that stores GET responses
  // by URL and is not cleared when content is saved in Craft, so GETs returned stale data
  // (X-Proxy-Cache: HIT). Proxies don't cache POST, and long page queries would hit the
  // URL limit (414) anyway. `force-cache` keeps Next.js caching POSTs (keyed on the body),
  // so CRAFT_REVALIDATE and /api/revalidate still apply.
  const usePost = true;

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
  };

  try {
    const res = await fetch(usePost ? ENDPOINT : url, {
      ...(usePost
        ? {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify(hasVars ? { query: compact, variables } : { query: compact }),
            cache: "force-cache" as const,
          }
        : { headers }),
      next: { revalidate: REVALIDATE, tags: [CRAFT_TAG] },
    });
    if (!res.ok) {
      console.warn(`[craft] ${res.status} ${res.statusText} from ${url.origin}`);
      return null;
    }
    const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
    if (json.errors?.length) {
      console.warn(`[craft] GraphQL errors: ${json.errors.map((e) => e.message).join("; ")}`);
      return null;
    }
    return json.data ?? null;
  } catch (err) {
    console.warn(`[craft] could not reach ${url.origin}: ${(err as Error).message}`);
    return null;
  }
}
