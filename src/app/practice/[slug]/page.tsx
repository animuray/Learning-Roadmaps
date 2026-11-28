import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { ArrowLeft, ArrowRight, CircleCheck, Siren, TerminalSquare } from "lucide-react";
import { db } from "@/db";
import { incidentSolves } from "@/db/schema";
import { canUseLab, labConfig } from "@/lib/lab";
import { getCase, getCases, PRACTICE } from "@/lib/practice";
import { getCurrentUser } from "@/lib/session";
import { caseNumber, CaseMeta, SeverityBadge } from "@/components/practice/case-card";
import { LabPanel } from "@/components/topic/lab-panel";

export async function generateMetadata({ params }: PageProps<"/practice/[slug]">) {
  const { slug } = await params;
  return { title: getCase(slug)?.title ?? "Практика" };
}

export default async function PracticeCasePage({ params }: PageProps<"/practice/[slug]">) {
  const { slug } = await params;
  const c = getCase(slug);
  if (!c?.lab) notFound();
  const user = await getCurrentUser();
  const [solve] = user
    ? await db
        .select({ at: incidentSolves.createdAt })
        .from(incidentSolves)
        .where(and(eq(incidentSolves.userId, user.id), eq(incidentSolves.caseSlug, c.slug)))
    : [];

  const cases = getCases();
  const i = cases.findIndex((x) => x.slug === c.slug);
  const prev = cases[i - 1];
  const next = cases[i + 1];
  const unavailable = !labConfig()
    ? "Терминал на этом сервере не настроен: нужен учебный стенд и lab-runner (docs/practice-lab.md)."
    : !user
      ? null
      : !canUseLab(user)
        ? "Терминал учебного стенда доступен только пользователям из списка допущенных."
        : null;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <nav className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
        <Link href="/practice" className="hover:text-fg">
          Практика
        </Link>
        <span>/</span>
        <span>
          Трек {c.trackOrder}. {c.track}
        </span>
      </nav>

      <header className="mt-4">
        <div className="flex flex-wrap items-center gap-3">
          <SeverityBadge severity={c.severity} />
          <span className="font-mono text-xs text-muted">Кейс #{caseNumber(c)}</span>
          {solve && (
            <span className="inline-flex items-center gap-1 text-sm text-passed">
              <CircleCheck className="size-4" /> Решён {solve.at.toLocaleDateString("ru-RU")}
            </span>
          )}
        </div>
        <h1 className="mt-3 text-3xl font-bold">{c.title}</h1>
        {c.summary && <p className="mt-2 text-muted">{c.summary}</p>}
        <div className="mt-3">
          <CaseMeta c={c} />
        </div>
        {c.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {c.tags.map((t) => (
              <span key={t} className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">
                {t}
              </span>
            ))}
          </div>
        )}
      </header>

      {c.briefHtml && (
        <section className="mt-6 rounded-2xl border border-line bg-surface p-5 md:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Siren className="size-5 text-danger" /> Что случилось
          </h2>
          <div className="prose-content mt-3" dangerouslySetInnerHTML={{ __html: c.briefHtml }} />
        </section>
      )}

      <section className="mt-6 rounded-2xl border border-line bg-surface p-5 md:p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <TerminalSquare className="size-5" /> Терминал
        </h2>
        <p className="mt-1 text-sm text-muted">
          «Начать задачу» воспроизводит аварию на стенде и открывает терминал. Когда сервис снова работает — нажмите
          «Проверить». Подсказка и решение — если совсем застряли.
        </p>
        {!user && (
          <p className="mt-3 text-sm">
            <Link href={`/login?callbackUrl=/practice/${c.slug}`} className="text-accent hover:underline">
              Войдите
            </Link>
            , чтобы открыть терминал и получить очки за кейс.
          </p>
        )}
        <LabPanel
          roadmap={PRACTICE}
          topic={c.slug}
          tasks={c.lab.tasks.slice(0, 1).map((t) => ({
            key: t.key,
            title: t.title,
            conditionHtml: t.conditionHtml,
            hint: t.hint,
            solution: t.solution,
          }))}
          solved={solve ? c.lab.tasks.slice(0, 1).map((t) => t.key) : []}
          disabled={!user}
          unavailable={unavailable}
          successText={`Инцидент закрыт! +${c.points} очков`}
          hideCounter
        />
      </section>

      <div className="mt-8 flex flex-wrap justify-between gap-3 text-sm">
        {prev ? (
          <Link href={`/practice/${prev.slug}`} className="inline-flex items-center gap-1.5 text-muted hover:text-fg">
            <ArrowLeft className="size-4" /> {prev.title}
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link href={`/practice/${next.slug}`} className="inline-flex items-center gap-1.5 text-muted hover:text-fg">
            {next.title} <ArrowRight className="size-4" />
          </Link>
        )}
      </div>
    </div>
  );
}
