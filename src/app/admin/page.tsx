import type { Metadata } from "next";
import Link from "next/link";
import { Eye, EyeOff, LogOut, Pencil } from "lucide-react";
import { adminLogout, setHidden } from "@/app/actions/admin";
import { requireAdmin } from "@/lib/admin";
import { getAllRoadmaps } from "@/lib/content";
import { fileState, hiddenCourses, listContentFiles } from "@/lib/content/files";
import { CreateCourseForm } from "@/components/admin/forms";

export const metadata: Metadata = { title: "Админка" };

export default async function AdminPage() {
  await requireAdmin();
  const hidden = hiddenCourses();
  const courses = getAllRoadmaps().map((r) => ({
    roadmap: r,
    hidden: hidden.has(r.slug),
    changed: listContentFiles(`roadmaps/${r.slug}`).filter((f) => fileState(f) !== "base").length,
  }));

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Админка</h1>
        <form action={adminLogout}>
          <button className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
            <LogOut className="size-4" /> Выйти
          </button>
        </form>
      </div>
      <p className="mt-1 text-sm text-muted">
        Правки сохраняются поверх файлов из репозитория и сразу видны на сайте. Формат курсов и тем — как в
        content/README.md.
      </p>

      <h2 className="mt-8 text-lg font-semibold">Курсы</h2>
      <ul className="mt-3 space-y-3">
        {courses.map(({ roadmap, hidden, changed }) => (
          <li key={roadmap.slug} className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/roadmaps/${roadmap.slug}`} className="font-medium hover:text-accent">
                  {roadmap.title}
                </Link>
                {hidden && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">скрыт</span>}
                {changed > 0 && (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-600">
                    изменено в админке: {changed}
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-muted">
                /{roadmap.slug} · {roadmap.sections.length} разделов · {roadmap.topics.length} тем
              </div>
            </div>
            <Link
              href={`/admin/courses/${roadmap.slug}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-surface-2"
            >
              <Pencil className="size-4" /> Редактировать
            </Link>
            <form action={setHidden.bind(null, roadmap.slug, !hidden)}>
              <button className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-surface-2">
                {hidden ? (
                  <>
                    <Eye className="size-4" /> Показать
                  </>
                ) : (
                  <>
                    <EyeOff className="size-4" /> Скрыть
                  </>
                )}
              </button>
            </form>
          </li>
        ))}
      </ul>

      <h2 className="mt-10 text-lg font-semibold">Новый курс</h2>
      <div className="mt-3 rounded-2xl border border-line bg-surface p-5">
        <CreateCourseForm />
      </div>
    </div>
  );
}
