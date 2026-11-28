import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Shield } from "lucide-react";
import { adminConfigured, isAdmin } from "@/lib/admin";
import { AdminLoginForm } from "@/components/admin/forms";

export const metadata: Metadata = { title: "Вход в админку" };

export default async function AdminLoginPage() {
  if (await isAdmin()) redirect("/admin");
  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <div className="rounded-3xl border border-line bg-surface p-8">
        <span className="grid size-12 place-items-center rounded-xl bg-accent text-white">
          <Shield className="size-6" />
        </span>
        <h1 className="mt-4 text-2xl font-bold">Админка</h1>
        {adminConfigured() ? (
          <div className="mt-6">
            <AdminLoginForm />
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted">Админка выключена: задайте ADMIN_LOGIN и ADMIN_PASSWORD в .env.</p>
        )}
      </div>
    </div>
  );
}
