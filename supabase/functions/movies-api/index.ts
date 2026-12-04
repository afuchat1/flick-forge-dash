// Public AfuChat Movies API: read-only movie & TV discovery data for third-party apps.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const TMDB = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";
const hits = new Map<string, { n: number; t: number }>();

const json = (body: unknown, status = 200, cache = 300) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": `public, max-age=${cache}` },
  });

const img = (p: string | null, s = "w500") => (p ? `${IMG}/${s}${p}` : null);

// deno-lint-ignore no-explicit-any
const item = (r: any, type?: string) => {
  const media = r.media_type ?? type ?? (r.title ? "movie" : "tv");
  return {
    id: r.id,
    type: media,
    title: r.title ?? r.name,
    overview: r.overview,
    release_date: r.release_date ?? r.first_air_date ?? null,
    rating: r.vote_average,
    votes: r.vote_count,
    poster: img(r.poster_path),
    backdrop: img(r.backdrop_path, "w1280"),
    genre_ids: r.genre_ids,
    url: `https://movies.afuchat.com/${media}/${r.id}`,
  };
};
// deno-lint-ignore no-explicit-any
const list = (d: any, type?: string) => ({
  page: d.page,
  total_pages: d.total_pages,
  total_results: d.total_results,
  // deno-lint-ignore no-explicit-any
  results: (d.results ?? []).filter((r: any) => r.media_type !== "person").map((r: any) => item(r, type)),
});

async function tmdb(path: string, params: Record<string, string> = {}) {
  const res = await fetch(`${TMDB}${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${Deno.env.get("TMDB_API_KEY")}` },
  });
  if (!res.ok) throw Object.assign(new Error("upstream"), { status: res.status });
  return res.json();
}

