-- Compte de l'assistent (Muse): rol restringit, invalidació de sessions i interruptor del nom de pila.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ASSISTENT';

ALTER TABLE "usuari" ADD COLUMN "sessions_des" TIMESTAMP(3);

ALTER TABLE "establiment" ADD COLUMN "muse_nom_pila" BOOLEAN NOT NULL DEFAULT false;
