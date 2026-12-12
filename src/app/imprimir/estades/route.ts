/**
 * Llistat d'estades per imprimir o desar com a PDF (Estades → «Imprimir / PDF»):
 *   /imprimir/estades?[desde=&fins=][&estats=EN_CURS,RESERVA,…][&ordre=][&contractes=clau,…]
 *                     [&agrupa=1][&tel=1][&doc=1][&imp=1][&format=csv][&auto=1]
 * Una fila per estada, com la llista d'Estades (amb `agrupa`, una per contracte amb les
 * ampliacions), tots els clients, i l'estat amb els colors de la llista d'Estades. Sense desde/fins: totes. `doc` només per a ADMIN/RECEPCIO.
 */
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { clientIp } from '@/lib/auth/guard';
import { ROLES_WRITE } from '@/lib/auth/rbac';
import { teVistaRestringida } from '@/lib/auth/restriccions';
import { audit } from '@/lib/audit';
import { botoTornar } from '@/lib/imprimir-tornar';
import { csvFitxer } from '@/lib/informes-despeses';
import { csvLlistat, ESTAT_LLISTAT, opcionsDeParams, type ColumnesLlistat, type FilaLlistat } from '@/lib/llistat-estades';
import { getLlistatEstades } from '@/lib/services/llistat-estades';
import { nomPropi } from '@/lib/nom-propi';

export const dynamic = 'force-dynamic';

