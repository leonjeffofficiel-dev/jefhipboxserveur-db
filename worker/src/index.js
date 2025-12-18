/* =========================================================
   JefhipBoxServeur — Cloudflare Worker API
   Tech: Hono + D1 + R2 + KV
   Langue: FR-CA
   ========================================================= */

import { Hono } from "hono";

const app = new Hono();

/* =======================
   UTILS
   ======================= */
function json(c, status, data) {
    return c.json(data, status);
}

function now() {
    return Date.now();
}

function uid() {
    return crypto.randomUUID();
}

function getIP(c) {
    try {
        return c.req.header("CF-Connecting-IP") || "";
    } catch (e) {
        return "";
    }
}

/* =======================
   CORS (simple)
   ======================= */
app.use("*", async(c, next) => {
    c.header("Access-Control-Allow-Origin", c.env.FRONTEND_URL);
    c.header("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS");
    c.header("Access-Control-Allow-Headers", "Content-Type");
    if (c.req.method === "OPTIONS") return c.text("", 204);
    await next();
});

/* =======================
   SANTÉ
   ======================= */
app.get("/api/sante", (c) => {
    return json(c, 200, {
        ok: true,
        service: c.env.APP_NOM,
        pays: c.env.APP_PAYS,
        devise: c.env.DEVISE,
        temps: now()
    });
});

/* =======================
   STATS (simples)
   ======================= */
app.get("/api/stats", async(c) => {
    try {
        const rows = await c.env.DB.prepare(
            "SELECT cle, valeur FROM stats"
        ).all();

        const out = {};
        for (let i = 0; i < rows.results.length; i++) {
            out[rows.results[i].cle] = rows.results[i].valeur;
        }

        return json(c, 200, { ok: true, stats: out });
    } catch (e) {
        return json(c, 200, { ok: false });
    }
});

/* =======================
   CONTACTS (email / tel)
   ======================= */
app.post("/api/contacts/enregistrer", async(c) => {
    try {
        const body = await c.req.json();
        const email = String(body.email || "").trim().toLowerCase();
        const tel = String(body.tel || "").trim();
        const consent = body.consentement === true ? 1 : 0;

        if (!email || consent !== 1) {
            return json(c, 400, { ok: false });
        }

        const id = uid();

        await c.env.DB.prepare(`
      INSERT OR IGNORE INTO utilisateurs
      (id, courriel, telephone, consentement, cree_le)
      VALUES (?, ?, ?, ?, ?)
    `).bind(id, email, tel, consent, now()).run();

        return json(c, 200, { ok: true });
    } catch (e) {
        return json(c, 500, { ok: false });
    }
});

/* =======================
   FICHIERS — CRÉER UPLOAD
   ======================= */
app.post("/api/fichiers/creer-upload", async(c) => {
    try {
        const body = await c.req.json();
        const nom = String(body.nom || "");
        const type = String(body.type || "application/octet-stream");
        const taille = Number(body.taille || 0);

        if (!nom || taille <= 0) {
            return json(c, 400, { ok: false });
        }

        const id = uid();
        const cle = uid();

        // URL signée PUT vers R2
        const urlUpload = await c.env.R2.createMultipartUpload(cle);

        // Enregistrer DB (utilisateur générique pour l’instant)
        await c.env.DB.prepare(`
      INSERT INTO fichiers
      (id, utilisateur_id, cle, nom, type, taille, cree_le)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
            id,
            "public",
            cle,
            nom,
            type,
            taille,
            now()
        ).run();

        await c.env.DB.prepare(`
      UPDATE stats SET valeur = valeur + 1 WHERE cle = 'total_fichiers'
    `).run();

        return json(c, 200, {
            ok: true,
            id: id,
            cle: cle,
            urlUpload: urlUpload.uploadId
        });
    } catch (e) {
        return json(c, 500, { ok: false });
    }
});

/* =======================
   FICHIERS — UPLOAD FINAL (PUT)
   ======================= */
app.put("/api/fichiers/upload", async(c) => {
    try {
        const cle = c.req.query("cle");
        if (!cle) return json(c, 400, { ok: false });

        const data = await c.req.arrayBuffer();
        await c.env.R2.put(cle, data);

        return json(c, 200, { ok: true });
    } catch (e) {
        return json(c, 500, { ok: false });
    }
});

/* =======================
   FICHIERS — TÉLÉCHARGER
   ======================= */
app.get("/api/fichiers/telecharger", async(c) => {
    try {
        const cle = c.req.query("cle");
        if (!cle) return c.text("Fichier introuvable", 404);

        const obj = await c.env.R2.get(cle);
        if (!obj) return c.text("Fichier introuvable", 404);

        await c.env.DB.prepare(`
      UPDATE fichiers SET telechargements = telechargements + 1
      WHERE cle = ?
    `).bind(cle).run();

        await c.env.DB.prepare(`
      UPDATE stats SET valeur = valeur + 1 WHERE cle = 'total_telechargements'
    `).run();

        return new Response(obj.body, {
            headers: {
                "Content-Type": obj.httpMetadata.contentType || "application/octet-stream",
                "Content-Disposition": "attachment"
            }
        });
    } catch (e) {
        return c.text("Erreur serveur", 500);
    }
});

/* =======================
   EXPORT DROPBOX (placeholder)
   ======================= */
app.post("/api/export/dropbox", async(c) => {
    try {
        return json(c, 200, {
            ok: true,
            message: "Export Dropbox: implémentation serveur à activer"
        });
    } catch (e) {
        return json(c, 500, { ok: false });
    }
});

/* =======================
   COURRIEL — GMAIL
   ======================= */
app.get("/api/courriel/gmail/debut", async(c) => {
    return json(c, 200, {
        ok: true,
        message: "OAuth Gmail à configurer (client_id / secret)"
    });
});

/* =======================
   COURRIEL — OUTLOOK
   ======================= */
app.get("/api/courriel/outlook/debut", async(c) => {
    return json(c, 200, {
        ok: true,
        message: "OAuth Outlook à configurer (client_id / secret)"
    });
});

/* =======================
   ADMIN (clé simple)
   ======================= */
app.get("/api/admin/etat", async(c) => {
    const cle = c.req.header("x-cle-admin");
    if (cle !== c.env.CLE_ADMIN) {
        return json(c, 403, { ok: false });
    }
    return json(c, 200, { ok: true, service: c.env.APP_NOM });
});

/* =======================
   EXPORT
   ======================= */
export default app;