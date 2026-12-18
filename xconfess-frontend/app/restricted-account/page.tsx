"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import apiClient from "@/app/lib/api/client";
import { useAuthStore } from "@/app/lib/store/authStore";

export default function RestrictedAccountPage() {
  const user = useAuthStore((state) => state.user);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);

  async function submitAppeal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || reason.trim().length < 20 || reason.trim().length > 2000) return;

    setSending(true);
    setError(null);
    try {
      await apiClient.post("/api/appeals", {
        targetType: "account",
        targetId: user.id,
        reason: reason.trim(),
      });
      setSubmitted(true);
      setReason("");
    } catch {
      setError("We could not submit your appeal. Please try again later.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-white">
      <section
        aria-labelledby="restricted-heading"
        className="rounded-xl border border-slate-700 bg-slate-900 p-6 sm:p-8"
      >
        <h1 id="restricted-heading" className="text-2xl font-semibold">
          Account access is restricted
        </h1>
        <p className="mt-4 text-slate-300">
          Your account is currently restricted for review of a potential policy
          concern. We do not display internal detection signals or reporter
          identities here.
        </p>
        <p className="mt-3 text-slate-300">
          If your notice says an appeal is available, you may request one review
          of this restriction. Reviews are handled by our support team.
        </p>

        {submitted ? (
          <p role="status" className="mt-6 text-green-300">
            Your appeal was submitted.
          </p>
        ) : user ? (
          <form onSubmit={submitAppeal} className="mt-6 space-y-4">
            <label htmlFor="appeal-reason" className="block font-medium">
              What would you like the review team to reconsider?
            </label>
            <textarea
              id="appeal-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={20}
              maxLength={2000}
              required
              rows={6}
              className="w-full rounded-md border border-slate-600 bg-slate-950 p-3 text-white"
              aria-describedby="appeal-guidance"
            />
            <p id="appeal-guidance" className="text-sm text-slate-400">
              Do not include passwords, private keys, payment details, or
              another person’s private information. A short explanation is
              enough; no evidence or identity documents are required here.
            </p>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <button
              type="submit"
              disabled={sending || reason.trim().length < 20}
              className="rounded-md bg-indigo-600 px-4 py-2 font-medium disabled:opacity-50"
            >
              {sending ? "Submitting…" : "Submit appeal"}
            </button>
          </form>
        ) : (
          <p className="mt-6 text-slate-300">
            Sign in to submit an eligible appeal.{" "}
            <Link href="/login" className="underline">Go to sign in</Link>
          </p>
        )}
      </section>
    </main>
  );
}
