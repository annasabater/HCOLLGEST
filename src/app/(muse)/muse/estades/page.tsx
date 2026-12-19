import { EstadesMuse } from '@/components/muse/estades-muse';

export const dynamic = 'force-dynamic';

/** Pantalla de només lectura del compte de Muse (dades de /api/muse, sense noms). */
export default function MuseEstades() {
  return <EstadesMuse />;
}
