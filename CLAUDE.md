# CLAUDE.md — Hostal Coll (PMS + ERP)

Guía permanente para trabajar en este repo. El plan completo está en
[docs/PLAN.md](docs/PLAN.md). Construir **incrementalmente por fases**; no empezar
una fase sin que la anterior pase sus criterios de aceptación.

## Filosofía

App web para la gestión integral de un hostal en Cataluña: **PMS + ERP**.
Principio rector: **introducir cada dato una sola vez y reutilizarlo en todo**.
El huésped del registro policial **es** el cliente del CRM **y** el de facturación:
una sola entidad `Huesped`, una sola `Estancia`; el resto son vistas/derivados.
Prioridad: primero el **núcleo legal** (plazos de 24 h y sanciones), luego el valor económico.

## Stack y convenciones (§3)

- **Next.js (App Router) + React + TypeScript estricto** · **Prisma + PostgreSQL** ·
  **Auth JWT + RBAC** (ADMIN / RECEPCIO / CONSULTA) · **Zod** (validación compartida) ·
  **Vitest** (unit) + **Playwright** (e2e).
- TypeScript estricto; **nada de `any`**. Commits pequeños por tarea. Migraciones Prisma versionadas.
- **Toda** acción relevante escribe en `audit_log` (helper `src/lib/audit.ts`).
- Documentos de identidad y la contraseña de Mossos se guardan **cifrados** (`src/lib/crypto.ts`, AES-256-GCM).
- **Nunca** loguear credenciales de Mossos ni datos de documentos.
- UI en catalán (etiquetas oficiales en catalán); enums en MAYÚSCULAS.

## CONOCIMIENTO DE DOMINIO CRÍTICO — Mossos / legal (§2)

> No es deducible. Respétalo al pie de la letra.

- En Cataluña **NO** se usa SES.HOSPEDAJES; se usa el portal de **Mossos d'Esquadra**
  (`registreviatgers.mossos.gencat.cat`). **No hay API REST pública.**
- Integración en dos niveles:
  1. **Generador de fitxer massiu** (`.txt`): `src/lib/mossos/fitxer.ts` — motor completo.
  2. **Conector de subida** (Playwright, `src/lib/mossos/connector.ts`): PENDIENTE de selectores (§9.5).
     Mientras tanto, el flujo **"generar fichero + subida manual"** funciona solo.
- **Formato del `.txt`** (§2.2): separador `|`; los campos vacíos **conservan** su `|`;
  alfabeto occidental **con acentos** (é, ç, ñ); apellidos compuestos con **un solo espacio**;
  nombre de fichero `{file_identifier}.{seq 001-999}.txt`; codificación probable **ISO-8859-1 (latin1)**.
- **Obligatoriedad condicional** (§2.3) — implementada en `src/lib/validation/registre.ts` y
  duplicada como `validaParte` en `fitxer.ts`:
  - **RESERVA**: solo `nom`, `cognom1` y (`email` o `telefon`).
  - **CONTRACTE_EN_CURS**: identificación + personales + dirección, con:
    `cognom2` oblig. si DNI/NIF · `num_suport` oblig. si DNI/NIF o NIE ·
    documento NO oblig. si **menor de 14** · `parentesc` oblig. si menor ·
    si país=Espanya → província+municipi; si extranjero → localitat.
  - Fechas: `data_formalitzacio ≤ hoy`, `data_naixement ≤ hoy`, `data_expedicio ≤ hoy`, `data_sortida > data_entrada`.
- **Plazos (§2.4):** comunicar a Mossos en **≤ 24 h**; conservar el registro **3 años**.
- **Datos del establecimiento (seed):** `HOSTAL COLL` · Id policial `000000550` · CIF `40331905W` · Barcelona.

## Formato del fitxer massiu — CONFIRMADO (Manual v8, maig 2025)

