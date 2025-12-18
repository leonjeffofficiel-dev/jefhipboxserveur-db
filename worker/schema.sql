-- =========================================================
-- JefhipBoxServeur — schema.sql
-- Base: Cloudflare D1 (SQLite)
-- Langue: FR-CA
-- =========================================================

PRAGMA foreign_keys = ON;

-- =======================
-- UTILISATEURS
-- =======================
CREATE TABLE IF NOT EXISTS utilisateurs (
  id TEXT PRIMARY KEY,
  courriel TEXT NOT NULL UNIQUE,
  telephone TEXT,
  consentement INTEGER NOT NULL DEFAULT 0,
  plan TEXT NOT NULL DEFAULT 'gratuit',
  quota_octets INTEGER NOT NULL DEFAULT 0,
  cree_le INTEGER NOT NULL,
  dernier_acces INTEGER
);

-- =======================
-- FICHIERS
-- =======================
CREATE TABLE IF NOT EXISTS fichiers (
  id TEXT PRIMARY KEY,
  utilisateur_id TEXT NOT NULL,
  cle TEXT NOT NULL UNIQUE,
  nom TEXT NOT NULL,
  type TEXT,
  taille INTEGER NOT NULL,
  public INTEGER NOT NULL DEFAULT 1,
  prix_cad REAL NOT NULL DEFAULT 0,
  telechargements INTEGER NOT NULL DEFAULT 0,
  cree_le INTEGER NOT NULL,
  FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_fichiers_utilisateur
ON fichiers(utilisateur_id);

CREATE INDEX IF NOT EXISTS idx_fichiers_public
ON fichiers(public);

-- =======================
-- COMMANDES / PAIEMENTS
-- =======================
CREATE TABLE IF NOT EXISTS commandes (
  id TEXT PRIMARY KEY,
  utilisateur_id TEXT NOT NULL,
  montant_cad REAL NOT NULL,
  devise TEXT NOT NULL DEFAULT 'CAD',
  type TEXT NOT NULL, -- panier / abonnement / unique
  stripe_reference TEXT,
  statut TEXT NOT NULL DEFAULT 'en_attente',
  cree_le INTEGER NOT NULL,
  FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs(id)
);

-- =======================
-- ABONNEMENTS
-- =======================
CREATE TABLE IF NOT EXISTS abonnements (
  id TEXT PRIMARY KEY,
  utilisateur_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  stripe_subscription_id TEXT,
  actif INTEGER NOT NULL DEFAULT 1,
  cree_le INTEGER NOT NULL,
  FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs(id)
);

-- =======================
-- EXPORTATIONS (Dropbox, etc.)
-- =======================
CREATE TABLE IF NOT EXISTS exportations (
  id TEXT PRIMARY KEY,
  utilisateur_id TEXT NOT NULL,
  service TEXT NOT NULL, -- dropbox, autre
  statut TEXT NOT NULL DEFAULT 'en_attente',
  cree_le INTEGER NOT NULL,
  FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs(id)
);

-- =======================
-- COURRIELS CONNECTÉS
-- =======================
CREATE TABLE IF NOT EXISTS courriels (
  id TEXT PRIMARY KEY,
  utilisateur_id TEXT NOT NULL,
  service TEXT NOT NULL, -- gmail / outlook
  acces INTEGER NOT NULL DEFAULT 0,
  cree_le INTEGER NOT NULL,
  FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs(id)
);

-- =======================
-- JOURNAL D’AUDIT (sécurité)
-- =======================
CREATE TABLE IF NOT EXISTS journaux (
  id TEXT PRIMARY KEY,
  utilisateur_id TEXT,
  action TEXT NOT NULL,
  ip TEXT,
  cree_le INTEGER NOT NULL
);

-- =======================
-- STATS GLOBALES (cache)
-- =======================
CREATE TABLE IF NOT EXISTS stats (
  cle TEXT PRIMARY KEY,
  valeur INTEGER NOT NULL
);

-- Valeurs initiales
INSERT OR IGNORE INTO stats (cle, valeur) VALUES
('total_fichiers', 0),
('total_telechargements', 0),
('total_utilisateurs', 0);