const DOCS = {
  name: "AfuChat Movies API",
  version: "1.0",
  attribution: "Data provided by TMDB. Show 'Powered by AfuChat Movies' and TMDB attribution in your app.",
  query_params: { page: "1-500", language: "e.g. en-US", region: "ISO country code for providers" },
  endpoints: [
    "GET /trending?type=all|movie|tv&window=day|week",
    "GET /movies/popular | /movies/top_rated | /movies/upcoming | /movies/now_playing",
    "GET /tv/popular | /tv/top_rated | /tv/on_the_air",
    "GET /search?q=QUERY&type=multi|movie|tv",
    "GET /discover/movie?genre=28&year=2024&sort=popularity.desc",
    "GET /discover/tv?genre=18&sort=vote_average.desc",
    "GET /genres?type=movie|tv",
    "GET /movie/{id}  (details, cast, crew, trailers, similar, providers)",
    "GET /tv/{id}",
    "GET /tv/{id}/season/{n}",
  ],
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "GET") return json({ error: "Only GET is supported" }, 405, 0);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anon";
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.t > 60_000) hits.set(ip, { n: 1, t: now });
  else if (++h.n > 120) return json({ error: "Rate limit: 120 requests per minute" }, 429, 0);

  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("movies-api");
  const seg = i >= 0 ? parts.slice(i + 1) : parts;
  const q = url.searchParams;
  const page = String(Math.min(500, Math.max(1, Number(q.get("page")) || 1)));
  const language = /^[a-z]{2}(-[A-Z]{2})?$/.test(q.get("language") ?? "") ? q.get("language")! : "en-US";
  const region = /^[A-Z]{2}$/.test(q.get("region") ?? "") ? q.get("region")! : "US";
  const base = { page, language };
  const isId = (s?: string) => !!s && /^\d{1,10}$/.test(s);

  try {
    const [a, b, c, d] = seg;
    if (!a) return json(DOCS, 200, 3600);

    if (a === "trending") {
      const type = ["all", "movie", "tv"].includes(q.get("type") ?? "") ? q.get("type")! : "all";
      const win = q.get("window") === "week" ? "week" : "day";
      return json(list(await tmdb(`/trending/${type}/${win}`, base)));
    }
    if (a === "movies" && ["popular", "top_rated", "upcoming", "now_playing"].includes(b))
      return json(list(await tmdb(`/movie/${b}`, { ...base, region }), "movie"));
    if (a === "tv" && ["popular", "top_rated", "on_the_air", "airing_today"].includes(b))
      return json(list(await tmdb(`/tv/${b}`, base), "tv"));
    if (a === "search") {
      const term = (q.get("q") ?? "").trim().slice(0, 100);
      if (!term) return json({ error: "Missing q parameter" }, 400, 0);
      const type = ["movie", "tv"].includes(q.get("type") ?? "") ? q.get("type")! : "multi";
      return json(list(await tmdb(`/search/${type}`, { ...base, query: term }), type === "multi" ? undefined : type));
    }
    if (a === "discover" && (b === "movie" || b === "tv")) {
      const p: Record<string, string> = { ...base, sort_by: /^[a-z_.]{3,40}$/.test(q.get("sort") ?? "") ? q.get("sort")! : "popularity.desc" };
      if (/^[\d,|]{1,60}$/.test(q.get("genre") ?? "")) p.with_genres = q.get("genre")!;
      if (/^\d{4}$/.test(q.get("year") ?? "")) p[b === "movie" ? "primary_release_year" : "first_air_date_year"] = q.get("year")!;
      return json(list(await tmdb(`/discover/${b}`, p), b));
    }
    if (a === "genres") {
      const type = q.get("type") === "tv" ? "tv" : "movie";
      return json(await tmdb(`/genre/${type}/list`, { language }), 200, 86400);
    }
    if ((a === "movie" || a === "tv") && isId(b) && !c) {
      const d0 = await tmdb(`/${a}/${b}`, { language, append_to_response: "credits,videos,similar,watch/providers,external_ids,release_dates,content_ratings" });
      // deno-lint-ignore no-explicit-any
      const anyD = d0 as any;
      return json({
        ...item(anyD, a),
        tagline: anyD.tagline,
        runtime: anyD.runtime ?? anyD.episode_run_time?.[0] ?? null,
        status: anyD.status,
        genres: anyD.genres,
        original_language: anyD.original_language,
        budget: anyD.budget,
        revenue: anyD.revenue,
        seasons: anyD.number_of_seasons,
        episodes: anyD.number_of_episodes,
        // deno-lint-ignore no-explicit-any
        cast: (anyD.credits?.cast ?? []).slice(0, 20).map((p: any) => ({ id: p.id, name: p.name, character: p.character, photo: img(p.profile_path, "w185") })),
        // deno-lint-ignore no-explicit-any
        crew: (anyD.credits?.crew ?? []).filter((p: any) => ["Director", "Screenplay", "Writer", "Producer", "Original Music Composer"].includes(p.job)).map((p: any) => ({ id: p.id, name: p.name, job: p.job })),
        // deno-lint-ignore no-explicit-any
        trailers: (anyD.videos?.results ?? []).filter((v: any) => v.site === "YouTube" && ["Trailer", "Teaser"].includes(v.type)).map((v: any) => ({ name: v.name, youtube: `https://www.youtube.com/watch?v=${v.key}` })),
        where_to_watch: anyD["watch/providers"]?.results?.[region] ?? null,
        imdb_id: anyD.external_ids?.imdb_id ?? anyD.imdb_id ?? null,
        // deno-lint-ignore no-explicit-any
        similar: (anyD.similar?.results ?? []).slice(0, 12).map((r: any) => item(r, a)),
      }, 200, 3600);
    }
    if (a === "tv" && isId(b) && c === "season" && isId(d))
      return json(await tmdb(`/tv/${b}/season/${d}`, { language }), 200, 3600);

    return json({ error: "Unknown endpoint", docs: DOCS.endpoints }, 404, 0);
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 404) return json({ error: "Not found" }, 404, 0);
    console.error("movies-api error", e);
    return json({ error: "Movie data is temporarily unavailable" }, 502, 0);
  }
});
