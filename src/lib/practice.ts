import path from "node:path";
import matter from "gray-matter";
import { listContentFiles, readContent } from "./content/files";
import { renderMarkdown, type LinkResolver } from "./content/markdown";
import { parseLab } from "./content/parse-lab";
import { splitNote } from "./content/parse-topic";
import type { Lab } from "./content/types";

/**
 * Практика — кейсы-инциденты: сервис сломан, найти причину и восстановить его в терминале стенда.
 * Файлы: content/practice/<NN Трек>/<кейс>.md — frontmatter (title, slug, severity, minutes, difficulty,
 * tags, summary, order) + описание инцидента + раздел «## Лаборатория» с одной задачей (формат лаборатории).
 */
export const PRACTICE = "practice";

export type Severity = "low" | "medium" | "high" | "critical";

/** Очки за решённый кейс — больше всего на сайте: тема даёт 10. */
export const SEVERITY_POINTS: Record<Severity, number> = { low: 20, medium: 30, high: 40, critical: 50 };
export const SEVERITY_LABEL: Record<Severity, string> = { low: "LOW", medium: "MEDIUM", high: "HIGH", critical: "CRITICAL" };

export type PracticeCase = {
  slug: string;
  title: string;
  track: string;
  trackOrder: number;
  number: number;
  severity: Severity;
  points: number;
  minutes: number | null;
  difficulty: string;
  tags: string[];
  summary: string;
  isNew: boolean;
  briefHtml: string;
  lab: Lab | null;
  file: string;
};

export type PracticeTrack = { title: string; order: number; cases: PracticeCase[] };

const resolver: LinkResolver = {
  wikilink: () => null,
  embed: (file) => `/api/attachments/${encodeURIComponent(file.trim())}`,
};

const cacheEnabled = process.env.NODE_ENV === "production";
const TTL = (Number(process.env.CONTENT_CACHE_TTL) || 60) * 1000;
let cache: { at: number; cases: PracticeCase[] } | null = null;

function loadCase(rel: string, warn: (m: string) => void): PracticeCase | null {
  let parsed: matter.GrayMatterFile<string>;
  try {
    parsed = matter(readContent(rel), {});
  } catch (e) {
    warn(`${rel}: ошибка во frontmatter — ${e instanceof Error ? e.message.split("\n")[0] : e}`);
    return null;
  }
  const { data, content } = parsed;
  const folder = path.posix.basename(path.posix.dirname(rel));
  const trackMatch = folder.match(/^(\d+)\s+(.+)$/);
  const severity: Severity = ["low", "medium", "high", "critical"].includes(String(data.severity))
    ? (data.severity as Severity)
    : "medium";
  const slug = typeof data.slug === "string" && /^[a-z0-9-]+$/.test(data.slug) ? data.slug : null;
  if (!slug) {
    warn(`${rel}: нет slug (латиница, цифры, дефис)`);
    return null;
  }
  const parts = splitNote(content);
  const lab = parts.lab ? parseLab(parts.lab, resolver, (m) => warn(`${rel}: ${m}`)) : null;
  if (!lab) warn(`${rel}: нет раздела «Лаборатория» с задачей`);
  else if (lab.tasks.length !== 1) warn(`${rel}: в кейсе должна быть ровно одна задача (### …), сейчас ${lab.tasks.length}`);
  const body = parts.body.replace(/^#\s+.+\n?/, "").trim();
  return {
    slug,
    title: typeof data.title === "string" ? data.title : slug,
    track: trackMatch ? trackMatch[2] : folder,
    trackOrder: trackMatch ? Number(trackMatch[1]) : 99,
    number: typeof data.order === "number" ? data.order : 0,
    severity,
    points: SEVERITY_POINTS[severity],
    minutes: typeof data.minutes === "number" ? data.minutes : null,
    difficulty: typeof data.difficulty === "string" ? data.difficulty : "",
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    summary: typeof data.summary === "string" ? data.summary : "",
    isNew: data.new === true,
    briefHtml: body ? renderMarkdown(body, resolver, []) : "",
    lab,
    file: rel,
  };
}

/** Все кейсы. warnings — для проверки контента. */
export function getCases(warnings?: string[]): PracticeCase[] {
  if (cacheEnabled && !warnings && cache && Date.now() - cache.at < TTL) return cache.cases;
  const cases = listContentFiles(PRACTICE)
    .filter((f) => f.endsWith(".md") && path.posix.basename(f) !== "README.md")
    .map((f) => loadCase(f, (m) => warnings?.push(m)))
    .filter((c): c is PracticeCase => !!c)
    .sort((a, b) => a.trackOrder - b.trackOrder || a.number - b.number || a.title.localeCompare(b.title));
  if (cacheEnabled) cache = { at: Date.now(), cases };
  return cases;
}

export function getCase(slug: string): PracticeCase | null {
  return getCases().find((c) => c.slug === slug) ?? null;
}

export function getTracks(): PracticeTrack[] {
  const tracks = new Map<string, PracticeTrack>();
  for (const c of getCases()) {
    const t = tracks.get(c.track) ?? { title: c.track, order: c.trackOrder, cases: [] };
    t.cases.push(c);
    tracks.set(c.track, t);
  }
  return [...tracks.values()].sort((a, b) => a.order - b.order);
}