El orden, estructura y códigos están **confirmados** con el *Manual d'instruccions de l'usuari*
v8 (mayo 2025, en `docs/mossos/`) y su anexo "Exemple fitxer .txt":
- Estructura multi-registro: **línea tipus 1** (establiment, 7 campos) + **líneas tipus 2**
  (viatger, 32 campos, con `|` final). Tipo 0 (agrupación) no se usa.
- Fechas `yyyyMMdd`, horas `HHmm`. Códigos oficiales en `src/lib/mossos/codis.ts`
  (documento D/N/P/O, sexo M/F, pago DESTI/EFECT/MOVIL/PLATF/TARJT/TRANS/TREG, contrato C/R,
  parentesco AB/BA/…). `FORMAT_CONFIRMAT = true` en `fitxer.ts`. Tests con la línea exacta del ejemplo.
- **Codificación INE/ISO**: provincia → INE 2 díg., **municipio → INE 6 díg.** (padrón INE
  completo en `src/lib/data/municipis-ine.ts`, selector provincia→municipio en el formulario vía
  `GET /api/municipis`), país → ISO 3166-1 Alfa-3. La validación bloquea la subida si algún código
  no resuelve (mensaje claro), así nunca se sube un fichero inválido.

### PENDIENTES que NO se deben inventar — preguntar (§9)

1. **`file_identifier`** real (9-10 car., en "Dades de l'establiment"; **no** es el Id policial). Se configura en `/config`.
2. **Codificación** del `.txt`: se usa **ISO-8859-1 (latin1)** (app legacy); el manual no lo explicita, verificar con el primer fichero real.
3. **Selectores/flujo del portal** para el conector Playwright (§9.5).
4. **Credenciales Mossos**: secret manager / cifradas; nunca en repo ni logs.
5. **Tarifa IEET** (Fase 3).
6. **Bizum** no tiene código propio en el manual: se mapea a `MOVIL` (pagament per mòbil).

El generador **ya produce el fichero con el formato oficial confirmado**. Aun así, **verifica el
primer fichero en el portal** antes de confiar en el envío masivo en real.

## Estructura

- `prisma/schema.prisma` — modelo de datos **completo** (todas las fases) · `prisma/seed.ts`.
- `src/lib/` — `db`, `env`, `crypto`, `audit`, `http`, `dates`, `auth/*`, `validation/*`, `mossos/*`, `services/*`.
- `src/app/api/*` — Route Handlers REST (protegidos por `authorize()`).
- `src/app/(auth)/login`, `src/app/(dashboard)/*` — UI.
- `src/components/*` — `ui/` (primitivas), `forms/`, `estancia/`, `huesped/`, `layout/`, `config/`.

## Comandos

```bash
docker compose up -d      # PostgreSQL local
pnpm db:migrate           # aplicar migraciones
pnpm db:seed              # establiment + 3 usuarios + categorías + habitaciones
pnpm dev                  # desarrollo
pnpm test                 # Vitest (escribir tests primero para §2.2/§2.3)
pnpm typecheck            # tsc --noEmit
pnpm build                # build de producción
```

## Veri*Factu (AEAT) — facturación verificable

Preparado para el sistema **Veri*Factu** (RD 1007/2023; previsto obligatorio ~2027).
- **Elección factura/recibo** (`Factura.tipusDocument`: RECIBO / FACTURA F1 / FACTURA_SIMPLIFICADA F2).
  El **recibo no es factura fiscal** y no entra en Veri*Factu; solo las facturas generan registro.
- **Registro de alta encadenado**: `src/lib/verifactu/` — `hash.ts` (huella SHA-256 con el orden de
  campos AEAT, encadenada a la huella anterior, **testeado**), `qr.ts` (QR de cotejo), `record.ts`
  (RegistroAlta completo con desglose IVA). Modelo `RegistreVerifactu` (cadena global por `createdAt`).
- **Pestaña aparte** `/verifactu`: formulario de emisión + cadena con **verificación de integridad**
  (recalcula y compara huellas). El detalle de factura muestra QR + huella + leyenda.
