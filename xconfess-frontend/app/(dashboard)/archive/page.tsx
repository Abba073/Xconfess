"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import apiClient from "@/app/lib/api/client";
import { useAuth } from "@/app/lib/hooks/useAuth";

type ArchiveItem = {
  id: string;
  message: string;
  createdAt: string;
  status: string;
  expiresAt: string | null;
  isArchived: boolean;
  isHidden: boolean;
  deletedAt: string | null;
};

type ArchiveResponse = {
  data: ArchiveItem[];
  meta: { total: number; page: number; limit: number; totalPages: number };
};

export default function ArchivePage() {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const [archive, setArchive] = useState<ArchiveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadArchive = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.get<ArchiveResponse>(
        "/api/users/archive",
        { params: { page: 1, limit: 25 } },
      );
      setArchive(response.data);
    } catch {
      setError("Could not load your archive.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
      return;
    }
    if (isAuthenticated) void loadArchive();
  }, [isAuthenticated, isLoading, loadArchive, router]);

  if (isLoading || loading) {
    return <p role="status">Loading your archive...</p>;
  }
  if (!isAuthenticated) return null;
  if (error) {
    return (
      <div role="alert">
        <p>{error}</p>
        <button type="button" onClick={() => void loadArchive()}>
          Retry
        </button>
      </div>
    );
  }
  if (!archive || archive.data.length === 0) {
    return <p>No archived or expired confessions.</p>;
  }

  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-2xl font-bold">My archive</h1>
      <p className="mt-2 text-sm text-zinc-500">
        Only your account can view this private archive.
      </p>
      <div className="mt-6 space-y-4">
        {archive.data.map((item) => (
          <article key={item.id} className="rounded-lg border p-4">
            <p>{item.message}</p>
            <p className="mt-2 text-xs text-zinc-500">
              {item.isArchived
                ? "Archived"
                : item.status === "expired"
                  ? "Expired"
                  : "Published"}
              {item.expiresAt &&
                ` · Expires ${new Date(item.expiresAt).toLocaleString()}`}
            </p>
          </article>
        ))}
      </div>
    </main>
  );
}
