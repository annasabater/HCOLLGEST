/**
 * Acceso a la sesión actual desde Server Components y Route Handlers.
 */
import 'server-only';
import { cookies } from 'next/headers';
import { verifySessionToken } from './jwt';
import { SESSION_COOKIE, type SessionUser } from './types';

/** La sessió tal com és, sigui quin sigui el rol (també el compte de Muse). */
export async function getSessionUserQualsevolRol(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

/**
 * L'usuari de la sessió per a la resta de gestió. El compte de Muse (ASSISTENT)
 * hi compta com a NO autenticat: segona barrera, a més del middleware, perquè cap
 * pàgina ni API fora de /muse li doni dades. L'àrea de Muse fa servir `guard-muse`.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const user = await getSessionUserQualsevolRol();
  if (!user || user.role === 'ASSISTENT') return null;
  return user;
}
