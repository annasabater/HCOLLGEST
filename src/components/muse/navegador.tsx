'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

/** «‹ text ›» per anar endavant i enrere (setmana, mes, any). */
export function Navegador({ text, onAnterior, onSeguent, onAvui }: { text: string; onAnterior: () => void; onSeguent: () => void; onAvui?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={onAnterior} aria-label="Anterior" className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="min-w-40 text-center text-sm font-semibold capitalize text-slate-700">{text}</span>
      <button type="button" onClick={onSeguent} aria-label="Següent" className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50">
        <ChevronRight className="h-4 w-4" />
      </button>
      {onAvui && (
        <button type="button" onClick={onAvui} className="h-10 rounded-lg px-3 text-sm text-brand-700 underline">
          Avui
        </button>
      )}
    </div>
  );
}

/** Títol de pàgina de Muse + nota «només lectura». */
export function CapMuse({ titol, children }: { titol: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="ui-page-title font-serif text-3xl font-semibold">{titol}</h1>
        <p className="text-xs text-slate-500">Només per mirar: aquí no es pot canviar res.</p>
      </div>
      {children}
    </div>
  );
}
