import { CalculadoraPreu } from '@/components/dashboard/calculadora-preu';

export const dynamic = 'force-dynamic';

/** Calculadora d'estades per a Muse: només calcula (sense pressupostos ni noms dels hostes). */
export default function MuseCalculadora() {
  return (
    <div className="space-y-4">
      <h1 className="ui-page-title font-serif text-3xl font-semibold">Calculadora d’estades</h1>
      <CalculadoraPreu apiBase="/api/muse" />
    </div>
  );
}
