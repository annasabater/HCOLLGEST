-- Enquesta de neteja per a l'hoste (enllaç amb codi propi; resposta 1..5 + comentari).
CREATE TABLE "enquesta_neteja" (
    "id" TEXT NOT NULL,
    "codi" TEXT NOT NULL,
    "estancia_id" TEXT NOT NULL,
    "tasca_neteja_id" TEXT,
    "habitacio" TEXT,
    "treballador" TEXT,
    "data_neteja" TIMESTAMP(3),
    "nom" TEXT,
    "idioma" TEXT,
    "enviada_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "puntuacio" INTEGER,
    "comentari" TEXT,
    "resposta_at" TIMESTAMP(3),
    "vista" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "enquesta_neteja_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "enquesta_neteja_codi_key" ON "enquesta_neteja"("codi");
CREATE INDEX "enquesta_neteja_estancia_id_idx" ON "enquesta_neteja"("estancia_id");
CREATE INDEX "enquesta_neteja_tasca_neteja_id_idx" ON "enquesta_neteja"("tasca_neteja_id");
CREATE INDEX "enquesta_neteja_resposta_at_idx" ON "enquesta_neteja"("resposta_at");

ALTER TABLE "enquesta_neteja" ADD CONSTRAINT "enquesta_neteja_estancia_id_fkey"
  FOREIGN KEY ("estancia_id") REFERENCES "estancia"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "enquesta_neteja" ADD CONSTRAINT "enquesta_neteja_tasca_neteja_id_fkey"
  FOREIGN KEY ("tasca_neteja_id") REFERENCES "tasca_neteja"("id") ON DELETE SET NULL ON UPDATE CASCADE;
