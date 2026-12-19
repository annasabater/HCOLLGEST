/**
 * Guarda de l'àrea de Muse (/muse i /api/muse). A més del rol, mira el compte a la
 * BD a CADA petició: si l'has desactivat o li has canviat la contrasenya des de
 * /config, deixa d'entrar a l'instant (encara que tingui la galeta de sessió).
 */
import 'server-only';
import { NextResponse } from 'next/server';
import { prisma } from '../db';
import { getSessionUserQualsevolRol } from './session';
import { esAssistent } from './assistent';
import { unauthorized } from '../http';
import type { SessionUser } from './types';

export async function usuariMuse(): Promise<SessionUser | null> {
  const user = await getSessionUserQualsevolRol();
  if (!user || !esAssistent(user)) return null;
  const u = await prisma.usuari.findUnique({
    where: { id: user.id },
    select: { actiu: true, deletedAt: true, role: true, sessionsDes: true },
  });
  if (!u || !u.actiu || u.deletedAt || u.role !== 'ASSISTENT') return null;
  if (u.sessionsDes && (user.ini ?? 0) * 1000 < u.sessionsDes.getTime()) return null;
  return user;
}

export async function authorizeMuse(): Promise<SessionUser | NextResponse> {
  const user = await usuariMuse();
  return user ?? unauthorized('Aquest compte no està actiu');
}

/** Si Muse pot veure el nom de pila dels hostes (interruptor de /config; per defecte no). */
export async function museVeuNomPila(): Promise<boolean> {
  const est = await prisma.establiment.findFirst({ select: { museNomPila: true } });
  return est?.museNomPila ?? false;
}
