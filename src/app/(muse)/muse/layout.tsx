import { usuariMuse } from '@/lib/auth/guard-muse';
import { MuseShell } from '@/components/muse/muse-shell';

export const dynamic = 'force-dynamic';

/** Àrea de Muse (compte ASSISTENT). El middleware ja n'ha fet fora qualsevol altre compte. */
export default async function MuseLayout({ children }: { children: React.ReactNode }) {
  const user = await usuariMuse();
  return (
    <MuseShell>
      {user ? children : (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Aquest compte no està actiu o la contrasenya ha canviat. Surt i torna a entrar.
        </p>
      )}
    </MuseShell>
  );
}
