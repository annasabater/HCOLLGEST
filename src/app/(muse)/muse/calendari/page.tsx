import { SetmanaMuse } from '@/components/muse/setmana-muse';

export const dynamic = 'force-dynamic';

/** Pantalla de només lectura del compte de Muse (dades de /api/muse, sense noms). */
export default function MuseCalendari() {
  return <SetmanaMuse vista="calendari" />;
}
