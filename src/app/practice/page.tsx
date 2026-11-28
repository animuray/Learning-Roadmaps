import type { Metadata } from "next";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { ArrowRight, Siren, TerminalSquare, Trophy } from "lucide-react";
import { db } from "@/db";
import { incidentSolves } from "@/db/schema";
import { getCases, getTracks, SEVERITY_POINTS } from "@/lib/practice";
import { getCurrentUser } from "@/lib/session";
import { CaseCard, SeverityBadge } from "@/components/practice/case-card";
import { ProgressBar } from "@/components/progress-bar";

export const metadata: Metadata = { title: "Практика" };

export default async function PracticePage() {
  const user = await getCurrentUser();
  const solvedRows = user
    ? await db
        .select({ slug: incidentSolves.caseSlug, points: incidentSolves.points })
        .from(incidentSolves)
        .where(eq(incidentSolves.userId, user.id))
    : [];
  const solved = new Set(solvedRows.map((r) => r.slug));
  const cases = getCases();
  const tracks = getTracks();
  const earned = solvedRows.reduce((s, r) => s + r.points, 0);
  const available = cases.reduce((s, c) => s + c.points, 0);
  const solvedCount = cases.filter((c) => solved.has(c.slug)).length;
  const next = cases.find((c) => !solved.has(c.slug));

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <section className="grid gap-6 rounded-3xl border border-line bg-surface p-6 md:grid-cols-[minmax(0,1fr)_320px] md:p-8">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            <Siren className="size-3.5" /> Дежурство
          </div>
          <h1 className="mt-3 text-3xl font-bold">Практика: разбор инцидентов</h1>
          <p className="mt-2 max-w-2xl text-muted">
            На сервере что-то сломалось: сайт отдаёт 502, диск забит, база не принимает подключения. У вас есть описание
            аварии и настоящий терминал. Найдите причину и восстановите сервис — проверка смотрит на состояние системы, а
            не на команды, так что подойдёт любое рабочее решение.
          </p>
          <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
            <li className="flex items-center gap-2">
              <TerminalSquare className="size-4 text-accent" /> Терминал прямо на странице
            </li>
            <li className="flex items-center gap-2">
              <Trophy className="size-4 text-accent" /> {SEVERITY_POINTS.low}–{SEVERITY_POINTS.critical} очков за кейс
            </li>
            <li className="flex items-center gap-2">
              <Siren className="size-4 text-accent" /> Чем критичнее, тем дороже
            </li>
          </ul>
        </div>

        <div className="flex flex-col rounded-2xl bg-surface-2 p-5">
          {user ? (
            <>
              <div className="text-sm text-muted">Ваше дежурство</div>
              <div className="mt-1 text-2xl font-bold">
                {solvedCount} <span className="text-base font-normal text-muted">из {cases.length} кейсов</span>
              </div>
              <ProgressBar value={cases.length ? Math.round((solvedCount / cases.length) * 100) : 0} className="mt-3 bg-surface" />
              <div className="mt-2 text-sm">
                <b>{earned}</b> <span className="text-muted">из {available} очков</span>
              </div>
            </>
          ) : (
            <>
              <div className="font-medium">Войдите, чтобы решать кейсы</div>
              <p className="mt-1 text-sm text-muted">Терминал стенда и очки в рейтинге — после входа.</p>
            </>
          )}
          {next && (
            <div className="mt-auto pt-5">
              <div className="flex items-center gap-2 text-xs text-muted">
                Следующий: <SeverityBadge severity={next.severity} />
              </div>
              <div className="mt-1 text-sm font-medium">{next.title}</div>
              <Link
                href={user ? `/practice/${next.slug}` : `/login?callbackUrl=/practice/${next.slug}`}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                {solvedCount ? "Продолжить" : "Принять первый вызов"} <ArrowRight className="size-4" />
              </Link>
            </div>
          )}
        </div>
      </section>

      {tracks.map((track) => {
        const done = track.cases.filter((c) => solved.has(c.slug)).length;
        return (
          <section key={track.title} className="mt-10">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-semibold">
                <span className="text-muted">Трек {track.order}.</span> {track.title}
              </h2>
              <span className="text-sm text-muted">
                {done} из {track.cases.length} решено
              </span>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {track.cases.map((c) => (
                <CaseCard key={c.slug} c={c} solved={solved.has(c.slug)} />
              ))}
            </div>
          </section>
        );
      })}

      {cases.length === 0 && <p className="mt-10 text-muted">Кейсов пока нет.</p>}

      <p className="mt-10 text-sm text-muted">
        Очки за кейсы идут в{" "}
        <Link href="/leaderboard" className="text-accent hover:underline">
          рейтинг
        </Link>{" "}
        и считаются один раз. Решённый кейс можно пройти заново — стенд готовится кнопкой «Начать задачу».
      </p>
    </div>
  );
}