const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dc = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '—');
const dllarg = (iso: string) => iso.split('-').reverse().join('/');
const eur = (n: number) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) redirect('/login');

  const sp = new URL(req.url).searchParams;
  const avui = new Date().toISOString().slice(0, 10);
  const o = opcionsDeParams(sp, avui);
  const restringit = teVistaRestringida(user);
  const col: ColumnesLlistat = {
    telefon: sp.get('tel') === '1',
    document: sp.get('doc') === '1' && !restringit && ROLES_WRITE.includes(user.role),
    imports: sp.get('imp') === '1',
  };
  const files = o.buit ? [] : await getLlistatEstades(restringit, o);
  const csv = sp.get('format') === 'csv';

  // Llistat amb dades personals: queda al registre (sense cap dada dels documents).
  await audit({
    usuariId: user.id,
    accio: csv ? 'DESCARREGA' : 'IMPRESSIO',
    entitat: 'llistat-estades',
    detall: { desde: o.desde, fins: o.fins, files: files.length, telefon: !!col.telefon, document: !!col.document },
    ip: clientIp(req),
  });

  const periode = o.desde || o.fins ? `${o.desde ?? ''}_${o.fins ?? ''}` : 'totes';
  if (csv) {
    return new Response(csvFitxer([csvLlistat(files, col, nomPropi)]), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="estades-${periode}.csv"`,
        'cache-control': 'no-store',
      },
    });
  }

  const clients = new Set(files.flatMap((f) => f.persones.map((p) => p.id))).size;
  const nits = files.reduce((a, f) => a + f.nits, 0);
  const cobrat = files.reduce((a, f) => a + f.cobrat, 0);

  const persones = (f: FilaLlistat) =>
    f.persones
      .map((p) => {
        const extra = [col.telefon && p.telefon ? `Tel. ${esc(p.telefon)}` : '', col.document && p.document ? esc(p.document) : '']
          .filter(Boolean)
          .join(' · ');
        return `<span class="nom">${esc(nomPropi(p.nom))}</span>${extra ? ` <span class="ext">${extra}</span>` : ''}`;
      })
      .join('<span class="g">, </span>');

  const fila = (f: FilaLlistat) => {
    const e = ESTAT_LLISTAT[f.estat];
    return `<tr><td class="hab" style="box-shadow:inset 3px 0 0 ${e.punt}">${esc(f.habitacions.join('/')) || '—'}</td>` +
      `<td${f.numero ? '' : ' class="g"'}>${esc(f.numero) || '—'}</td><td>${persones(f)}</td>` +
      `<td class="nw">${dc(f.entrada)}</td><td class="nw">${dc(f.sortida)}</td><td class="n">${f.nits}</td>` +
      `<td><span class="est" style="background:${e.fons};color:${e.text}"><i style="background:${e.punt}"></i>${e.label}</span>${f.estat === 'FIANCA' ? '<span class="sub">amb fiança</span>' : f.estat === 'DIPOSIT' ? '<span class="sub">amb dipòsit</span>' : ''}</td>` +
      `${col.imports ? `<td class="n nw">${f.cobrat ? eur(f.cobrat) : '—'}</td>` : ''}</tr>`;
  };

  const titolPeriode = o.desde || o.fins
    ? `Del <strong>${o.desde ? dllarg(o.desde) : '…'}</strong> al <strong>${o.fins ? dllarg(o.fins) : '…'}</strong>`
    : '<strong>Totes les estades</strong>';

  const html = `<!doctype html>
<html lang="ca"><head><meta charset="utf-8"><title>Estades</title>
<style>
@page { size: A4 portrait; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 11px/1.35 Arial, Helvetica, sans-serif; color: #2b2b2b; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #7a1f2b; padding-bottom: 10px; margin-bottom: 12px; }
.marca { font-size: 9.5px; font-weight: 700; letter-spacing: .28em; color: #7a1f2b; }
h1 { margin: 2px 0 0; font-size: 22px; font-weight: 600; color: #222; }
.per { text-align: right; font-size: 12px; color: #555; line-height: 1.5; }
.per small { color: #999; font-size: 10.5px; }
table { width: 100%; border-collapse: collapse; }
th { font-size: 8.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #7a1f2b; text-align: left; padding: 6px; border-bottom: 1.5px solid #7a1f2b; }
td { padding: 4px 6px; border-bottom: 1px solid #ececec; vertical-align: top; }
tbody tr:nth-child(even) td { background: #faf4f5; }
tr { break-inside: avoid; }
thead { display: table-header-group; }
.hab { text-align: center; font-weight: 700; color: #222; }
th.n, td.n { text-align: right; }
.nw { white-space: nowrap; }
.g { color: #999; }
.nom { color: #222; }
.ext { color: #777; font-size: 10px; white-space: nowrap; }
.est { display: inline-flex; align-items: center; gap: 5px; padding: 1px 7px; font-size: 10px; font-weight: 700; white-space: nowrap; }
.est i { width: 6px; height: 6px; border-radius: 50%; display: inline-block; }
.sub { display: block; margin-top: 1px; font-size: 9px; color: #777; }
tfoot td { border-top: 1.5px solid #7a1f2b; border-bottom: 0; font-weight: 700; color: #1f1f1f; padding-top: 6px; background: none !important; }
.buit { color: #888; padding: 20px 6px; }
footer { margin-top: 10px; font-size: 9.5px; color: #999; border-top: 1px solid #e4e4e4; padding-top: 6px; }
footer b { font-weight: 700; }
.barra { position: sticky; top: 0; z-index: 5; display: flex; justify-content: space-between; gap: 10px; max-width: 210mm; margin: -18px auto 12px; padding: 10px 0; background: #e9e9e9; color: #7a1f2b; }
.barra .acc { display: flex; gap: 8px; }
.barra a.b, .barra button { font: 600 14px Arial, sans-serif; padding: 9px 16px; border: 1px solid #7a1f2b; text-decoration: none; cursor: pointer; }
.barra a.b { color: #7a1f2b; background: #fff; }
.barra button { color: #fff; background: #7a1f2b; }
.barra[hidden] { display: none; }
@media print { .no-print { display: none !important; } }
@media screen {
  body { background: #e9e9e9; padding: 18px 12px; }
  .full { max-width: 210mm; margin: 0 auto; background: #fff; padding: 12mm; min-height: 297mm; box-shadow: 0 2px 14px rgba(0,0,0,.18); }
}
</style></head>
<body>
<div class="barra no-print" hidden>${botoTornar('/estancies')}<div class="acc"><a class="b" href="?${esc(sp.toString().replace(/&?auto=1/, ''))}&amp;format=csv">Excel (CSV)</a><button type="button" onclick="window.print()">Imprimir / desar PDF</button></div></div>
<div class="full">
<header>
  <div><div class="marca">HOSTAL COLL</div><h1>Estades</h1></div>
  <div class="per">${titolPeriode}<br><small>${files.length} ${files.length === 1 ? 'estada' : 'estades'} · imprès el ${dllarg(avui)}</small></div>
</header>
${files.length ? `<table>
<thead><tr><th style="width:6%;text-align:center">Hab.</th><th style="width:10%">Contracte</th><th>Clients</th><th style="width:10%">Entrada</th><th style="width:10%">Sortida</th><th class="n" style="width:6%">Nits</th><th style="width:13%">Estat</th>${col.imports ? '<th class="n" style="width:12%">Cobrat</th>' : ''}</tr></thead>
<tbody>${files.map(fila).join('')}</tbody>
<tfoot><tr><td></td><td></td><td>${files.length} ${files.length === 1 ? 'estada' : 'estades'} · ${clients} ${clients === 1 ? 'client' : 'clients'}</td><td></td><td></td><td class="n">${nits.toLocaleString('es-ES')}</td><td></td>${col.imports ? `<td class="n nw">${eur(cobrat)}</td>` : ''}</tr></tfoot>
</table>` : '<p class="buit">Cap estada amb aquests filtres.</p>'}
<footer>Com a Estades: <b style="color:#047857">verd</b> hi és · <b style="color:#0f766e">turquesa</b> hi és amb dipòsit · <b style="color:#b45309">taronja</b> hi és amb fiança · <b style="color:#be123c">vermell</b> ja no hi és · <b style="color:#0369a1">blau</b> reserva · ${o.agrupar ? 'Una fila per contracte (amb les ampliacions); nits de tot el contracte' : 'Una fila per estada, com a Estades (cada ampliació a part)'}</footer>
</div>
<script>
// La barra (Tornar / Excel / Imprimir) només quan el full s'obre sol, no dins la vista prèvia.
if (window.self === window.top) document.querySelector('.barra').hidden = false;
</script>
${sp.get('auto') === '1' ? '<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})</script>' : ''}
</body></html>`;

  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
