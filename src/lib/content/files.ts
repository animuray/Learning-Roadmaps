import fs from "node:fs";
import path from "node:path";

/**
 * Файлы контента: основа — content/ из репозитория (в Docker смонтирована только для чтения),
 * поверх неё — слой правок из админки (CONTENT_OVERLAY_DIR, по умолчанию content-overlay/).
 * Файл из слоя заменяет одноимённый файл основы или добавляет новый; удалённые в админке файлы
 * основы перечислены в .deleted.json слоя. Пути — относительные, с «/», от корня контента.
 */
export const CONTENT_DIR = path.join(process.cwd(), "content");
export const OVERLAY_DIR = path.resolve(process.env.CONTENT_OVERLAY_DIR || path.join(process.cwd(), "content-overlay"));

const DELETED_FILE = ".deleted.json";
const SETTINGS_FILE = ".settings.json";

/** Нормализует путь и не выпускает его за пределы корня контента. */
export function cleanRel(rel: string): string | null {
  const norm = path.posix.normalize(rel.replace(/\\/g, "/")).replace(/^\/+/, "");
  if (!norm || norm === "." || norm.startsWith("..") || norm.split("/").some((p) => p.startsWith("."))) return null;
  return norm;
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(path.join(OVERLAY_DIR, file), "utf8")) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, value: unknown) {
  fs.mkdirSync(OVERLAY_DIR, { recursive: true });
  fs.writeFileSync(path.join(OVERLAY_DIR, file), JSON.stringify(value, null, 2));
}

function deleted(): Set<string> {
  return new Set(readJson<string[]>(DELETED_FILE, []));
}

const baseFile = (rel: string) => path.join(CONTENT_DIR, rel);
const overlayFile = (rel: string) => path.join(OVERLAY_DIR, rel);
const isFile = (p: string) => fs.existsSync(p) && fs.statSync(p).isFile();

export function contentExists(rel: string): boolean {
  if (isFile(overlayFile(rel))) return true;
  return !deleted().has(rel) && isFile(baseFile(rel));
}

export function readContent(rel: string): string {
  const o = overlayFile(rel);
  return fs.readFileSync(isFile(o) ? o : baseFile(rel), "utf8");
}

/** Абсолютный путь к файлу (для вложений) или null. */
export function contentPath(rel: string): string | null {
  if (isFile(overlayFile(rel))) return overlayFile(rel);
  return !deleted().has(rel) && isFile(baseFile(rel)) ? baseFile(rel) : null;
}

function walk(root: string, rel: string, out: Set<string>) {
  const dir = path.join(root, rel);
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "_templates") continue;
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walk(root, child, out);
    else out.add(child);
  }
}

/** Все файлы под каталогом (рекурсивно) из основы и слоя, без удалённых. */
export function listContentFiles(relDir = ""): string[] {
  const out = new Set<string>();
  walk(CONTENT_DIR, relDir, out);
  const del = deleted();
  for (const f of out) if (del.has(f)) out.delete(f);
  walk(OVERLAY_DIR, relDir, out);
  return [...out].sort();
}

/** Подкаталоги первого уровня из основы и слоя. */
export function listContentDirs(relDir: string): string[] {
  const out = new Set<string>();
  for (const root of [CONTENT_DIR, OVERLAY_DIR]) {
    const dir = path.join(root, relDir);
    if (!fs.existsSync(dir)) continue;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith(".")) out.add(e.name);
  }
  return [...out].sort();
}

/* ----------------------------- правки из админки ----------------------------- */

export type FileState = "base" | "changed" | "new";

export function fileState(rel: string): FileState {
  if (!isFile(overlayFile(rel))) return "base";
  return isFile(baseFile(rel)) ? "changed" : "new";
}

export function writeContent(rel: string, text: string) {
  const file = overlayFile(rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text.replace(/\r\n/g, "\n"));
  const del = deleted();
  if (del.delete(rel)) writeJson(DELETED_FILE, [...del]);
}

/** Удалить файл: правку из слоя стираем, файл основы помечаем удалённым. */
export function deleteContent(rel: string) {
  const file = overlayFile(rel);
  if (isFile(file)) fs.unlinkSync(file);
  if (isFile(baseFile(rel))) {
    const del = deleted();
    del.add(rel);
    writeJson(DELETED_FILE, [...del]);
  }
}

/** Вернуть версию из репозитория: убрать правку и пометку об удалении. */
export function resetContent(rel: string) {
  const file = overlayFile(rel);
  if (isFile(file)) fs.unlinkSync(file);
  const del = deleted();
  if (del.delete(rel)) writeJson(DELETED_FILE, [...del]);
}

/** Курсы из репозитория, удалённые в админке (их roadmap.md помечен удалённым) — их можно восстановить. */
export function deletedCourses(): string[] {
  return [...deleted()]
    .map((rel) => rel.match(/^roadmaps\/([^/]+)\/roadmap\.md$/)?.[1])
    .filter((s): s is string => !!s)
    .sort();
}

/** Восстановить удалённые файлы курса из репозитория. */
export function restoreCourse(slug: string) {
  const del = deleted();
  const prefix = `roadmaps/${slug}/`;
  for (const rel of [...del]) if (rel.startsWith(prefix)) del.delete(rel);
  writeJson(DELETED_FILE, [...del]);
}

/* ------------------------------- настройки курсов ------------------------------- */

type Settings = { hidden?: string[] };

export function hiddenCourses(): Set<string> {
  return new Set(readJson<Settings>(SETTINGS_FILE, {}).hidden ?? []);
}

export function setCourseHidden(slug: string, hidden: boolean) {
  const s = readJson<Settings>(SETTINGS_FILE, {});
  const set = new Set(s.hidden ?? []);
  if (hidden) set.add(slug);
  else set.delete(slug);
  writeJson(SETTINGS_FILE, { ...s, hidden: [...set].sort() });
}
