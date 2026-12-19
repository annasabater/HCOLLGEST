import { redirect } from 'next/navigation';
import { INICI_MUSE } from '@/lib/auth/assistent';

export default function MuseInici() {
  redirect(INICI_MUSE);
}
