import { RecordatorisMuse } from '@/components/muse/recordatoris-muse';

export const dynamic = 'force-dynamic';

/** Recordatoris per a Muse. Les dades les porta el client de /api/muse (que comprova el compte). */
export default function MuseRecordatoris() {
  return <RecordatorisMuse />;
}