- **Envío a la AEAT** (servicio SOAP `RegFactuSistemaFacturacion`): implementado —
  `src/lib/verifactu/xml.ts` (RegistroAlta + envelope + parser de respuesta, **testeado**),
  `aeat-client.ts` (POST con **TLS client cert** `.pfx` desde `AEAT_CERT_PFX_PATH`/`AEAT_CERT_PASS`),
  `services/verifactu.ts → enviarRegistre` (estados ENVIAT/ACCEPTAT/ERROR + CSV). Botón "Enviar AEAT"
  en `/verifactu`. **Inactivo hasta configurar el certificado** (los registros se generan/encadenan igual).
- **Pendientes Veri*Factu** (no inventables / a confirmar):
  - **Certificado digital** (.pfx) del obligado/representante para el envío real.
  - NIF y razón social del **productor del software** (`src/lib/verifactu/software.ts`, placeholders).
  - **Namespaces/endpoint exactos** del WSDL vigente de la AEAT (constantes en `software.ts` — confirmar).
  - Tratamiento fiscal del **IEET** en el desglose (ahora va como "no sujeto" `N1` — confirmar).
  - QR/endpoint en modo **test** por defecto (`establiment.verifactuTestMode`); pasar a producción al activar.

## Estilo visual

La UI replica la identidad de la web del hostal (`../hostalcoll/index.html`):
**granate `#7A1F2B`** (toda la escala `brand-*` de Tailwind es granate), fondo crema, tipografías
**Cormorant Garamond** (titulares, `font-serif`) + **Manrope** (texto, `font-sans`) vía `next/font`.
Definido en `src/app/globals.css` (`@theme`) y `src/app/layout.tsx`.

**Estilo «nou» opcional** (/config → Estil visual, galeta `estil` por navegador, `src/lib/estil.ts`):
cuadrado, grises de hostalcoll.com, títulos Montserrat, barra lateral **clara** como el mockup
«El tauler d'ara, amb estil Tezel» (`#F8F8F8`, apartados en mayúsculas sin iconos, activo granate
con fondo gris y raya granate). Es solo CSS bajo
`html[data-estil="nou"]` en `globals.css` (variables de Tailwind + clases gancho `app-sidebar`,
`app-nav-item`, `ui-card`, `ui-card-title`, `ui-page-title`…). Sin la galeta → estilo original intacto.
Textos (como el mockup): títulos de bloque en mayúsculas pequeñas granate sin icono (`ui-card-title` y los
`h2/h3.font-serif` hechos a mano; `ui-block-icon`),
etiquetas `ui-label`, pestañas subrayadas `ui-pestanyes`/`ui-pestanya`, `ui-segmentat`, estado `ui-estat`,
etiqueta `ui-etiqueta`. Nombres TODO EN MAYÚSCULAS → «Adnan Besic» al mostrarlos (`src/lib/nom-propi.ts`).

## Estado actual

**Todas las fases (0–7) implementadas:**
- **0** Fundaciones (auth JWT + RBAC, audit, crypto, seed) · **1** Núcleo legal (form maestro §2.3,
  generador fitxer, firma, llibre, máquina de estados de envío, tauler de pendientes) ·
  **1.5** Habitacions, calendari, neteja (auto-tarea al registrar salida) ·
  **2** CRM (dedup, ficha editable, anotaciones §7, aviso "no acollir") ·
  **3** Facturación (factura/línies, tasa IEET configurable, cobros) ·
  **4** Gastos (categorías, proveedores, adjuntos, filtros) ·
