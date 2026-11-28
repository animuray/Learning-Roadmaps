import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, CircleCheck, Clock, Gauge } from "lucide-react";
import type { PracticeCase, Severity } from "@/lib/practice";

const SEVERITY_STYLE: Record<Severity, string> = {
  low: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  medium: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  high: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  critical: "bg-red-500/15 text-red-600 dark:text-red-400",
};
const SEVERITY_TEXT: Record<Severity, string> = { low: "LOW", medium: "MEDIUM", high: "HIGH", critical: "CRITICAL" };

export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wide",
        SEVERITY_STYLE[severity],
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {SEVERITY_TEXT[severity]}
    </span>
  );
}

export function caseNumber(c: PracticeCase): string {
  return `${c.trackOrder}.${String(c.number).padStart(2, "0")}`;
}

export function CaseMeta({ c }: { c: PracticeCase }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      {c.minutes && (
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3.5" /> ~{c.minutes} мин
        </span>
      )}
      {c.difficulty && (
        <span className="inline-flex items-center gap-1">
          <Gauge className="size-3.5" /> {c.difficulty}
        </span>
      )}
      <span className="font-medium text-fg">+{c.points} очков</span>
    </div>
  );
}

export function CaseCard({ c, solved }: { c: PracticeCase; solved: boolean }) {
  return (
    <Link
      href={`/practice/${c.slug}`}
      className={clsx(
        "group flex flex-col rounded-2xl border bg-surface p-5 transition hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-sm",
        solved ? "border-passed/40" : "border-line",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <SeverityBadge severity={c.severity} />
        <span className="font-mono text-xs text-muted">#{caseNumber(c)}</span>
      </div>
      <h3 className="mt-3 font-semibold leading-snug group-hover:text-accent">{c.title}</h3>
      {c.summary && <p className="mt-1.5 line-clamp-3 text-sm text-muted">{c.summary}</p>}
      {c.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {c.tags.map((t) => (
            <span key={t} className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">
              {t}
            </span>
          ))}
        </div>
      )}
      <div className="mt-auto pt-4">
        <CaseMeta c={c} />
        <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-sm">
          {solved ? (
            <span className="inline-flex items-center gap-1.5 text-passed">
              <CircleCheck className="size-4" /> Решён
            </span>
          ) : (
            <span className="text-muted">Не решён</span>
          )}
          <span className="inline-flex items-center gap-1 font-medium text-accent">
            {solved ? "Открыть" : "Открыть кейс"} <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" />
          </span>
        </div>
      </div>
    </Link>
  );
}
