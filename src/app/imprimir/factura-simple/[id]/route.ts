import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { habitacioLlibre } from '@/lib/habitacio-llibre';
import { getSessionUser } from '@/lib/auth/session';
import { PDF_CLIENT_SCRIPT } from '@/lib/pdf/client-script';
import { botoTornar } from '@/lib/imprimir-tornar';
import { carregaEdicions, edicionsBootstrap, EDICIONS_SCRIPT } from '@/lib/edicions';

export const dynamic = 'force-dynamic';

function esc(s: string | null | undefined): string {
  if (!s) return '';
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function money(n: number): string {
  return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true }) + ' €';
}
function plain(n: number): string {
  return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true });
}
function fmtDate(d: Date): string {
  return d.toLocaleDateString('ca-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) redirect('/login');

  const { id } = await ctx.params;
  const url = new URL(req.url);
  const ambCustodia = url.searchParams.get('custodia') === 'true';

  const factura = await prisma.factura.findFirst({
    where: { id, deletedAt: null },
    include: {
      linies: true,
      cobraments: true,
      rectifica: { select: { numero: true, data: true } },
      estancia: {
        include: {
          habitacio: true,
          viatgers: { where: { esTitular: true }, include: { huesped: true, habitacioSeparada: { select: { nom: true } } } },
          diposits: { where: { estat: 'EN_CUSTODIA' }, orderBy: { data: 'asc' } },
        },
      },
    },
  });
  if (!factura) return new Response('Not found', { status: 404 });

  const establiment = await prisma.establiment.findFirst();
  const edicions = await carregaEdicions('factura-simple', factura.id);
  const titular = factura.estancia.viatgers[0]?.huesped ?? null;

  // Si la fiança ja va inclosa a la base (fiancaInclosa), no la tornem a afegir
  // com a bloc de custòdia (evita duplicar-la).
  const esDiposit = factura.esDiposit;
  // Document de devolució d'un dipòsit (26009.5): també sense IVA, no és ingrés.
  const esDevolucio = esDiposit && factura.dipositDevolucioId != null;
  const nomDoc = esDevolucio ? 'Devolució de dipòsit' : 'Dipòsit';
  // Factura RECTIFICATIVA (abonament): total negatiu o enllaçada a l'original.
  const esRectificativa = !esDiposit && (factura.rectificaId != null || Number(factura.total) < 0);
  const rectificaRef = factura.rectifica
    ? `${factura.rectifica.numero.replace(/^\d{4}-/, '')} · ${fmtDate(factura.rectifica.data)}`
    : '';
  const diposits = ambCustodia && !factura.fiancaInclosa && !esDiposit ? factura.estancia.diposits : [];

  const emNom = esc(establiment?.raoSocial || establiment?.nom || 'Hostal Coll');
  const emDescriptor = esc(establiment?.poblacio ? `Casa de Hostes · ${establiment.poblacio}` : 'Casa de Hostes · Calella');
  const emTelefon = esc(establiment?.telefon ? `Tel. ${establiment.telefon}` : '');

  // Titular/NIF/adreça de l'emissor: sobreescriptura de la factura si n'hi ha,
  // si no els de l'establiment (config), si no el valor històric per defecte.
  const emTitular = esc(factura.emissorTitular || establiment?.facturaTitular || 'Elisabeth Nualart Coll');
  const emNif = esc(factura.emissorNif || `NIF ${establiment?.facturaNif || '38835174L'}`);
  const emAdreca = esc(factura.emissorAdreca || establiment?.adreca || 'C/ Sant Isidre, 54');
  const emLocalitat = esc(
    factura.emissorLocalitat ||
      [establiment?.codiPostal, establiment?.poblacio, establiment?.provincia ? `(${establiment.provincia})` : null]
        .filter(Boolean)
        .join(' ') ||
      '08370 Calella (Barcelona)',
  );

  // Client: sobreescriptura de la factura si n'hi ha, si no els de l'hoste titular.
  const clientNom = esc(
    factura.clientNom ?? (titular ? [titular.nom, titular.cognom1, titular.cognom2].filter(Boolean).join(' ') : ''),
  );
  const clientNif = esc(
    factura.clientNif ?? (titular?.numDocument ? `${titular.tipusDocument ?? 'DNI'} ${titular.numDocument}` : ''),
  );
  const clientAdreca = esc(factura.clientAdreca ?? titular?.adreca ?? '');
  const clientLocalitat = esc(
    factura.clientLocalitat ?? [titular?.codiPostal, titular?.municipi || titular?.localitat].filter(Boolean).join(' '),
  );

  // Número: només la part seqüencial, sense l'any (2026-0001 → 0001). Guardem el
  // prefix (si n'hi ha) en un data-attribute perquè el "Desar canvis" el recuperi.
  const numeroMatch = factura.numero.match(/^(\d{4}-)/);
  const numeroPrefix = esc(numeroMatch?.[1] ?? '');
  const numeroDisplay = esc(factura.numero.replace(/^\d{4}-/, ''));

  const habDates = esc(
    factura.estancia.dataEntrada && factura.estancia.dataSortida
      ? `Del ${fmtDate(factura.estancia.dataEntrada)} al ${fmtDate(factura.estancia.dataSortida)}`
      : '',
  );

  // Línies des de la base de dades (font de veritat de l'import facturat)
  const linesHtml = factura.linies.map((l) => {
    const label = esc(l.descripcio ?? l.concepte);
    // El detall desat mana sempre (encara que sigui buit). Si mai s'ha desat,
    // l'allotjament hi mostra les dates de l'estada.
    const detall = l.detall !== null
      ? esc(l.detall)
      : l.concepte === 'ALLOTJAMENT' && !label.includes('Del ') ? habDates : null;
    const qty = l.quantitat !== null && Number(l.quantitat) > 0 ? Number(l.quantitat) : 1;
    const preu = round2(Number(l.import) / qty);
    return `
    <tr class="item" data-concepte="${esc(l.concepte)}">
      <td class="c-qty"><input class="in qty" inputmode="decimal" aria-label="Quantitat" value="${esc(String(qty).replace('.', ','))}"></td>
      <td>
        <textarea class="in concept" rows="1" aria-label="Concepte">${label}</textarea>
        ${detall !== null ? `<textarea class="in detail" rows="1" aria-label="Detall">${detall}</textarea>` : ''}
      </td>
      <td class="c-amt"><input class="in price" inputmode="decimal" aria-label="Preu" value="${preu ? plain(preu) : ''}"></td>
      <td class="c-amt"><input class="in amount" inputmode="decimal" aria-label="Import" value="${Number(l.import) ? plain(Number(l.import)) : ''}"></td>
      <td class="it-del"><button class="del" type="button" aria-label="Eliminar línia">×</button></td>
    </tr>`;
  }).join('');

  // Total: suma de línies + dipòsits inclosos
  const totalLinies = round2(factura.linies.reduce((a, l) => a + Number(l.import), 0));
  const totalCobraments = round2(totalLinies + diposits.reduce((a, d) => a + Number(d.import), 0));

  // Línies de dipòsit (fiança) addicionals si s'inclou (amb custodia)
  const dipositsHtml = diposits.length > 0 ? diposits.map((d) => `
    <tr class="item" data-fianca="1" data-kr="fianca-${esc(d.id)}">
      <td class="c-qty"><input class="in qty" data-k="fianca-${esc(d.id)}-q" inputmode="decimal" aria-label="Quantitat" value="1"></td>
      <td><textarea class="in concept" data-k="fianca-${esc(d.id)}-c" rows="1" aria-label="Concepte">${esc((d.notes ?? 'Fiança') + ' ' + fmtDate(d.data))}</textarea></td>
      <td class="c-amt"><input class="in price" data-k="fianca-${esc(d.id)}-p" inputmode="decimal" aria-label="Preu" value="${esc(plain(Number(d.import)))}"></td>
      <td class="c-amt"><input class="in amount" data-k="fianca-${esc(d.id)}-a" inputmode="decimal" aria-label="Import" value="${esc(plain(Number(d.import)))}"></td>
      <td class="it-del"><button class="del" type="button" aria-label="Eliminar línia">×</button></td>
    </tr>`).join('') : '';

  const html = `<!doctype html>
<html lang="ca">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esDiposit ? nomDoc : esRectificativa ? 'Factura rectificativa' : 'Factura simplificada'} ${esc(factura.numero)} · Hostal Coll</title>
<style>
  :root{
    --ink:#2C1810;
    --slate:#3C2828;
    --muted:#7A6868;
    --line:#E5D8D5;
    --accent:#7A1F2B;
    --accent-soft:#F7EEEC;
    --warm-tint:#F5ECEC;
    --paper:#FFFCF8;
    --app:#F0ECEB;
  }
  *{ box-sizing:border-box; }
  html,body{ margin:0; }
  body{
    background:var(--app); color:var(--slate);
    font-family:"Manrope","Segoe UI",system-ui,sans-serif;
    font-size:13.5px; line-height:1.5; -webkit-font-smoothing:antialiased;
  }
  .toolbar{
    position:sticky; top:0; z-index:10;
    display:flex; align-items:center; justify-content:space-between; gap:16px;
    padding:12px 20px; background:rgba(255,252,248,.92); backdrop-filter:blur(10px);
    border-bottom:1px solid #E1D9D7;
  }
  .tb-brand{ font-family:Georgia,serif; color:var(--ink); font-size:16px; letter-spacing:.3px; }
  .tb-badge{ font-size:11px; font-weight:600; letter-spacing:1.5px; text-transform:uppercase;
    color:var(--accent); background:var(--accent-soft); border-radius:4px; padding:3px 8px; margin-left:10px; }
  .tb-actions{ display:flex; gap:10px; }
  .btn{ font:inherit; font-size:13px; line-height:1; padding:10px 15px; border-radius:9px; cursor:pointer;
        border:1px solid; transition:transform .12s ease, background .15s ease; }
  .btn:active{ transform:translateY(1px); }
  .btn.ghost{ background:#fff; color:var(--ink); border-color:var(--ink); }
  .btn.ghost:hover{ background:#F5EEEC; }
  .btn.solid{ background:var(--accent); color:#fff; border-color:var(--accent); }
  .btn.solid:hover{ background:#621829; }
  .app{ padding:24px 16px 48px; }
  .invoice{
    width:100%; max-width:820px; margin:0 auto; background:var(--paper);
    padding:52px 56px 40px; border:1px solid #EDE5E2; border-radius:3px;
    box-shadow:0 14px 44px rgba(44,24,16,.10); animation:rise .5s ease both;
  }
  @keyframes rise{ from{ opacity:0; transform:translateY(8px); } to{ opacity:1; transform:none; } }
  @media (prefers-reduced-motion:reduce){ .invoice{ animation:none; } }
  .masthead{ display:flex; justify-content:space-between; align-items:flex-start; gap:30px; }
  .brand{ font-family:Georgia,serif; font-size:42px; line-height:.95; color:var(--ink); letter-spacing:.5px; }
  .brand-sub{ font-size:10.5px; letter-spacing:3.5px; text-transform:uppercase; color:var(--accent); margin-top:9px; }
  .issuer{ text-align:right; color:var(--muted); font-size:12px; line-height:1.7; min-width:210px; }
  .rule{ position:relative; border-top:1.5px solid var(--ink); margin:22px 0 30px; }
  .rule::before{ content:""; position:absolute; top:4px; left:0; width:66px; border-top:3px solid var(--accent); }
  .head-grid{ display:flex; justify-content:space-between; align-items:flex-start; gap:40px; margin-bottom:30px; }
  .bill-to{ flex:1 1 auto; max-width:330px; }
  .eyebrow{ font-size:10px; text-transform:uppercase; letter-spacing:2px; color:var(--muted); margin-bottom:8px; }
  .client-name{ font-size:15.5px; font-weight:600; color:var(--slate); }
  .meta{ flex:0 0 auto; text-align:right; min-width:210px; }
  .meta-title{ font-family:Georgia,serif; font-size:28px; color:var(--ink); letter-spacing:1px; line-height:1; }
  .meta-badge{ display:inline-block; margin:5px 0 12px; font-size:10px; letter-spacing:2.5px; text-transform:uppercase; color:var(--accent); }
  .meta-row{ display:flex; justify-content:flex-end; align-items:baseline; gap:10px; }
  .meta-row .k{ font-size:10px; text-transform:uppercase; letter-spacing:1.5px; color:var(--muted); }
  .meta-row .v{ font-weight:600; color:var(--slate); min-width:96px; }
  table.items{ width:100%; border-collapse:collapse; }
  table.items th{
    font-size:10.5px; text-transform:uppercase; letter-spacing:1.4px; color:var(--muted);
    font-weight:600; text-align:left; padding:0 0 9px; border-bottom:1.5px solid var(--ink);
  }
  table.items th.c-amt{ text-align:right; }
  table.items th.c-qty{ text-align:center; }
  table.items td{ padding:12px 0; border-bottom:1px solid var(--line); vertical-align:top; }
  .c-qty{ width:54px; text-align:center; }
  .c-amt{ width:116px; text-align:right; padding-left:14px !important; }
  .it-del{ width:30px; }
  .concept{ font-weight:600; color:var(--slate); }
  .detail{ color:var(--muted); font-size:12.5px; margin-top:2px; }
  .summary{ margin:24px 0 0 auto; width:310px; }
  .sum-row{ display:flex; justify-content:space-between; align-items:center; padding:9px 12px; }
  .sum-row .lab{ color:var(--muted); }
  .sum-row .val{ font-weight:600; font-variant-numeric:tabular-nums; }
  .sum-row.grand{ margin-top:6px; background:var(--warm-tint); border-top:2px solid var(--accent); border-radius:4px; padding:13px 12px; }
  .sum-row.grand .lab{ color:var(--ink); font-family:Georgia,serif; font-size:16px; letter-spacing:.5px; }
  .sum-row.grand .val{ color:var(--ink); font-size:20px; }
  .iva-note{ text-align:right; font-size:10.5px; color:var(--muted); margin-top:7px; padding-right:12px; font-style:italic; }

  .footer{ display:flex; justify-content:space-between; align-items:flex-end; gap:30px; margin-top:38px; padding-top:16px; border-top:1px solid var(--line); }
  .pay{ display:grid; grid-template-columns:auto 1fr; gap:5px 12px; align-items:center; max-width:360px; }
  .pay-lab{ font-size:10px; text-transform:uppercase; letter-spacing:1.4px; color:var(--muted); }
  .note{ font-family:Georgia,serif; color:var(--ink); font-size:15px; white-space:nowrap; }
  .in{ font:inherit; color:inherit; letter-spacing:inherit; border:0; background:transparent; width:100%;
       padding:2px 4px; margin:-2px -4px; border-radius:5px; }
  textarea.in{ resize:none; overflow:hidden; line-height:1.4; white-space:pre-wrap; word-break:break-word;
       display:block; min-height:1.4em; field-sizing:content; }
  .in:focus{ outline:none; background:var(--accent-soft); box-shadow:inset 0 0 0 1px rgba(122,31,43,.3); }
  .in::placeholder{ color:#C8BFBE; }
  .v .in{ text-align:right; }
  .issuer .in{ text-align:right; }
  .qty{ text-align:center; font-variant-numeric:tabular-nums; }
  .price, .amount{ text-align:right; font-variant-numeric:tabular-nums; }
  .rate{ width:38px; text-align:center; font-variant-numeric:tabular-nums; }
  .del{ border:0; background:transparent; cursor:pointer; color:#C2BFB6; font-size:18px; line-height:1;
        width:24px; height:24px; border-radius:6px; }
  .del:hover{ background:#F1E4E0; color:#A23A2B; }
  @media screen and (max-width:680px){
    .invoice{ padding:34px 22px 30px; }
    .brand{ font-size:34px; }
    .masthead,.head-grid,.footer{ flex-direction:column; gap:18px; }
    .issuer,.meta{ text-align:left; }
    .issuer .in,.v .in,.meta-row{ text-align:left; }
    .meta-row{ justify-content:flex-start; }
    .summary{ width:100%; }
    .items-wrap{ overflow-x:auto; }
    table.items{ min-width:500px; }
  }
  /* margin:0 fa que el navegador no imprimeixi capçalera/peu (URL, data, pàgina); el marge el posa el body */
  @page{ size:A4; margin:0; }
  @media print{
    body{ background:#fff; padding:14mm; box-sizing:border-box; }
    .toolbar{ display:none !important; }
    .app{ padding:0; }
    .invoice{ box-shadow:none; border:none; border-radius:0; width:100% !important; max-width:none; padding:0; animation:none; }
    /* A la tauleta (iPad/Android) el full imprès és més estret que la pantalla:
       res pot tenir amplada mínima ni retallar, perquè si no es talla la dreta. */
    html,body{ width:auto !important; min-width:0 !important; }
    .items-wrap{ overflow:visible !important; }
    table.items{ min-width:0 !important; table-layout:fixed; }
    .c-qty{ width:40px; }
    .c-amt{ width:90px; }
    .issuer,.meta{ min-width:0; }
    .brand-sub .in{ width:100% !important; }
    .it-del,.del{ display:none !important; }
    table.items th:last-child{ display:none; }
    /* El text pot fer més salts de línia a l'ample del paper: l'alçada la decideix el contingut, no el JS de pantalla. */
    textarea.in{ height:auto !important; field-sizing:content; }
    .in:focus{ background:transparent; box-shadow:none; }
    *{ -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  }
</style>
</head>
<body>

<div class="toolbar">
  <div class="tb-brand">${botoTornar(`/factures/${id}`)}Hostal Coll<span class="tb-badge">${esDiposit ? nomDoc : esRectificativa ? 'Factura rectificativa' : ambCustodia ? 'Factura simple amb fiança' : 'Factura simple'}</span></div>
  <div class="tb-actions">
    <button id="addLine" class="btn ghost">+ Afegir línia</button>
    <button id="save" class="btn ghost" title="Desa tot el que hi ha escrit al document (queda guardat per sempre)">Desar canvis</button>
    <button id="printPdf" class="btn solid">Imprimir PDF</button>
  </div>
</div>

<div class="app">
  <div class="invoice">

    <header class="masthead">
      <div>
        <div class="brand"><input class="in" data-k="emNom" aria-label="Nom" value="${emNom}"></div>
        <div class="brand-sub"><input class="in" data-k="emDescriptor" aria-label="Descriptor" value="${emDescriptor}" style="width:280px"></div>
      </div>
      <div class="issuer">
        <input id="emTitular" class="in" aria-label="Titular" value="${emTitular}" style="color:var(--slate);font-weight:500"><br>
        <input id="emNif" class="in" aria-label="NIF" value="${emNif}"><br>
        <input id="emAdreca" class="in" aria-label="Adreça" value="${emAdreca}"><br>
        <input id="emLocalitat" class="in" aria-label="CP i Localitat" value="${emLocalitat}"><br>
        <input class="in" data-k="emTelefon" aria-label="Telèfon" value="${emTelefon}">
      </div>
    </header>

    <div class="rule"></div>

    <section class="head-grid">
      <div class="bill-to">
        <div class="eyebrow">Client</div>
        <div class="client-name"><input id="clientNom" class="in" aria-label="Nom del client" value="${clientNom}"></div>
        <div><input id="clientNif" class="in" aria-label="NIF/DNI" value="${clientNif}" placeholder="NIF / DNI (opcional)"></div>
        <div><input id="clientAdreca" class="in" aria-label="Adreça" value="${clientAdreca}" placeholder="Domicili (opcional)"></div>
        <div><input id="clientLocalitat" class="in" aria-label="Localitat" value="${clientLocalitat}" placeholder="Localitat (opcional)"></div>
      </div>
      <div class="meta">
        <div class="meta-title">Factura</div>
        <div class="meta-badge">${esDiposit ? `Simplificada · ${nomDoc}` : esRectificativa ? 'Rectificativa' : 'Simplificada'}</div>
        <div class="meta-row"><span class="k">Número</span><span class="v"><input id="numero" class="in" aria-label="Número" value="${numeroDisplay}" data-prefix="${numeroPrefix}"></span></div>
        <div class="meta-row"><span class="k">Data</span><span class="v"><input id="data" class="in" aria-label="Data" value="${fmtDate(factura.data)}" placeholder="dd/mm/aaaa"></span></div>
        ${esRectificativa ? `<div class="meta-row"><span class="k">Rectifica</span><span class="v"><input class="in" data-k="rectifica" aria-label="Factura rectificada" value="${esc(rectificaRef)}" placeholder="Nº · data"></span></div>` : ''}
        ${habitacioLlibre(factura.estancia) ? `<div class="meta-row"><span class="k">Habitació</span><span class="v"><input class="in" data-k="habitacio" aria-label="Habitació" value="${esc(habitacioLlibre(factura.estancia)!)}"></span></div>` : ''}
      </div>
    </section>

    <div class="items-wrap">
      <table class="items" id="items">
        <thead>
          <tr>
            <th class="c-qty">Cant.</th>
            <th>Concepte</th>
            <th class="c-amt">Preu (€)</th>
            <th class="c-amt">Import (€)</th>
            <th aria-hidden="true"></th>
          </tr>
        </thead>
        <tbody>
          ${linesHtml}${dipositsHtml}
        </tbody>
      </table>
    </div>

    <div class="summary">
      ${esDiposit ? `
      <div class="sum-row"><span class="lab">Base imposable</span><span class="val">${money(0)}</span></div>
      <div class="sum-row"><span class="lab">IVA</span><span class="val">—</span></div>` : ''}
      <div class="sum-row grand"><span class="lab">${esDiposit ? (esDevolucio ? 'Total retornat' : 'Total dipòsit') : 'Total'}</span><span class="val" id="total">${money(totalCobraments)}</span></div>
      ${esDiposit && !esDevolucio ? '<div class="iva-note">Dipòsit, sense IVA.</div>' : ''}
    </div>

    <footer class="footer">
      <div></div>
    </footer>

  </div>
</div>

${edicionsBootstrap('factura-simple', factura.id, edicions)}
<script>${EDICIONS_SCRIPT}</script>
<script>
  const num = v => {
    if (v == null) return 0;
    let s = String(v).trim(); if (!s) return 0;
    const hasDot = s.includes('.'), hasComma = s.includes(',');
    if (hasDot && hasComma) s = s.replace(/\\./g, '').replace(',', '.');
    else if (hasComma) s = s.replace(',', '.');
    else if (hasDot && !/^\\d+\\.\\d{1,2}$/.test(s)) s = s.replace(/\\./g, '');
    const n = parseFloat(s.replace(/[^0-9.\\-]/g, ''));
    return isNaN(n) ? 0 : n;
  };
  const money = n => n.toLocaleString('ca-ES', { minimumFractionDigits:2, maximumFractionDigits:2 }) + ' €';
  const plain = n => n.toLocaleString('ca-ES', { minimumFractionDigits:2, maximumFractionDigits:2 });

  function lineCalc(row) {
    const q = row.querySelector('.qty').value.trim();
    const p = row.querySelector('.price').value.trim();
    if (q !== '' && p !== '' && num(p) !== 0) {
      const v = num(q) * num(p);
      row.querySelector('.amount').value = v ? plain(v) : '';
    }
  }

  // Si s'escriu directament l'import, el preu unitari el segueix (import / quantitat);
  // així un recàlcul posterior (quantitat × preu) no esborra l'import escrit.
  function syncPrice(row) {
    if (!row) return;
    const q = num(row.querySelector('.qty').value) || 1;
    const a = num(row.querySelector('.amount').value);
    row.querySelector('.price').value = a ? plain(a / q) : '';
  }

  function recalc() {
    let tot = 0;
    document.querySelectorAll('.amount').forEach(a => tot += num(a.value));
    document.getElementById('total').textContent = money(tot);
  }

  // Els conceptes són textarea: creixen amb el text perquè les línies llargues
  // (p. ex. "Reducció de la factura simplificada núm. …") es vegin senceres.
  function autoGrow(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = (el.scrollHeight) + 'px';
  }
  function growAll() { document.querySelectorAll('textarea.in').forEach(autoGrow); }

  document.addEventListener('DOMContentLoaded', () => { recalc(); growAll(); });
  window.addEventListener('load', growAll);
  window.addEventListener('beforeprint', growAll);
  window.addEventListener('resize', growAll);
  if (window.matchMedia) window.matchMedia('print').addEventListener('change', growAll);

  document.addEventListener('input', e => {
    if (e.target.matches('textarea.in')) autoGrow(e.target);
    if (e.target.matches('.qty, .price')) { lineCalc(e.target.closest('.item')); recalc(); }
    else if (e.target.matches('.amount')) { syncPrice(e.target.closest('.item')); recalc(); }
  });
  // En sortir del camp (o en 'change'): recomputa la línia si cal, reformata i
  // torna a sumar el total. És una xarxa de seguretat perquè el total sempre
  // quedi correcte encara que algun event 'input' no s'hagi disparat (mòbils,
  // enganxar, autocompletar…).
  function settle(el) {
    if (!el || !el.matches) return;
    if (el.matches('.qty, .price, .amount')) {
      const row = el.closest('.item');
      if (row && el.matches('.qty, .price')) lineCalc(row);
      if (el.matches('.price, .amount')) {
        const n = num(el.value);
        el.value = n ? plain(n) : '';
      }
      recalc();
    }
  }
  document.addEventListener('blur', e => settle(e.target), true);
  document.addEventListener('change', e => settle(e.target));

  document.getElementById('addLine').addEventListener('click', () => {
    const tbody = document.querySelector('#items tbody');
    const row = document.querySelector('.item').cloneNode(true);
    row.querySelectorAll('.qty, .concept, .detail, .price, .amount').forEach(i => i.value = '');
    // Les línies noves es desen com a EXTRA (i mai com a fiança).
    row.removeAttribute('data-fianca');
    row.removeAttribute('data-kr');
    row.querySelectorAll('[data-k]').forEach(i => i.removeAttribute('data-k'));
    row.setAttribute('data-concepte', 'EXTRA');
    tbody.appendChild(row);
    autoGrow(row.querySelector('.concept'));
    row.querySelector('.concept').focus();
    recalc();
  });

  // Converteix "dd/mm/aaaa" a "aaaa-mm-dd" (ISO); si no encaixa el format, ho
  // deixa tal qual perquè el servidor ho rebutgi amb un error clar.
  function parseDataEs(s) {
    const m = String(s || '').trim().match(/^(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4})$/);
    if (!m) return s;
    const dd = m[1].length < 2 ? '0' + m[1] : m[1];
    const mm = m[2].length < 2 ? '0' + m[2] : m[2];
    return m[3] + '-' + mm + '-' + dd;
  }

  // Desa les línies (concepte + import) i la resta de camps (número, data,
  // client, emissor) a la factura de la base de dades. Les files de fiança no
  // són línies de la factura i no es desen aquí.
  document.getElementById('save').addEventListener('click', async () => {
    const btn = document.getElementById('save');
    const rows = Array.from(document.querySelectorAll('#items tbody tr.item')).filter(r => !r.hasAttribute('data-fianca'));
    const linies = rows.map(r => {
      const c = r.querySelector('.concept');
      const d = r.querySelector('.detail');
      const q = r.querySelector('.qty');
      const a = r.querySelector('.amount');
      return {
        concepte: r.getAttribute('data-concepte') || 'EXTRA',
        descripcio: (c && c.value ? c.value : '').trim(),
        detall: d ? d.value.trim() : null,
        quantitat: q && num(q.value) > 0 ? num(q.value) : null,
        import: num(a ? a.value : 0)
      };
    }).filter(l => l.descripcio || l.detall || l.import)
      .map(l => ({ concepte: l.concepte, descripcio: l.descripcio || 'Concepte', detall: l.detall, quantitat: l.quantitat, import: l.import }));
    if (!linies.length) { alert('Cal almenys una línia amb concepte o import (les línies de fiança no es desen aquí).'); return; }

    const numeroInput = document.getElementById('numero');
    const numero = (numeroInput.dataset.prefix || '') + numeroInput.value.trim();
    const body = {
      linies,
      numero,
      data: parseDataEs(document.getElementById('data').value),
      clientNom: document.getElementById('clientNom').value,
      clientNif: document.getElementById('clientNif').value,
      clientAdreca: document.getElementById('clientAdreca').value,
      clientLocalitat: document.getElementById('clientLocalitat').value,
      emissorTitular: document.getElementById('emTitular').value,
      emissorNif: document.getElementById('emNif').value,
      emissorAdreca: document.getElementById('emAdreca').value,
      emissorLocalitat: document.getElementById('emLocalitat').value,
    };

    const orig = btn.textContent;
    btn.disabled = true; btn.textContent = 'Desant…';
    try {
      const res = await fetch('/api/factures/${factura.id}', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Error desant els canvis');
      }
      // La resta del que hi ha escrit (nom, telèfon, habitació, fiances…).
      await window.desaEdicions();
      btn.textContent = 'Desat ✓';
      setTimeout(() => { btn.textContent = orig; btn.disabled = false; }, 1600);
    } catch (e) {
      alert(e && e.message ? e.message : "No s'ha pogut desar");
      btn.textContent = orig; btn.disabled = false;
    }
  });

  document.addEventListener('click', e => {
    if (e.target.classList.contains('del')) {
      if (document.querySelectorAll('.item').length > 1) {
        e.target.closest('tr').remove();
        recalc();
      }
    }
  });

</script>
<script>window.__pdfRef = ${JSON.stringify(factura.id)}; window.__pdfTitle = ${JSON.stringify(`${esDiposit ? nomDoc : esRectificativa ? 'Factura rectificativa' : 'Factura'} ${factura.numero}`)};</script>
<script>${PDF_CLIENT_SCRIPT}</script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, must-revalidate',
    },
  });
}
