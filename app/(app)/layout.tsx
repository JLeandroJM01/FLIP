import { QuickAddProvider } from "@/components/quick-add/quick-add-provider";
import { BottomNav } from "@/components/shell/bottom-nav";
import { Sidebar } from "@/components/shell/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { requireUser } from "@/lib/auth";
import { countPendingReview, getCatalogs } from "@/lib/data";
import { countQueued, getIngestState } from "@/lib/ingest/pause";
import Link from "next/link";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { supabase } = await requireUser();
  const [catalogs, pendingReview, ingest] = await Promise.all([getCatalogs(supabase), countPendingReview(supabase), getIngestState(supabase)]);
  const queued = ingest.paused ? await countQueued(supabase) : 0;

  return (
    <QuickAddProvider catalogs={catalogs}>
      <div className="flex min-h-dvh">
        <Sidebar pendingReview={pendingReview} />
        <main className="min-w-0 flex-1 pb-28 md:pb-10">
          {ingest.paused && (
            <Link
              href="/configuracion"
              className="flex min-h-11 items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-sm"
            >
              Lectura de correos en pausa · {queued} {queued === 1 ? "correo" : "correos"} en cola
            </Link>
          )}
          {children}
        </main>
      </div>
      <BottomNav pendingReview={pendingReview} />
      <Toaster position="top-center" />
    </QuickAddProvider>
  );
}
