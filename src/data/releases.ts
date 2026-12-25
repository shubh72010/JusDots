import { marked } from "marked";

export interface Release {
  tag: string;
  name: string;
  date: Date;
  url: string;
  prerelease: boolean;
  /** direct download of the primary release APK, when this release ships one */
  apkUrl?: string;
  /** size in bytes of that APK asset */
  apkSize?: number;
  html: string;
}

export interface RepoInfo {
  stars: number;
  forks: number;
  /** SPDX id from the GitHub API, e.g. GPL-3.0; undefined when detection fails */
  license?: string;
}

// one fetch per repo per build, shared by every page that asks
const cache = new Map<string, Promise<Release[]>>();
const infoCache = new Map<string, Promise<RepoInfo | undefined>>();

function repoSlug(repoUrl: string | undefined): string | undefined {
  return repoUrl
    ?.match(/github\.com\/([^/]+)\/([^/]+)/)
    ?.slice(1, 3)
    .join("/");
}

function ghHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "jusdots-showcase",
  };
  if (process.env.GITHUB_TOKEN)
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

export function getReleases(repoUrl: string | undefined): Promise<Release[]> {
  const repo = repoSlug(repoUrl);
  if (!repo) return Promise.resolve([]);
  if (!cache.has(repo)) cache.set(repo, fetchReleases(repo));
  return cache.get(repo)!;
}

export function getRepoInfo(
  repoUrl: string | undefined,
): Promise<RepoInfo | undefined> {
  const repo = repoSlug(repoUrl);
  if (!repo) return Promise.resolve(undefined);
  if (!infoCache.has(repo)) infoCache.set(repo, fetchRepoInfo(repo));
  return infoCache.get(repo)!;
}

async function fetchRepoInfo(repo: string): Promise<RepoInfo | undefined> {
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: ghHeaders(),
    });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const r: any = await res.json();
    const spdx: string | undefined = r.license?.spdx_id;
    return {
      stars: r.stargazers_count ?? 0,
      forks: r.forks_count ?? 0,
      license: spdx && spdx !== "NOASSERTION" ? spdx : undefined,
    };
  } catch (error) {
    // same policy as releases: live data failing must never fail the build
    console.warn(`[repo] ${repo}: ${error}`);
    return undefined;
  }
}

// newest release version/date for display; frontmatter stays the offline fallback when the fetch fails
export async function getLatestVersion(
  repoUrl: string | undefined,
): Promise<{ version: string; date: Date } | undefined> {
  const [latest] = await getReleases(repoUrl);
  return latest
    ? { version: latest.tag.replace(/^v/, ""), date: latest.date }
    : undefined;
}

async function fetchReleases(repo: string): Promise<Release[]> {
  const headers = ghHeaders();

  let releases: any[];
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/releases?per_page=15`,
      {
        headers,
      },
    );
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    releases = (await res.json()) as any[];
  } catch (error) {
    // no release data must never fail the build — the page falls back to a GitHub link
    console.warn(`[releases] ${repo}: ${error}`);
    return [];
  }

  return releases
    .filter((r) => !r.draft)
    .map((r) => {
      const apk = pickApk(r.assets ?? []);
      return {
        tag: r.tag_name as string,
        name: (r.name as string) || (r.tag_name as string),
        date: new Date(r.published_at ?? r.created_at),
        url: r.html_url as string,
        apkUrl: apk?.browser_download_url as string | undefined,
        apkSize: apk?.size as number | undefined,
        prerelease: Boolean(r.prerelease),
        // release notes are authored by us, on our own repos
        html: renderBody(r.body as string),
      };
    });
}

// the plain releases/download/ URL — the same one GitHub's release page uses, so it counts downloads
function pickApk(assets: any[]): any | undefined {
  const apks = assets.filter((a) => a.name.toLowerCase().endsWith(".apk"));
  const score = (n: string) => {
    const s = n.toLowerCase();
    return s === "app-release.apk"
      ? 0
      : /arm64/.test(s)
        ? 1
        : /debug/.test(s)
          ? 3
          : 2;
  };
  return apks.sort((a, b) => score(a.name) - score(b.name))[0];
}

function renderBody(body: string): string {
  const html = marked.parse(body ?? "", { async: false, gfm: true }) as string;
  // notes open with a "# v1.2.3" heading that the row already shows — drop it, demote any other h1
  return html
    .replace(/^\s*<h1>[^]*?<\/h1>\s*/, "")
    .replace(/<h1>|<\/h1>/g, (tag) => (tag === "<h1>" ? "<h2>" : "</h2>"));
}
