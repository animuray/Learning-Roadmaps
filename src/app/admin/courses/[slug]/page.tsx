import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { getRoadmap } from "@/lib/content";
import { contentExists, fileState, listContentFiles, readContent } from "@/lib/content/files";
import { CreateTopicForm, DeleteCourseForm } from "@/components/admin/forms";

export const metadata: Metadata = { title: "Курс — админка" };

const STATE_LABEL = { base: "", changed: "изменено", new: "новый" } as const;

export default async function AdminCoursePage({ params }: PageProps<"/admin/courses/[slug]">) {
  await requireAdmin();
  const { slug } = await params;
  const roadmapFile = `roadmaps/${slug}/roadmap.md`;
  if (!contentExists(roadmapFile)) notFound();
  const roadmap = getRoadmap(slug);
  const files = listContentFiles(`roadmaps/${slug}`).filter((f) => f.endsWith(".md") && f !== roadmapFile);
  const linked = new Map(roadmap?.topics.filter((t) => t.notePath).map((t) => [t.notePath!, t]) ?? []);
  const sections = readContent(roadmapFile)
    .split(/\r?\n/)
    .map((l) => l.match(/^##\s+(.+?)\s*$/)?.[1])
    .filter((s): s is string => !!s);
  const edit = (f: string) => `/admin/courses/${slug}/file?path=${encodeURIComponent(f)}`;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <Link href="/admin" className="text-sm text-muted hover:text-fg">
        ← Все курсы
      </Link>
      <h1 className="mt-2 text-2xl font-bold">{roadmap?.title ?? slug}</h1>

      <div className="mt-6 rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-medium">Структура курса — roadmap.md</div>
            <p className="text-sm text-muted">Название, описание, разделы и порядок тем (ссылки вида - [[Тема]]).</p>
          </div>
          <Link href={edit(roadmapFile)} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90">
            Редактировать
          </Link>
        </div>
        {roadmap && roadmap.missingNotes.length > 0 && (
          <p className="mt-3 text-sm text-amber-600">⚠ Нет заметок для: {roadmap.missingNotes.join(", ")}</p>
        )}
      </div>

      <h2 className="mt-8 text-lg font-semibold">Темы</h2>
      <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-surface">
        {files.map((f) => {
          const topic = linked.get(f);
          const state = fileState(f);
          return (
            <li key={f} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
              <FileText className="size-4 shrink-0 text-muted" />
              <Link href={edit(f)} className="min-w-0 flex-1 truncate hover:text-accent">
                {topic ? `${topic.index + 1}. ${topic.title}` : f.replace(`roadmaps/${slug}/`, "")}
              </Link>
              {!topic && <span className="text-xs text-amber-600">не в курсе</span>}
              {state !== "base" && <span className="text-xs text-amber-600">{STATE_LABEL[state]}</span>}
            </li>
          );
        })}
        {files.length === 0 && <li className="px-4 py-3 text-sm text-muted">Тем пока нет.</li>}
      </ul>

      <h2 className="mt-8 text-lg font-semibold">Новая тема</h2>
      <p className="mt-1 text-sm text-muted">Создаётся файл с шаблоном (конспект, практика, тест) и ссылка на него в выбранном разделе.</p>
      <div className="mt-3 rounded-2xl border border-line bg-surface p-5">
        <CreateTopicForm slug={slug} sections={sections} />
      </div>

      <h2 className="mt-10 text-lg font-semibold text-red-500">Удалить курс</h2>
      <div className="mt-3 rounded-2xl border border-red-500/40 bg-surface p-5">
        <DeleteCourseForm slug={slug} title={roadmap?.title ?? slug} />
      </div>
    </div>
  );
}
