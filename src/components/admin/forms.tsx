"use client";

import { useActionState, useState } from "react";
import { adminLogin, createCourse, createTopic, deleteCourse, saveFile, type SaveState } from "@/app/actions/admin";

const input = "w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm outline-none focus:border-accent";
const primary =
  "rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60";

export function AdminLoginForm() {
  const [state, action, pending] = useActionState(adminLogin, null);
  return (
    <form action={action} className="space-y-3">
      <input name="login" required placeholder="Логин" autoComplete="username" className={input} />
      <input name="password" type="password" required placeholder="Пароль" autoComplete="current-password" className={input} />
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
      <button disabled={pending} className={`${primary} w-full`}>
        {pending ? "Вхожу…" : "Войти"}
      </button>
    </form>
  );
}

export function CreateCourseForm() {
  const [state, action, pending] = useActionState(createCourse, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input name="title" required placeholder="Название, например «Linux для начинающих»" className={input} />
      <input name="slug" placeholder="Адрес (латиницей), по умолчанию из названия" className={input} />
      <textarea name="description" rows={2} placeholder="Короткое описание для каталога" className={`${input} sm:col-span-2`} />
      {state?.error && <p className="text-sm text-danger sm:col-span-2">{state.error}</p>}
      <div className="sm:col-span-2">
        <button disabled={pending} className={primary}>
          {pending ? "Создаю…" : "Создать курс"}
        </button>
      </div>
    </form>
  );
}

export function CreateTopicForm({ slug, sections }: { slug: string; sections: string[] }) {
  const [state, action, pending] = useActionState(createTopic.bind(null, slug), null);
  const [section, setSection] = useState(sections[sections.length - 1] ?? "");
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3">
      <input name="title" required placeholder="Название темы" className={input} />
      <select name="section" value={section} onChange={(e) => setSection(e.target.value)} className={input}>
        {sections.map((s) => (
          <option key={s} value={s}>
            Раздел: {s}
          </option>
        ))}
        <option value="">Новый раздел…</option>
      </select>
      {section === "" ? <input name="newSection" placeholder="Название нового раздела" className={input} /> : <span />}
      {state?.error && <p className="text-sm text-danger sm:col-span-3">{state.error}</p>}
      <div className="sm:col-span-3">
        <button disabled={pending} className={primary}>
          {pending ? "Создаю…" : "Добавить тему"}
        </button>
      </div>
    </form>
  );
}

/** Удаление курса: кнопка активна, только когда введён адрес курса. */
export function DeleteCourseForm({ slug, title }: { slug: string; title: string }) {
  const [state, action, pending] = useActionState(deleteCourse.bind(null, slug), null);
  const [confirm, setConfirm] = useState("");
  return (
    <form action={action} className="space-y-3">
      <p className="text-sm">
        Курс «{title}» пропадёт из каталога и «Моего обучения». Прогресс учеников в базе сохранится. Курс из репозитория
        можно будет восстановить, созданный в админке — удаляется насовсем.
      </p>
      <label className="block text-sm">
        Для подтверждения введите адрес курса <code className="rounded bg-surface-2 px-1">{slug}</code>
        <input
          name="confirm"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="off"
          className={`${input} mt-1`}
        />
      </label>
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
      <button
        disabled={pending || confirm.trim() !== slug}
        className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {pending ? "Удаляю…" : "Удалить курс"}
      </button>
    </form>
  );
}

export function FileEditor({ slug, path, initial }: { slug: string; path: string; initial: string }) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [state, action, pending] = useActionState(async (prev: SaveState, fd: FormData) => {
    const r = await saveFile(slug, path, prev, fd);
    if (r?.ok) setSaved(String(fd.get("text") ?? ""));
    return r;
  }, null);
  const dirty = text !== saved;
  return (
    <form action={action}>
      <textarea
        name="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
        className="h-[70vh] w-full resize-y rounded-xl border border-line bg-surface-2 p-4 font-mono text-[13px] leading-relaxed outline-none focus:border-accent"
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button disabled={pending || !dirty} className={primary}>
          {pending ? "Сохраняю…" : "Сохранить"}
        </button>
        {dirty ? (
          <span className="text-sm text-muted">Есть несохранённые изменения</span>
        ) : (
          state?.ok && <span className="text-sm text-passed">Сохранено — изменения уже на сайте</span>
        )}
      </div>
      {state?.error && <p className="mt-2 text-sm text-danger">{state.error}</p>}
      {state?.warnings && state.warnings.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          {state.warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </form>
  );
}
