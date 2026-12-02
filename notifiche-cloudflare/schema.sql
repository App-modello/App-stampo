-- Memoria del programma (Cloudflare D1). Niente telefoni, email o foto dei clienti.
-- I testi dei messaggi restano in "coda" solo finché non partono.
CREATE TABLE IF NOT EXISTS stato (salone TEXT NOT NULL, k TEXT NOT NULL, v TEXT, PRIMARY KEY (salone, k)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fatti (salone TEXT NOT NULL, chiave TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (salone, chiave)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS fatti_ts ON fatti (salone, ts);
CREATE TABLE IF NOT EXISTS lavori (salone TEXT NOT NULL, chiave TEXT NOT NULL, tipo TEXT NOT NULL, dati TEXT NOT NULL, dopo INTEGER NOT NULL, tentativi INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (salone, chiave)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS coda (id INTEGER PRIMARY KEY, salone TEXT NOT NULL, etichetta TEXT NOT NULL, uid TEXT NOT NULL, token TEXT NOT NULL, telefono TEXT NOT NULL, titolo TEXT NOT NULL, corpo TEXT NOT NULL, pagina TEXT NOT NULL, canale TEXT NOT NULL, dopo INTEGER NOT NULL, scade INTEGER NOT NULL, urgente INTEGER NOT NULL, tentativi INTEGER NOT NULL DEFAULT 0, presa INTEGER NOT NULL DEFAULT 0, UNIQUE (salone, etichetta, token));
CREATE INDEX IF NOT EXISTS coda_ordine ON coda (salone, urgente DESC, id);
CREATE TABLE IF NOT EXISTS visite (salone TEXT NOT NULL, uid TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (salone, uid)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS visite_data ON visite (salone, data);
