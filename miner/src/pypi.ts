// PyPI project data reduced to the npm packument shape (002 research R2, R4), so source retrieval and extraction
// keep one code path. Versions are mapped onto semver here (research R1); PyPI's own spelling is kept for display.
import semver from "semver";
import { z } from "zod";
import { canonicalJson } from "./cache.js";
import { canonicalName, toSemver } from "./pep440.js";
import type { Packument } from "./resolve.js";

export function pypiUrl(name: string): string {
  return `https://pypi.org/pypi/${encodeURIComponent(canonicalName(name))}/json`;
}

const PypiFile = z.object({ upload_time_iso_8601: z.string().nullable().optional(), yanked: z.boolean().optional() });

const PypiProject = z.object({
  info: z.object({
    name: z.string(),
    version: z.string().nullable().optional(),
    project_urls: z.record(z.string().nullable()).nullable().optional(),
    home_page: z.string().nullable().optional(),
  }),
  releases: z.record(z.array(PypiFile)).default({}),
});

const GITHUB_REPOSITORY = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/;

// Research R4: which project link names the source repository, in order.
const LINK_ORDER = [/source|repository|code|github/i, /changelog|changes|release notes/i, /homepage|home/i];

/** The first link that is a GitHub repository (owner and name, nothing deeper), or null. */
export function repositoryFromLinks(projectUrls: Record<string, string | null> | null | undefined, homePage: string | null | undefined): string | null {
  const links = Object.entries(projectUrls ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  const candidates = [
    ...LINK_ORDER.flatMap((pattern) => links.filter(([label]) => pattern.test(label)).map(([, url]) => url)),
    ...(homePage ? [homePage] : []),
  ];
  for (const url of candidates) {
    const match = GITHUB_REPOSITORY.exec(url.trim());
    if (match) return `https://github.com/${match[1]}/${match[2]}`;
  }
  // A changelog link deep in a repository (`.../blob/main/CHANGES.rst`) still names it.
  for (const url of candidates) {
    const match = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(?:blob|tree)\//.exec(url.trim());
    if (match) return `https://github.com/${match[1]}/${match[2]}`;
  }
  return null;
}

function homepageFromLinks(projectUrls: Record<string, string | null> | null | undefined, homePage: string | null | undefined): string | null {
  const labelled = Object.entries(projectUrls ?? {}).find(([label, url]) => /homepage|home/i.test(label) && typeof url === "string");
  return labelled?.[1] ?? (homePage || null);
}

/**
 * Reduces PyPI's JSON to the packument shape. Three file states are kept apart (research R2): no files (not yanked,
 * no time, never a default "from"), all files yanked, and at least one file not yanked.
 */
export function reducePypiProject(body: string): string {
  const project = PypiProject.parse(JSON.parse(body));
  const versions: string[] = [];
  const time: Record<string, string> = {};
  const spelling: Record<string, string> = {};
  const yanked: string[] = [];
  const noFiles: string[] = [];
  const unordered: string[] = [];
  for (const [published, files] of Object.entries(project.releases)) {
    const mapped = toSemver(published);
    if (mapped === null) {
      unordered.push(published);
      continue;
    }
    versions.push(mapped);
    if (mapped !== published) spelling[mapped] = published;
    if (files.length === 0) {
      noFiles.push(mapped);
      continue;
    }
    if (files.every((file) => file.yanked === true)) yanked.push(mapped);
    const uploads = files.map((file) => file.upload_time_iso_8601).filter((t): t is string => typeof t === "string").sort();
    if (uploads.length > 0) time[mapped] = uploads[0];
  }
  const latest = project.info.version ? toSemver(project.info.version) : null;
  const repository = repositoryFromLinks(project.info.project_urls, project.info.home_page);
  const reduced: Packument = {
    name: project.info.name,
    versions: versions.sort(semver.compare),
    time,
    "dist-tags": latest ? { latest } : {},
    repository: repository ? { type: "git", url: repository } : null,
    homepage: homepageFromLinks(project.info.project_urls, project.info.home_page),
    ecosystem: "PyPI",
    spelling,
    yanked: yanked.sort(semver.compare),
    noFiles: noFiles.sort(semver.compare),
    unordered: unordered.sort(),
  };
  return canonicalJson(reduced);
}