- **Despeses** (`/gastos`): **solo la lista** de facturas/tiquets del período (sin pestañas; decisión
  de l'Anna, nov. 2026: el resumen y el personal ya están en Balanç y Treballadors). Arriba, una línea:
  total + nº de despeses, fianzas aparte (fuera del total), personal del período con lo pendiente
  (enlace a /personal) y «Resum i gràfics, al Balanç →». Datos de `GET /api/gastos/resum?desde&fins`
  (`src/lib/services/despeses.ts`); rangos en `src/lib/periode.ts` (testeado). **Filtre i comparació**
  (sin pestaña aparte): cercador de proveïdor/categoria/paraula (unió), «Compara» (anterior / any passat /
  rang), consultes desades ★ (model `ConsultaDespeses`, `/api/gastos/consultes`) i «Treu els filtres»; amb
  filtre surt total + diferència + gràfic i les files del període comparat. Lògica pura a
  `src/lib/filtre-despeses.ts` (testejada); UI a `components/gastos/filtre-barra.tsx` i `grafic-despeses.tsx`.
  **Balanç → «Imprimir ▾»** (`components/balanc/menu-imprimir.tsx`): període PROPI dels informes (per defecte l'any en curs;
  l'Excel del resum hi posa la pàgina), UN selector de **fiances** (per defecte Total) que val per als tres informes, i els informes:
  **resum del balanç** (Gràfics = `/imprimir/balanc`, PDF = `/api/balanc/pdf` i Excel; «sense» treu fiances/retencions) i
  **ingressos** (`/imprimir/ingressos?desde=&fins=[&fiances=][&format=csv]`: per forma de cobrament + detall, pel dia que
  entren; lògica a `src/lib/informes-ingressos.ts`, testejada), **despeses per proveïdor** (la ruta també fa per categoria) (`/imprimir/despeses-agrupades?per=&desde=&fins=[&fiances=sense|amb|tot]
  [&format=csv]`, només ADMIN; «amb» suma les fiances a part, columna Fiança, sense base ni IVA; «tot» = les dues
  taules; lògica pura i testejada a `src/lib/informes-despeses.ts`, base/IVA de `gasto-iva.ts`). Els comptes de vista
  restringida només veuen «sense». PENDENT dels informes del mockup: ingressos per forma de cobrament, fiances,
  personal, del benefici a la caixa i «imprimir-ne diversos junts». ·
  **5** Activos (alertas garantía/antigüedad, historial) + animales ·
  **6** Personal (trabajadores, ausencias, nóminas) ·
- **Compte del treballador** (`/personal/:id`): neteja y bugadería en **una sola lista** filtrada por
  un rango «des de – fins a» (con atajos mes / mes pasado / 3 meses / año / tot), resumen
  total–pagado–pendiente y marcado de pagos a tres niveles (período, concepto, línea). La bugadería
  se cobra igual que una jornada: `TascaNeteja.bugaderiaPagadaEl`. Lógica en
  `src/lib/services/compte-treballador.ts`, API `PATCH /api/treballadors/:id/compte` y export Excel
  del período en `.../compte/export`. ·
  **7** Inteligencia (dashboard financiero, alertas automáticas, buscador global).
- **Documentos de identidad**: subida CIFRADA (AES-256-GCM) de DNI/passaport en la ficha del
  huésped (`DocumentoPujat`), visualización autorizada+auditada y borrado lógico —
  `POST /api/huespedes/:id/documents`, `GET/DELETE /api/documents/:id`, `storage.saveEncryptedUpload`.
- **OCR de documento (autorrelleno)**: escáner cliente (tesseract.js, sin credenciales) que lee la
  **zona MRZ** del DNI/NIE (TD1) y pasaporte (TD3) con validación de dígitos de control, y autorrellena
  el formulario maestro (nom, cognoms, document, naixement, sexe, nacionalitat). Núcleo en
  `src/lib/ocr/mrz.ts` (puro, testeado con vectores ICAO); UI en `src/components/ocr/document-scanner.tsx`.
- **Ressenyes de Google** (`/ressenyes`, model `Ressenya`; ≠ `Valoracio`, que és privada): entren
  PENDENT i es publiquen/amaguen/destaquen/ordenen per a hostalcoll.com via
  `GET /api/public/ressenyes` (CORS hostalcoll.com). El text **no s'edita mai**, i la web ha de mostrar
  sempre la nota real + total + enllaç de Google (`Establiment.google*`) — transparència (Omnibus).
  La web (`../hostalcoll/index.html`, `loadGestioReviews`) les afegeix DAVANT de les 13 estàtiques
  (que es mantenen, traduïdes; decisió de l'Anna). No hi entris les 13 estàtiques a gestio: sortirien duplicades.
  En donar-ne d'alta una es tradueix sola a es/ca/en/fr (`services/traduccio-ressenya.ts`, Claude amb
  sortida JSON; `claude-opus-5-5` amb recanvi a `claude-sonnet-4-6`) i la web la mostra en l'idioma triat.
  Botó «Tradueix» per reintentar (`POST /api/ressenyes/:id/tradueix`). La clau del `.env` local no és vàlida.
  Les 13 de la web ja són a gestio (font WEB, `scripts/importa-ressenyes-web.ts`); la web mostra NOMÉS les de
  gestio (l'HTML és reserva). **Sincronització nocturna** (`/api/cron/ressenyes-google`, 03:00 UTC):
  Business Profile API amb OAuth propi (`/api/ressenyes/google/connect`, scope business.manage, token xifrat a
  `Establiment.googleBusinessTokenEnc`). Les noves entren PENDENT i traduïdes (mai es publiquen soles: decisió
  de l'Anna); s'aparellen amb les WEB per autor+estrelles; actualitza nota/total. PENDENT: aprovació de Google.
  Pop-up al panell (`components/dashboard/ressenya-popup.tsx`) per ressenyes noves i valoracions no llegides. Fase 1: alta manual. PENDENT: sincronització amb la Business
  Profile API (cal aprovació de Google).
- **Repartir per mesos un pagament ja fet** (sense tocar la factura): botó «Repartir per mesos» a cada
  pagament de l'estada (`components/factura/repartir-pagament.tsx`, `PUT/GET /api/cobraments/:id/periodes`) i
  pàgina `/balanc/repartir` (avís al Balanç) amb els pagaments d'estades de >1 mes sense repartir i
  «Reparteix-ne N automàticament» (`services/repartiment-cobraments.ts`). **Sempre automàtic, sense preguntar**
  (decisió de l'Anna): ≤31 nits o pagament de tota l'estada → per nits de cada mes; estada llarga pagada a
  trossos → cada pagament cobreix les nits següents a les dels anteriors (`periodesCoberts` a `lib/repartiment.ts`,
  preu = max(calculadora, pagat+previstos), o el pagat si l'estada ja ha acabat). Editar l'import el refà sol. Canviar l'import d'un pagament en
  treu el repartiment. Només afecta Balanç/tauler; el llibre d'IVA va per la data de la factura.
- **Recordatoris + WhatsApp** (`/recordatoris`, model `Recordatori`; ≠ `Avis`, que és la llista de no admissió):
  data, «es repeteix» (un cop / cada N setmanes-mesos-anys), dies d'avís. Surten al tauler des del primer avís
  fins a «Fet» (si es repeteix, es crea el següent) o «Recorda-m'ho en 3 dies». Lògica pura i testejada a
  `src/lib/recordatoris.ts`. **Hora pròpia** opcional (`Recordatori.hora` «HH:MM»): si en té, NO va al resum
  del matí sinó que avisa (push + WhatsApp) a aquella hora els dies d'avís, un cop per dia (`avisatDia`), i el
  Calendar posa l'esdeveniment a aquella hora. Com que Vercel Hobby només fa un cron al dia, el crida cada minut
  **Supabase** (`pg_cron` job `recordatoris-hora` + `pg_net` → `/api/cron/recordatoris-hora`; la clau és a Vault
  `cron_hora_secret` i ha de coincidir amb `CRON_HORA_SECRET` de Vercel i GitHub: si es canvia, als tres llocs).
  Configurat a mà a la BD de producció (no és cap migració Prisma). El GitHub Action queda només manual (el
  `schedule` de GitHub no arrencava; no el tornis a posar o els avisos podrien sortir dos cops). **Resum del matí per WhatsApp** (`/api/cron/whatsapp-diari`, 08:00 UTC, un cop al
  dia): recordatoris del dia + sortides avui/demà + cobraments a punt (com el pop-up) + opinions noves. Envia
  amb **CallMeBot** (`src/lib/whatsapp.ts`; un o més números, cadascun amb la seva clau xifrada a
  `Establiment.whatsappDestinataris`, mai als logs), configurat a /config → WhatsApp (bot sovint «ple»).
  **Notificacions push** (Web Push, `src/lib/push.ts`, `public/sw.js`, model `PushSubscripcio`, claus VAPID a
  Vercel): el mateix resum del matí + avís al moment de ressenyes/valoracions noves. S'activen des de cada mòbil
  a /config (iPhone: abans «Afegir a la pantalla d'inici»; `manifest.webmanifest`). **Google Calendar**
  (`src/lib/google-calendar.ts`, scope `calendar.app.created`: només el calendari «Hostal Coll · Recordatoris»
  que crea l'app): cada recordatori pendent és un esdeveniment a les 9:00 amb els avisos (màx. 28 dies abans);
  Fet/esborrat el treu. L'OAuth torna per `/api/ressenyes/google/callback` amb `state=hcoll-calendari` (adreça
  ja registrada a Google Cloud). Cal la «Google Calendar API» activada al projecte.
- **Estades en curs** (Tauler, `components/dashboard/estades-en-curs.tsx`; substitueix l'antic quadre «Pròrrogues i
  sortides»): totes les estades que ja han entrat i no han sortit, amb una línia del temps de la pròrroga (model
  `ProrrogaEvent`: PREGUNTAT, NO_CONTESTA, RECORDATORI, APLACAT, SI, NO, NOTA). Es proposa preguntar 18 dies abans
  (≥20 nits, comptant tota la cadena d’ampliacions) o 3 (curtes), però es pot fer quan es vulgui. Si ja ha allargat, surt l’última ampliació (encara que no hagi començat) amb la història de tota la cadena i un pas «Ha allargat». Lògica pura `situacioEstada`/`dataProposadaProrroga` a
  `src/lib/prorroga.ts`; API `POST/DELETE /api/estancies/:id/prorroga`. **Pop-up al tauler** «Toca preguntar si
  vol allargar» (`components/dashboard/prorroga-popup.tsx`): les estades en situació TOCA, un cop al dia per estada
  (localStorage); «Preguntar» obre l'estada a Estades en curs amb el WhatsApp a punt (event `hcoll:preguntar-prorroga`).
- **Neteja · Planificació** (pestanya a /neteja): el full «per setmanes» com el de paper. Model
  `NetejaPlanificada` (dia + habitació + sortida/manteniment + observació; NO compta per pagar) i `NotaNeteja`
  (observació del DIA o de la SETMANA = dilluns). Si un dia té TascaNeteja (desada al «Full del dia»), la feta mana.
  «Repetir la setmana passada» copia dies i habitacions +7 dies (sortida només si aquell dia marxa algú). El
  «Full del dia» surt proposat amb la planificació però no es desa fins a «Desar full». Full imprès A4:
  `/imprimir/neteja?desde&fins`. Lògica pura a `src/lib/neteja-planificacio.ts` (testejada), servei
  `services/neteja-planificacio.ts`, API `/api/neteja/planificacio`, `/api/neteja/notes`.
- **Deure i Haver** (`/balanc/deure-haver`): registre de la CAIXA i del BANC (Deure = entra, Haver = surt,
  saldo fila a fila). Surt sol dels cobraments, dipòsits (rebuts i tornats) i despeses per forma de pagament
  (efectiu → caixa; targeta/transferència/Bizum → banc; «Altres» no hi entra i s'avisa). A mà (`MovimentTresoreria`):
  saldo inicial/arqueig, traspassos caixa↔banc i altres entrades/sortides (p. ex. personal, que no porta forma de
  pagament). Càlcul pur a `src/lib/tresoreria.ts` (testejat), servei `services/tresoreria.ts`, API `/api/tresoreria`.
- **Pressupost per WhatsApp** (`/pressupostos/:id` → bloc «Enviar per WhatsApp», i columna a la llista):
  `Pressupost.telefon/entrada/sortida/whatsappEnviatEl`. Les dates venen soles de la calculadora del tauler
  (entrada del 1r tram, sortida de l'últim) o de l'estada enllaçada; el telèfon, del titular. Text per defecte
  fix per idioma (`src/lib/pressupost-whatsapp.ts`, testejat; sense «en PDF» ni «Vàlid fins al»: decisió de
  l'Anna). wa.me no pot adjuntar fitxers: al mòbil «Compartir amb el PDF» (Web Share amb el PDF de
  `GET /api/pressupostos/:id/pdf`, fet al servidor amb `lib/pdf/pressupost.ts`); a l'ordinador, «Descarregar el PDF».
  No s'envia res sol: només s'anota quan s'obre (`POST …/whatsapp`, audit ENVIAMENT sense telèfon ni text).
- **Ficha PDF firmable**: `GET /api/estancies/:id/fitxa-pdf` genera el model "Registre de persones
  allotjades" (pdf-lib) amb les dades dels viatgers i la **signatura capturada incrustada** (o una
  línia per signar a mà). Botó "Fitxa PDF" al detall de l'estada. Generador a `src/lib/pdf/fitxa.ts`.
- **Compte de Muse** (rol `ASSISTENT`, usuari `muse@hostalcoll.com`, /config → «Compte de Muse»): perquè l'agent Muse
  de Meta entri a gestió. **LLISTA BLANCA**: només `/muse/*` i `/api/muse/*` — Recordatoris i Calculadora d'estades, i de
  NOMÉS LECTURA Estades en curs, Calendari, Ocupació, Neteja (sense qui la fa) i Balanç (només totals; `services/muse-vistes.ts`
  copia camp a camp el permès)
  (`src/lib/auth/assistent.ts`, testejat; middleware). `ASSISTENT` NO és a `ROLES_ALL` i `getSessionUser()` el tracta com a
  no autenticat → cap pàgina/API de fora li dona dades. `guard-muse.ts` mira el compte a la BD a cada petició (desactivar o
  canviar la contrasenya el fa fora a l'instant: `Usuari.sessionsDes` + claim `ini` del JWT). Dades netes al servidor
  (`services/muse.ts`): mai cognoms, documents, telèfons, imports ni contractes; recordatoris d'estada «Hab. X · …» i
  només de lectura; no pot esborrar ni fer pressupostos. Nom de pila només amb `Establiment.museNomPila` (per defecte no;
  decisió de l'Anna: preguntar abans a la DPO). Contrasenya generada, es mostra un sol cop.
- **Desplegament**: veure `DEPLOY.md` (Vercel + Supabase). `vercel-build` aplica `prisma migrate deploy`
  automàticament. Diagnòstic a `GET /api/health` (BD, taules, seed, env). `handleApiError` distingeix
  BD no migrada (503) i config incompleta (503) de l'error 500 genèric.
- **Mossos**: formato del fitxer massiu **CONFIRMADO** con el manual v8 (estructura tipus 1+2,
  códigos, fechas, INE municipios/provincias + ISO países). Pendiente solo: `file_identifier` real,
  conector de subida §9.5 (selectores) y verificar el primer fichero en el portal.
- **Pendientes** (anotados): export **Excel/PDF** (hay CSV de llibre); Veri*Factu producció (cert .pfx).

## Build (Windows)

`pnpm build` usa `scripts/build.mjs`, que **reintenta** automáticamente solo ante el bloqueo
transitorio de ficheros de `.next` por antivirus/OneDrive (no ante errores reales de código).
Solución de raíz recomendada (una vez, PowerShell admin):
`Add-MpPreference -ExclusionPath 'C:\Users\LENOVO\hostalcoll_gestion'`. En Vercel (Linux) no aplica.
`pnpm build:next` ejecuta `next build` directo (sin reintento).
