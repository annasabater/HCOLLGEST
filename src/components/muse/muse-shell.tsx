'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';

const MENU = [
  { href: '/muse/recordatoris', label: 'Recordatoris' },
  { href: '/muse/calculadora', label: 'Calculadora d’estades' },
  { href: '/muse/estades', label: 'Estades en curs' },
  { href: '/muse/calendari', label: 'Calendari' },
  { href: '/muse/ocupacio', label: 'Ocupació' },
  { href: '/muse/neteja', label: 'Neteja' },
  { href: '/muse/balanc', label: 'Balanç' },
];

/** Marc de l'àrea de Muse: només les seves pantalles al menú i sortir. */
export function MuseShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  async function surt() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="flex min-h-screen flex-wrap bg-[#FBF7F1] font-sans text-slate-800">
      <nav aria-label="Menú de Muse" className="flex w-full flex-col gap-1.5 border-b border-[#ece4da] bg-white p-4 md:min-h-screen md:w-60 md:border-b-0 md:border-r">
        <span className="font-serif text-2xl font-bold text-brand-700">Hostal Coll</span>
        <span className="mb-3 self-start rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800">
          Compte de Muse · restringit
        </span>
        {MENU.map((m) => {
          const actiu = pathname === m.href || pathname.startsWith(`${m.href}/`);
          return (
            <Link
              key={m.href}
              href={m.href}
              aria-current={actiu ? 'page' : undefined}
              className={cn('rounded-lg px-3 py-2.5 text-[15px]', actiu ? 'bg-brand-50 font-semibold text-brand-700' : 'text-slate-700 hover:bg-slate-50')}
            >
              {m.label}
            </Link>
          );
        })}
        <div className="hidden flex-1 md:block" />
        <p className="mt-3 text-xs leading-relaxed text-slate-500">La resta de gestió no és per a aquest compte.</p>
        <button type="button" onClick={surt} className="self-start py-2 text-sm text-slate-500 underline hover:text-slate-700">
          Sortir
        </button>
      </nav>
      <main className="min-w-0 flex-[999_1_560px] p-5 md:p-8">{children}</main>
    </div>
  );
}
