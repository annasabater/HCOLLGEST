-- Pressupost en dues versions: el del client (linia_pressupost, com fins ara) i el
-- DETALL per a nosaltres (linia_pressupost_detall). Els que ja hi ha comencen amb
-- el detall igual que el del client.
ALTER TABLE "pressupost"
  ADD COLUMN "base_detall"  DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN "iva_detall"   DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN "total_detall" DECIMAL(10,2) NOT NULL DEFAULT 0,
  -- Quina versió es va enviar per WhatsApp ("client" / "detall"); es pot enviar qualsevol.
  ADD COLUMN "whatsapp_versio" TEXT;

CREATE TABLE "linia_pressupost_detall" (
    "id" TEXT NOT NULL,
    "pressupost_id" TEXT NOT NULL,
    "descripcio" TEXT NOT NULL,
    "import" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "linia_pressupost_detall_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "linia_pressupost_detall_pressupost_id_idx" ON "linia_pressupost_detall"("pressupost_id");

ALTER TABLE "linia_pressupost_detall"
  ADD CONSTRAINT "linia_pressupost_detall_pressupost_id_fkey"
  FOREIGN KEY ("pressupost_id") REFERENCES "pressupost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Còpia inicial: detall = client (mateixes línies, en el mateix ordre, i mateixos totals).
INSERT INTO "linia_pressupost_detall" ("id", "pressupost_id", "descripcio", "import", "created_at", "updated_at")
SELECT 'd' || md5(random()::text || l."id"), l."pressupost_id", l."descripcio", l."import", l."created_at", CURRENT_TIMESTAMP
FROM "linia_pressupost" l;

UPDATE "pressupost" SET "base_detall" = "base", "iva_detall" = "iva", "total_detall" = "total";
