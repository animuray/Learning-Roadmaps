"use server";

import path from "node:path";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { checkAdminCredentials, endAdminSession, requireAdmin, startAdminSession } from "@/lib/admin";
import { getAllRoadmaps, getRoadmap, getTopic, invalidateContentCache } from "@/lib/content";
import {
  cleanRel,
  contentExists,
  deleteContent,
  listContentFiles,
  readContent,
  resetContent,
  restoreCourse as restoreCourseFiles,
  setCourseHidden,
  writeContent,
} from "@/lib/content/files";
import { slugify } from "@/lib/translit";
import type { FormState } from "./learning";

export type SaveState = { ok?: boolean; error?: string; warnings?: string[] } | null;

/* -------------------------------- вход -------------------------------- */

// Подбор пароля: не больше 10 неудачных попыток за 15 минут на весь сайт.
let fails = { count: 0, since: Date.now() };

export async function adminLogin(_prev: FormState, formData: FormData): Promise<FormState> {
  if (Date.now() - fails.since > 15 * 60 * 1000) fails = { count: 0, since: Date.now() };
  if (fails.count >= 10) return { error: "Слишком много попыток. Подождите 15 минут." };
  const ok = checkAdminCredentials(String(formData.get("login") ?? ""), String(formData.get("password") ?? ""));
  if (!ok) {
    fails.count++;
    return { error: "Неверный логин или пароль" };
  }
  fails = { count: 0, since: Date.now() };
  await startAdminSession();
  redirect("/admin");
}

export async function adminLogout() {
  await endAdminSession();
  redirect("/admin/login");
}

/* -------------------------------- курсы -------------------------------- */

export async function setHidden(slug: string, hidden: boolean) {
  await requireAdmin();
  setCourseHidden(slug, hidden);
  invalidateContentCache();
  refresh();
}

export async function createCourse(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const title = String(formData.get("title") ?? "").trim();
  const slug = slugify(String(formData.get("slug") ?? "").trim() || title);
  const description = String(formData.get("description") ?? "").trim().replace(/\s+/g, " ");
  if (!title) return { error: "Укажите название" };
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return { error: "Адрес курса: латиница, цифры и дефис" };
  if (getAllRoadmaps().some((r) => r.slug === slug)) return { error: "Курс с таким адресом уже есть" };
  const order = getAllRoadmaps().reduce((m, r) => Math.max(m, r.order), 0) + 1;
  writeContent(
    `roadmaps/${slug}/roadmap.md`,
    [
      "---",
      `title: ${JSON.stringify(title)}`,
      `description: ${JSON.stringify(description)}`,
      "mode: sequential",
      "passScore: 80",
      `order: ${order}`,
      "---",
      "",
      `# ${title}`,
      "",
      "## Первый раздел",
      "Описание раздела.",
      "",
    ].join("\n"),
  );
  invalidateContentCache();
  redirect(`/admin/courses/${slug}`);
}

/**
 * Удалить курс целиком. Подтверждение — адрес курса, введённый вручную. Файлы из админки стираются,
 * файлы из репозитория помечаются удалёнными (курс можно восстановить). Прогресс учеников в базе остаётся.
 */
export async function deleteCourse(slug: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  if (String(formData.get("confirm") ?? "").trim() !== slug) return { error: "Введите адрес курса точно — так подтверждается удаление" };
  const files = listContentFiles(`roadmaps/${slug}`);
  if (!files.length) return { error: "Курс не найден" };
  for (const f of files) deleteContent(f);
  setCourseHidden(slug, false);
  invalidateContentCache();
  redirect("/admin");
}

export async function restoreCourse(slug: string) {
  await requireAdmin();
  restoreCourseFiles(slug);
  invalidateContentCache();
  refresh();
}

/* -------------------------------- файлы -------------------------------- */

/** Путь файла курса: только .md внутри roadmaps/<курс>/. */
function courseFile(slug: string, rel: string): string | null {
  const clean = cleanRel(rel);
  if (!clean || !clean.startsWith(`roadmaps/${slug}/`) || !clean.endsWith(".md")) return null;
  return clean;
}

