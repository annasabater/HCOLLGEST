/**
 * Endpoint PÚBLIC (sense sessió) de l'enquesta de neteja, per a
 * hostalcoll.com/neteja.html. Només funciona amb el codi de l'enllaç; CORS només
 * hostalcoll.com. GET torna el nom de pila, l'habitació i la resposta (si n'hi ha);
 * POST desa o canvia la resposta.
 */
import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/http';
import { enquestaPublica, respon } from '@/lib/services/enquesta-neteja';

const ALLOW_ORIGIN = 'https://hostalcoll.com';

function withCors(res: NextResponse): NextResponse {
  res.headers.set('Access-Control-Allow-Origin', ALLOW_ORIGIN);
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type');
  res.headers.set('Vary', 'Origin');
  return res;
}

type Ctx = { params: Promise<{ codi: string }> };

export function OPTIONS() {
  return withCors(new NextResponse(null, { status: 204 }));
}

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { codi } = await ctx.params;
    const e = await enquestaPublica(codi);
    if (!e) return withCors(NextResponse.json({ error: 'No trobada' }, { status: 404 }));
    return withCors(NextResponse.json(e));
  } catch (err) {
    return withCors(handleApiError(err));
  }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { codi } = await ctx.params;
    const body = await req.json().catch(() => null);
    const okResp = await respon(codi, body);
    if (!okResp) return withCors(NextResponse.json({ error: 'No trobada' }, { status: 404 }));
    return withCors(NextResponse.json({ ok: true }, { status: 201 }));
  } catch (err) {
    return withCors(handleApiError(err));
  }
}

export const dynamic = 'force-dynamic';
