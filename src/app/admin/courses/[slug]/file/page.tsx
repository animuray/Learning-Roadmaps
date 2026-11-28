import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, RotateCcw, Trash2 } from "lucide-react";
import { deleteFile, resetFile } from "@/app/actions/admin";
import { requireAdmin } from "@/lib/admin";
import { getRoadmap } from "@/lib/content";
import { cleanRel, contentExists, fileState, readContent } from "@/lib/content/files";
import { FileEditor } from "@/components/admin/forms";

export const metadata: Metadata = { title: "Редактор — админка" };

export default async function AdminFilePage({ params, searchParams }: PageProps<"/admin/courses/[slug]/file">) {
  await requireAdmin();
  const { slug } = await params;
  const sp = await searchParams;
  const rel = cleanRel(typeof sp.path === "string" ? sp.path : "");
  if (!rel || !rel.startsWith(`roadmaps/${slug}/`) || !rel.endsWith(".md") || !contentExists(rel)) notFound();

  const state = fileState(rel);
  const isRoadmap = rel === `roadmaps/${slug}/roadmap.md`;
  const topic = getRoadmap(slug)?.topics.find((t) => t.notePath === rel);
  const view = isRoadmap ? `/roadmaps/${slug}` : topic ? `/roadmaps/${slug}/${topic.slug}` : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Link href={`/admin/courses/${slug}`} className="text-sm text-muted hover:text-fg">
        ← К курсу
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold">{isRoadmap ? "Структура курса" : (topic?.title ?? rel)}</h1>
        {view && (
          <Link href={view} target="_blank" className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
            Открыть на сайте <ExternalLink className="size-3.5" />
          </Link>
        )}
        {state === "changed" && (
          <form action={resetFile.bind(null, slug, rel)}>
            <button className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-surface-2">
              <RotateCcw className="size-4" /> Вернуть версию из репозитория
            </button>
          </form>
        )}
        {!isRoadmap && (
          <form action={deleteFile.bind(null, slug, rel)}>
            <button className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-1.5 text-sm text-red-500 hover:bg-red-500/10">
              <Trash2 className="size-4" /> Удалить тему
            </button>
          </form>
        )}
      </div>
      <p className="mt-1 font-mono text-xs text-muted">
        {rel}
        {state === "changed" && " · изменён в админке"}
        {state === "new" && " · создан в админке"}
      </p>
      {!isRoadmap && (
        <p className="mt-1 text-xs text-muted">
          Удалённая тема пропадает с сайта; не забудьте убрать её строку из roadmap.md. Формат — content/README.md.
        </p>
      )}
      <div className="mt-4">
        <FileEditor key={rel} slug={slug} path={rel} initial={readContent(rel)} />
      </div>
    </div>
  );
}