/** Предупреждения разбора: для roadmap.md — ненайденные темы, для темы — ошибки формата. */
function warningsFor(slug: string, rel: string): string[] {
  const roadmap = getRoadmap(slug);
  if (!roadmap) return ["Курс не разобран: проверьте roadmap.md"];
  if (path.posix.basename(rel) === "roadmap.md") {
    return roadmap.missingNotes.map((n) => `В роадмапе есть [[${n}]], но заметки с таким именем нет`);
  }
  const ref = roadmap.topics.find((t) => t.notePath === rel);
  if (!ref) return ["Тема не подключена к курсу: добавьте её в roadmap.md строкой - [[Название]]"];
  const warnings: string[] = [];
  getTopic(slug, ref.slug, warnings);
  return warnings;
}

export async function saveFile(slug: string, rel: string, _prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireAdmin();
  const file = courseFile(slug, rel);
  if (!file) return { error: "Недопустимый путь файла" };
  writeContent(file, String(formData.get("text") ?? ""));
  invalidateContentCache();
  return { ok: true, warnings: warningsFor(slug, file) };
}

export async function resetFile(slug: string, rel: string) {
  await requireAdmin();
  const file = courseFile(slug, rel);
  if (!file) return;
  resetContent(file);
  invalidateContentCache();
  redirect(contentExists(file) ? `/admin/courses/${slug}/file?path=${encodeURIComponent(file)}` : `/admin/courses/${slug}`);
}

export async function deleteFile(slug: string, rel: string) {
  await requireAdmin();
  const file = courseFile(slug, rel);
  if (!file || path.posix.basename(file) === "roadmap.md") return;
  deleteContent(file);
  invalidateContentCache();
  redirect(`/admin/courses/${slug}`);
}

/** Новая тема: файл с шаблоном и строка - [[Название]] в нужном разделе roadmap.md. */
export async function createTopic(slug: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const roadmap = getRoadmap(slug);
  if (!roadmap) return { error: "Курс не найден" };
  const title = String(formData.get("title") ?? "").trim().replace(/\s+/g, " ");
  const section = String(formData.get("section") ?? "").trim() || String(formData.get("newSection") ?? "").trim();
  if (!title || /[\\/:*?"<>|[\]#]/.test(title)) return { error: "Название темы без символов \\ / : * ? \" < > | [ ] #" };
  if (!section) return { error: "Выберите раздел или введите новый" };
  const topicSlug = slugify(title);
  if (!topicSlug || roadmap.topics.some((t) => t.slug === topicSlug)) return { error: "Тема с таким названием уже есть" };

  const folder = slugify(section) || "topics";
  const file = `roadmaps/${slug}/topics/${folder}/${title}.md`;
  if (contentExists(file)) return { error: "Файл с таким названием уже есть" };
  writeContent(
    file,
    [
      "---",
      `title: ${JSON.stringify(title)}`,
      `slug: ${topicSlug}`,
      'description: ""',
      "duration: 60",
      "level: Основы",
      "quizSize: 5",
      "---",
      "",
      `# ${title}`,
      "",
      "Конспект темы.",
      "",
      "## Практика",
      "",
      "- [ ] Первое задание",
      "",
      "## Тест",
      "",
      "### Вопрос?",
      "- [x] Верный ответ",
      "- [ ] Неверный ответ",
      "> Пояснение после сдачи.",
      "",
    ].join("\n"),
  );

  // Ссылка на тему — последним пунктом раздела (или новый раздел в конце роадмапа).
  const rmFile = `roadmaps/${slug}/roadmap.md`;
  const lines = readContent(rmFile).replace(/\r\n/g, "\n").split("\n");
  const head = lines.findIndex((l) => l.trim() === `## ${section}`);
  if (head < 0) {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    lines.push("", `## ${section}`, "", `- [[${title}]]`, "");
  } else {
    let end = lines.findIndex((l, i) => i > head && /^##\s/.test(l));
    if (end < 0) end = lines.length;
    let at = end;
    while (at > head + 1 && !lines[at - 1].trim()) at--;
    lines.splice(at, 0, `- [[${title}]]`);
  }
  writeContent(rmFile, lines.join("\n"));
  invalidateContentCache();
  redirect(`/admin/courses/${slug}/file?path=${encodeURIComponent(file)}`);
}
