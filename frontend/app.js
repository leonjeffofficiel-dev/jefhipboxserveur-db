/* =========================================================
   JefhipBoxServeur — app.js
   - FR-CA / CAD par défaut
   - Navigation pages
   - Coffre: importation -> API Worker (création upload + PUT)
   - Téléchargement -> API Worker (proxy)
   - Boutique + panier + paiement (lien Stripe placeholder)
   - Contact (email/tel/consentement) -> API Worker
   - Connexion courriel Gmail/Outlook -> API Worker (placeholder)
   IMPORTANT: pas de "?."
   ========================================================= */

(function() {
    "use strict";

    /* =======================
       CONFIGURATION (PLACEHOLDER)
       ======================= */
    // 1) Mets ici l’URL publique de ton Worker Cloudflare (plus tard)
    // Exemple: https://jefhipboxserveur-api.TONCOMPTE.workers.dev
    var API_BASE = "https://jefhipboxserveur-api.leonjeffofficiel.workers.dev";


    // 2) Liens Stripe (placeholders) — tu remplaceras par tes liens/sessions
    var STRIPE_LIENS = {
        panier: "https://paiement-stripe.exemple/checkout/panier",
        planPro: "https://paiement-stripe.exemple/checkout/plan-pro",
        planEntreprise: "https://paiement-stripe.exemple/checkout/plan-entreprise"
    };

    // 3) Paramètres “façon Dropbox”
    var LIMITES = {
        tailleMaxParFichierOctets: 5 * 1024 * 1024 * 1024, // 5 Go (modifiable)
        quotaGratuitOctets: 5 * 1024 * 1024 * 1024, // 5 Go (modifiable)
        quotaProOctets: 100 * 1024 * 1024 * 1024 // 100 Go (modifiable)
    };

    /* =======================
       OUTILS
       ======================= */
    function $(id) {
        return document.getElementById(id);
    }

    function fmtNombre(n) {
        try {
            return Number(n).toLocaleString("fr-CA");
        } catch (e) {
            return String(n);
        }
    }

    function fmtDevise(amount, code) {
        var v = Number(amount);
        if (!isFinite(v)) v = 0;
        var c = code || "CAD";
        try {
            return new Intl.NumberFormat("fr-CA", { style: "currency", currency: c }).format(v);
        } catch (e) {
            // fallback simple
            return "$" + v.toFixed(2) + " " + c;
        }
    }

    function fmtTailleOctets(bytes) {
        var b = Number(bytes);
        if (!isFinite(b) || b < 0) b = 0;
        var units = ["o", "Ko", "Mo", "Go", "To"];
        var i = 0;
        while (b >= 1024 && i < units.length - 1) {
            b = b / 1024;
            i++;
        }
        return (i === 0 ? Math.round(b) : b.toFixed(2)) + " " + units[i];
    }

    function toast(msg) {
        var t = $("toast");
        if (!t) return;
        t.textContent = msg;
        t.hidden = false;
        setTimeout(function() {
            t.hidden = true;
        }, 2400);
    }

    function ouvrirModal(titre, html) {
        var ov = $("modalOverlay");
        var m = $("modal");
        var mt = $("modalTitle");
        var mb = $("modalBody");
        if (!ov || !m || !mt || !mb) return;

        mt.textContent = titre;
        mb.innerHTML = html;
        ov.hidden = false;
        m.hidden = false;
    }

    function fermerModal() {
        var ov = $("modalOverlay");
        var m = $("modal");
        if (!ov || !m) return;
        ov.hidden = true;
        m.hidden = true;
    }

    function ouvrirPanier() {
        var ov = $("drawerOverlay");
        var d = $("drawer");
        if (!ov || !d) return;
        ov.hidden = false;
        d.hidden = false;
    }

    function fermerPanier() {
        var ov = $("drawerOverlay");
        var d = $("drawer");
        if (!ov || !d) return;
        ov.hidden = true;
        d.hidden = true;
    }

    function setActiveNav(pageId) {
        var pages = document.querySelectorAll(".page");
        var navBtns = document.querySelectorAll(".navBtn");
        var i;

        for (i = 0; i < pages.length; i++) {
            if (pages[i].id === pageId) pages[i].classList.add("active");
            else pages[i].classList.remove("active");
        }

        for (i = 0; i < navBtns.length; i++) {
            var p = navBtns[i].getAttribute("data-page");
            if (p === pageId) navBtns[i].classList.add("active");
            else navBtns[i].classList.remove("active");
        }

        // scroll top léger
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    /* =======================
       DEVICES
       ======================= */
    var devise = "CAD";

    function setDevise(code) {
        devise = code || "CAD";
        var d1 = $("devise");
        var d2 = $("devise2");
        var dn1 = $("deviseNom");
        var dn2 = $("deviseNom2");

        if (d1) d1.value = devise;
        if (d2) d2.value = devise;

        if (dn1) dn1.textContent = deviseNom(devise);
        if (dn2) dn2.textContent = deviseNom(devise);

        // re-render prix
        renderProduits();
        renderPanier();
        renderFichiers();
    }

    function deviseNom(code) {
        if (code === "CAD") return "Dollar canadien";
        if (code === "USD") return "Dollar US";
        if (code === "EUR") return "Euro";
        if (code === "GBP") return "Livre sterling";
        return "";
    }

    /* =======================
       ÉTAT APPLICATION
       ======================= */
    var dossierActif = "Tout";
    var recherche = "";
    var tri = "recent";
    var panier = []; // {id, titre, prix, type, meta}
    var fichiers = []; // {id, cle, nom, type, taille, creeLe, public, telechargements, prixCad}

    // produits boutique (exemples)
    var produits = [
        { id: "pro-1", type: "abonnement", titre: "Plan Pro", desc: "Stockage + monétisation + exportations.", prixCad: 14.99, lienStripe: STRIPE_LIENS.planPro, tags: ["abonnement", "mensuel"] },
        { id: "ent-1", type: "abonnement", titre: "Plan Entreprise", desc: "Équipe, sécurité, journaux, intégrations.", prixCad: 49.99, lienStripe: STRIPE_LIENS.planEntreprise, tags: ["abonnement", "mensuel"] },

        { id: "opt-100", type: "mensuel", titre: "Option bande passante +100 Go", desc: "Plus de transferts mensuels (pour gros fichiers).", prixCad: 5.00, lienStripe: "https://paiement-stripe.exemple/checkout/option-bp-100", tags: ["mensuel"] },
        { id: "pack-1", type: "unique", titre: "Pack Créateur", desc: "Modèles + outils + accès premium (exemple).", prixCad: 19.99, lienStripe: "https://paiement-stripe.exemple/checkout/pack-createur", tags: ["unique"] },

        { id: "stock-1", type: "unique", titre: "Achat stockage +50 Go", desc: "Ajoute 50 Go à ton coffre (exemple).", prixCad: 9.99, lienStripe: "https://paiement-stripe.exemple/checkout/stock-50", tags: ["unique"] }
    ];

    /* =======================
       API CALLS (Worker)
       ======================= */
    function apiGet(path) {
        return fetch(API_BASE + path, { method: "GET" })
            .then(function(r) { return r.json(); });
    }


    function apiPost(path, bodyObj) {
        return fetch(API_BASE + path, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(bodyObj || {})
        }).then(function(r) { return r.json(); });
    }

    // ✅ AJOUTE ÇA ICI
    function apiPutBytes(fullUrl, file, contentType) {
        return fetch(fullUrl, {
            method: "PUT",
            headers: { "Content-Type": contentType || "application/octet-stream" },
            body: file
        }).then(function(r) {
            // Certains PUT renvoient pas de JSON, donc on protège
            return r.json().catch(function() { return { ok: r.ok }; });
        });
    }


    /* =======================
       COFFRE — UPLOAD RÉEL (Worker)
       ======================= */
    function creerUploadPuisEnvoyer(file) {
        // Validations
        if (!file) return;

        if (file.size > LIMITES.tailleMaxParFichierOctets) {
            toast("Fichier trop gros (limite: " + fmtTailleOctets(LIMITES.tailleMaxParFichierOctets) + ").");
            return;
        }

        // 1) Demander une URL upload au Worker
        apiPost("/api/fichiers/creer-upload", {
                nom: file.name,
                type: file.type || "application/octet-stream",
                taille: file.size
            })
            .then(function(rep) {
                if (!rep || rep.ok !== true) {
                    toast("Impossible de préparer l’importation.");
                    return;
                }
                // 2) PUT bytes vers l’URL
                // 2) PUT bytes vers ton Worker (upload proxy)
                var urlUpload = API_BASE + "/api/fichiers/upload?cle=" + encodeURIComponent(rep.cle);
                apiPutBytes(urlUpload, file, file.type || "application/octet-stream")
                    .then(function(rep2) {
                        if (!rep2 || rep2.ok !== true) {
                            toast("Échec de l’importation.");
                            return;
                        }
                        toast("Fichier importé sur le serveur.");
                        // 3) Ajouter à la liste locale (en attendant la lecture DB)
                        var f = {
                            id: rep.id,
                            cle: rep.cle,
                            nom: file.name,
                            type: file.type || "inconnu",
                            taille: file.size,
                            creeLe: Date.now(),
                            public: true,
                            telechargements: 0,
                            prixCad: 0
                        };
                        fichiers.unshift(f);
                        renderFichiers();
                        refreshStats();
                        refreshQuota();
                    })
                    .catch(function() {
                        toast("Erreur réseau pendant l’importation.");
                    });
            })
            .catch(function() {
                toast("Erreur réseau: API indisponible (vérifie ton Worker).");
            });
    }

    function telechargerFichier(f) {
        if (!f || !f.cle) return;
        // téléchargement via Worker (proxy)
        var url = API_BASE + "/api/fichiers/telecharger?cle=" + encodeURIComponent(f.cle);
        window.open(url, "_blank");
        // incrément local (en attendant DB)
        f.telechargements = (Number(f.telechargements) || 0) + 1;
        renderFichiers();
        refreshStats();
    }

    function copierLienPartage(f) {
        if (!f) return;
        // Lien partage “placeholder” (plus tard: lien signé / public)
        var lien = API_BASE + "/api/fichiers/telecharger?cle=" + encodeURIComponent(f.cle);
        navigator.clipboard.writeText(lien).then(function() {
            toast("Lien copié.");
        }).catch(function() {
            toast("Impossible de copier le lien.");
        });
    }

    function basculerVisibilite(f) {
        if (!f) return;
        f.public = !f.public;
        renderFichiers();
        toast(f.public ? "Fichier public." : "Fichier privé.");
        // plus tard: appeler API /api/fichiers/maj-visibilite
    }

    function definirPrixFichier(f) {
        if (!f) return;
        var html = "" +
            "<div class='mini muted'>Définir un prix (en " + devise + ") pour ce fichier. (La vente devient réelle quand Stripe est branché.)</div>" +
            "<div style='height:10px'></div>" +
            "<input id='prixFichierInput' class='input' type='number' step='0.01' min='0' placeholder='ex: 4.99' value='" + (Number(f.prixCad) || 0) + "'/>" +
            "<div style='height:10px'></div>" +
            "<button id='btnPrixOk' class='btnPrimary full'>Enregistrer</button>" +
            "<div style='height:8px'></div>" +
            "<button id='btnPrixZero' class='btnGhost full'>Mettre gratuit</button>";

        ouvrirModal("Prix du fichier", html);

        setTimeout(function() {
            var ok = $("btnPrixOk");
            var z = $("btnPrixZero");
            if (ok) {
                ok.addEventListener("click", function() {
                    var inp = $("prixFichierInput");
                    var val = 0;
                    if (inp) val = Number(inp.value);
                    if (!isFinite(val) || val < 0) val = 0;
                    f.prixCad = val;
                    fermerModal();
                    renderFichiers();
                    toast("Prix mis à jour.");
                    // plus tard: API /api/fichiers/maj-prix
                });
            }
            if (z) {
                z.addEventListener("click", function() {
                    f.prixCad = 0;
                    fermerModal();
                    renderFichiers();
                    toast("Fichier gratuit.");
                });
            }
        }, 50);
    }

    function supprimerFichierLocal(f) {
        if (!f) return;
        // suppression locale (plus tard: suppression R2 + DB)
        var i;
        for (i = 0; i < fichiers.length; i++) {
            if (fichiers[i].id === f.id) {
                fichiers.splice(i, 1);
                break;
            }
        }
        renderFichiers();
        refreshStats();
        refreshQuota();
        toast("Fichier supprimé (local).");
    }

    /* =======================
       BOUTIQUE / PANIER
       ======================= */
    function ajouterAuPanier(prod) {
        if (!prod) return;
        panier.push({
            id: prod.id,
            titre: prod.titre,
            prixCad: prod.prixCad,
            type: prod.type,
            meta: prod.desc
        });
        toast("Ajouté au panier.");
        renderPanier();
    }

    function retirerDuPanier(index) {
        if (index < 0 || index >= panier.length) return;
        panier.splice(index, 1);
        renderPanier();
    }

    function viderPanier() {
        panier = [];
        renderPanier();
        toast("Panier vidé.");
    }

    function payerPanier() {
        // Paiement via lien Stripe placeholder
        // Plus tard: POST /api/paiement/creer-session -> renvoie lien
        if (panier.length === 0) {
            toast("Panier vide.");
            return;
        }
        window.open(STRIPE_LIENS.panier, "_blank");
    }

    /* =======================
       CONTACT / COMPTE
       ======================= */
    function enregistrerContact(email, tel, consent) {
        // placeholder: envoie au Worker (plus tard: D1)
        apiPost("/api/contacts/enregistrer", {
            email: email,
            tel: tel,
            consentement: consent === true
        }).then(function(rep) {
            if (rep && rep.ok === true) {
                toast("Coordonnées enregistrées.");
                renderCompteResume(email, tel, consent);
            } else {
                toast("Enregistrement impossible.");
            }
        }).catch(function() {
            toast("Erreur réseau (API).");
        });
    }

    function connecterGmail() {
        // placeholder: démarre OAuth (plus tard: redirection)
        apiGet("/api/courriel/gmail/debut").then(function(rep) {
            toast("Connexion Gmail: étape serveur à activer.");
            var s = $("courrielStatut");
            if (s) s.textContent = "Connexion Gmail demandée (placeholder)";
        }).catch(function() {
            toast("API indisponible.");
        });
    }

    function connecterOutlook() {
        apiGet("/api/courriel/outlook/debut").then(function(rep) {
            toast("Connexion Outlook: étape serveur à activer.");
            var s = $("courrielStatut");
            if (s) s.textContent = "Connexion Outlook demandée (placeholder)";
        }).catch(function() {
            toast("API indisponible.");
        });
    }

    function exporterDropbox() {
        // placeholder
        apiPost("/api/export/dropbox", { mode: "exportation" }).then(function(rep) {
            toast("Exportation: étape serveur à activer.");
        }).catch(function() {
            toast("API indisponible.");
        });
    }

    /* =======================
       RENDUS
       ======================= */
    function renderProduits() {
        var wrap = $("produitsWrap");
        if (!wrap) return;

        var filtre = "tout";
        var fp = $("filtreProduit");
        if (fp) filtre = fp.value;

        var out = "";
        var i;
        for (i = 0; i < produits.length; i++) {
            var p = produits[i];

            if (filtre !== "tout") {
                // abonnement / unique / mensuel
                if (p.type !== filtre) continue;
            }

            out += "" +
                "<div class='card product'>" +
                "  <div class='productHead'>" +
                "    <div>" +
                "      <div class='pill'>" + safe(p.type) + "</div>" +
                "      <h3 style='margin-top:10px'>" + safe(p.titre) + "</h3>" +
                "      <div class='mini muted'>" + safe(p.desc) + "</div>" +
                "    </div>" +
                "    <div style='text-align:right'>" +
                "      <div class='price'>" + fmtDevise(convertCad(p.prixCad, devise), devise) + "</div>" +
                "      <div class='mini muted'>Taxes non incluses (exemple)</div>" +
                "    </div>" +
                "  </div>" +
                "  <ul class='ul'>" +
                "    <li>Paiement par lien Stripe</li>" +
                "    <li>Activation rapide</li>" +
                "    <li>Support plateforme</li>" +
                "  </ul>" +
                "  <div style='height:12px'></div>" +
                "  <button class='btnPrimary full' data-add='" + safe(p.id) + "'>Ajouter au panier</button>" +
                "  <div style='height:8px'></div>" +
                "  <button class='btnGhost full' data-pay='" + safe(p.id) + "'>Payer maintenant (lien Stripe)</button>" +
                "</div>";
        }

        wrap.innerHTML = out;

        // listeners
        var btnsAdd = wrap.querySelectorAll("[data-add]");
        for (i = 0; i < btnsAdd.length; i++) {
            btnsAdd[i].addEventListener("click", function(e) {
                var id = e.currentTarget.getAttribute("data-add");
                var p = findProduit(id);
                if (p) ajouterAuPanier(p);
            });
        }
        var btnsPay = wrap.querySelectorAll("[data-pay]");
        for (i = 0; i < btnsPay.length; i++) {
            btnsPay[i].addEventListener("click", function(e) {
                var id = e.currentTarget.getAttribute("data-pay");
                var p = findProduit(id);
                if (!p) return;
                window.open(p.lienStripe, "_blank");
            });
        }
    }

    function renderPanier() {
        var count = $("cartCount");
        if (count) count.textContent = String(panier.length);

        var items = $("drawerItems");
        if (!items) return;

        if (panier.length === 0) {
            items.innerHTML = "<div class='mini muted'>Ton panier est vide.</div>";
        } else {
            var out = "";
            var i;
            for (i = 0; i < panier.length; i++) {
                var it = panier[i];
                out += "" +
                    "<div class='cartItem'>" +
                    "  <div class='left'>" +
                    "    <div class='name'>" + safe(it.titre) + "</div>" +
                    "    <div class='meta'>" + safe(it.meta || "") + "</div>" +
                    "    <div class='meta'>Type : " + safe(it.type) + "</div>" +
                    "  </div>" +
                    "  <div class='right'>" +
                    "    <div><b>" + fmtDevise(convertCad(it.prixCad, devise), devise) + "</b></div>" +
                    "    <button class='rm' data-rm='" + i + "'>Retirer</button>" +
                    "  </div>" +
                    "</div>";
            }
            items.innerHTML = out;

            var rms = items.querySelectorAll("[data-rm]");
            for (i = 0; i < rms.length; i++) {
                rms[i].addEventListener("click", function(e) {
                    var idx = Number(e.currentTarget.getAttribute("data-rm"));
                    retirerDuPanier(idx);
                });
            }
        }

        // totaux
        var st = 0;
        var j;
        for (j = 0; j < panier.length; j++) st += Number(panier[j].prixCad) || 0;

        var sousTotal = $("drawerSousTotal");
        var total = $("drawerTotal");
        if (sousTotal) sousTotal.textContent = fmtDevise(convertCad(st, devise), devise);
        if (total) total.textContent = fmtDevise(convertCad(st, devise), devise);
    }

    function renderFichiers() {
        var list = $("listeFichiers");
        if (!list) return;

        var items = filtrerEtTrierFichiers();
        if (items.length === 0) {
            list.innerHTML = "<div class='mini muted'>Aucun fichier pour l’instant. Importe un fichier pour commencer.</div>";
            return;
        }

        var out = "";
        var i;
        for (i = 0; i < items.length; i++) {
            var f = items[i];
            var tag = f.public ? "<span class='tag pub'>Public</span>" : "<span class='tag priv'>Privé</span>";
            var prixTxt = (Number(f.prixCad) || 0) > 0 ? fmtDevise(convertCad(f.prixCad, devise), devise) : "Gratuit";

            out += "" +
                "<div class='item'>" +
                "  <div class='itemName'>" +
                "    <div class='t'>" + safe(f.nom) + "</div>" +
                "    <div class='s'>" + safe(f.type) + " · " + fmtTailleOctets(f.taille) + "</div>" +
                "  </div>" +
                "  <div>" + tag + "</div>" +
                "  <div><b>" + fmtNombre(f.telechargements || 0) + "</b></div>" +
                "  <div><b>" + safe(prixTxt) + "</b></div>" +
                "  <div class='actions'>" +
                "    <button class='iconBtn' data-dl='" + safe(f.id) + "'>Télécharger</button>" +
                "    <button class='iconBtn' data-ln='" + safe(f.id) + "'>Lien</button>" +
                "    <button class='iconBtn' data-vs='" + safe(f.id) + "'>Public/Privé</button>" +
                "    <button class='iconBtn' data-pr='" + safe(f.id) + "'>Prix</button>" +
                "    <button class='iconBtn danger' data-x='" + safe(f.id) + "'>Supprimer</button>" +
                "  </div>" +
                "</div>";
        }

        list.innerHTML = out;

        var btnDl = list.querySelectorAll("[data-dl]");
        var btnLn = list.querySelectorAll("[data-ln]");
        var btnVs = list.querySelectorAll("[data-vs]");
        var btnPr = list.querySelectorAll("[data-pr]");
        var btnX = list.querySelectorAll("[data-x]");

        for (i = 0; i < btnDl.length; i++) {
            btnDl[i].addEventListener("click", function(e) {
                var id = e.currentTarget.getAttribute("data-dl");
                var f = findFichier(id);
                if (f) telechargerFichier(f);
            });
        }
        for (i = 0; i < btnLn.length; i++) {
            btnLn[i].addEventListener("click", function(e) {
                var id = e.currentTarget.getAttribute("data-ln");
                var f = findFichier(id);
                if (f) copierLienPartage(f);
            });
        }
        for (i = 0; i < btnVs.length; i++) {
            btnVs[i].addEventListener("click", function(e) {
                var id = e.currentTarget.getAttribute("data-vs");
                var f = findFichier(id);
                if (f) basculerVisibilite(f);
            });
        }
        for (i = 0; i < btnPr.length; i++) {
            btnPr[i].addEventListener("click", function(e) {
                var id = e.currentTarget.getAttribute("data-pr");
                var f = findFichier(id);
                if (f) definirPrixFichier(f);
            });
        }
        for (i = 0; i < btnX.length; i++) {
            btnX[i].addEventListener("click", function(e) {
                var id = e.currentTarget.getAttribute("data-x");
                var f = findFichier(id);
                if (f) supprimerFichierLocal(f);
            });
        }
    }

    function renderCompteResume(email, tel, consent) {
        var box = $("compteResume");
        if (!box) return;

        var e = email || "";
        var t = tel || "";
        var c = consent === true ? "Oui" : "Non";

        box.innerHTML = "" +
            "<div class='kv'>" +
            "  <div><span>Courriel</span><b>" + safe(e || "Non défini") + "</b></div>" +
            "  <div><span>Téléphone</span><b>" + safe(t || "Non défini") + "</b></div>" +
            "  <div><span>Consentement</span><b>" + safe(c) + "</b></div>" +
            "</div>";
    }

    function filtrerEtTrierFichiers() {
        var arr = fichiers.slice(0);

        // filtre dossier (simple: par type)
        arr = arr.filter(function(f) {
            if (dossierActif === "Tout") return true;
            var type = String(f.type || "").toLowerCase();
            if (dossierActif === "Images") return type.indexOf("image") >= 0;
            if (dossierActif === "Vidéos") return type.indexOf("video") >= 0;
            if (dossierActif === "Documents") return type.indexOf("pdf") >= 0 || type.indexOf("text") >= 0 || type.indexOf("officedocument") >= 0;
            if (dossierActif === "Archives") return type.indexOf("zip") >= 0 || type.indexOf("rar") >= 0 || type.indexOf("7z") >= 0;
            if (dossierActif === "Autres") return true;
            return true;
        });

        // recherche
        var q = (recherche || "").toLowerCase().trim();
        if (q) {
            arr = arr.filter(function(f) {
                return String(f.nom || "").toLowerCase().indexOf(q) >= 0;
            });
        }

        // tri
        if (tri === "nom") {
            arr.sort(function(a, b) {
                return String(a.nom || "").localeCompare(String(b.nom || ""), "fr-CA");
            });
        } else if (tri === "taille") {
            arr.sort(function(a, b) {
                return (Number(b.taille) || 0) - (Number(a.taille) || 0);
            });
        } else {
            // récent
            arr.sort(function(a, b) {
                return (Number(b.creeLe) || 0) - (Number(a.creeLe) || 0);
            });
        }

        return arr;
    }

    /* =======================
       STATS / QUOTA
       ======================= */
    function refreshStats() {
        var sf = $("statFichiers");
        var st = $("statTelechargements");
        var sr = $("statRevenus");

        var totalDl = 0;
        var totalRevCad = 0;

        var i;
        for (i = 0; i < fichiers.length; i++) {
            totalDl += Number(fichiers[i].telechargements) || 0;
            // revenus simulés: si prix > 0, revenus = téléchargements * prix (exemple)
            var pc = Number(fichiers[i].prixCad) || 0;
            if (pc > 0) totalRevCad += pc * (Number(fichiers[i].telechargements) || 0);
        }

        if (sf) sf.textContent = fmtNombre(fichiers.length);
        if (st) st.textContent = fmtNombre(totalDl);
        if (sr) sr.textContent = fmtNombre(Math.round(totalRevCad));

        // Optionnel: lire stats du serveur (si disponible)
        apiGet("/api/stats").then(function(rep) {
            // si l’API répond, on peut écraser
            if (rep && rep.ok === false) return;
            // on garde les locaux si rep vide
        }).catch(function() {});
    }

    function refreshQuota() {
        var used = 0;
        var i;
        for (i = 0; i < fichiers.length; i++) used += Number(fichiers[i].taille) || 0;

        var quotaTotal = LIMITES.quotaGratuitOctets; // placeholder: gratuit
        var usedTxt = $("quotaUtilise");
        var totalTxt = $("quotaTotal");
        var bar = $("quotaBar");

        if (usedTxt) usedTxt.textContent = fmtTailleOctets(used);
        if (totalTxt) totalTxt.textContent = fmtTailleOctets(quotaTotal);

        var pct = 0;
        if (quotaTotal > 0) pct = Math.min(100, Math.round((used / quotaTotal) * 100));
        if (bar) bar.style.width = pct + "%";
    }

    /* =======================
       CONVERSION DEVISE (PLACEHOLDER)
       ======================= */
    // Pour être "complet", on simule conversion. Plus tard tu brancheras un vrai taux.
    function convertCad(cad, cible) {
        var v = Number(cad) || 0;
        if (cible === "CAD") return v;
        if (cible === "USD") return v * 0.74;
        if (cible === "EUR") return v * 0.68;
        if (cible === "GBP") return v * 0.58;
        return v;
    }

    /* =======================
       FINDERS / SAFE
       ======================= */
    function findProduit(id) {
        var i;
        for (i = 0; i < produits.length; i++)
            if (produits[i].id === id) return produits[i];
        return null;
    }

    function findFichier(id) {
        var i;
        for (i = 0; i < fichiers.length; i++)
            if (fichiers[i].id === id) return fichiers[i];
        return null;
    }

    function safe(s) {
        var t = String(s == null ? "" : s);
        return t
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    /* =======================
       INIT ÉVÉNEMENTS
       ======================= */
    function initNav() {
        var btns = document.querySelectorAll(".navBtn");
        var i;
        for (i = 0; i < btns.length; i++) {
            btns[i].addEventListener("click", function(e) {
                var pageId = e.currentTarget.getAttribute("data-page");
                setActiveNav(pageId);
            });
        }

        var goC = $("btnAllerCoffre");
        var goB = $("btnAllerBoutique");
        if (goC) goC.addEventListener("click", function() { setActiveNav("coffre"); });
        if (goB) goB.addEventListener("click", function() { setActiveNav("boutique"); });

        var vt = $("btnVoirTarifs");
        if (vt) vt.addEventListener("click", function() { setActiveNav("tarifs"); });
    }

    function initDevise() {
        setDevise("CAD");

        var d1 = $("devise");
        var d2 = $("devise2");
        if (d1) d1.addEventListener("change", function() { setDevise(d1.value); });
        if (d2) d2.addEventListener("change", function() { setDevise(d2.value); });
    }

    function initPanier() {
        var open = $("btnOuvrirPanier");
        var close = $("btnFermerPanier");
        var ov = $("drawerOverlay");
        var pay = $("btnPayer");
        var clear = $("btnVider");

        if (open) open.addEventListener("click", function() { ouvrirPanier(); });
        if (close) close.addEventListener("click", function() { fermerPanier(); });
        if (ov) ov.addEventListener("click", function() { fermerPanier(); });

        if (pay) pay.addEventListener("click", function() { payerPanier(); });
        if (clear) clear.addEventListener("click", function() { viderPanier(); });
    }

    function initModal() {
        var close = $("btnFermerModal");
        var ov = $("modalOverlay");
        if (close) close.addEventListener("click", function() { fermerModal(); });
        if (ov) ov.addEventListener("click", function() { fermerModal(); });
    }

    function initCoffre() {
        var dz = $("dropzone");
        var input = $("fileInput");
        var search = $("champRecherche");
        var triSel = $("tri");

        if (dz && input) {
            dz.addEventListener("click", function() {
                input.click();
            });

            dz.addEventListener("dragover", function(e) {
                e.preventDefault();
                dz.classList.add("drag");
            });
            dz.addEventListener("dragleave", function() {
                dz.classList.remove("drag");
            });
            dz.addEventListener("drop", function(e) {
                e.preventDefault();
                dz.classList.remove("drag");
                var files = e.dataTransfer.files;
                handleFiles(files);
            });

            input.addEventListener("change", function() {
                handleFiles(input.files);
                input.value = "";
            });
        }

        if (search) {
            search.addEventListener("input", function() {
                recherche = search.value || "";
                renderFichiers();
            });
        }

        if (triSel) {
            triSel.addEventListener("change", function() {
                tri = triSel.value || "recent";
                renderFichiers();
            });
        }

        // dossiers
        var sBtns = document.querySelectorAll(".sideBtn");
        var i;
        for (i = 0; i < sBtns.length; i++) {
            sBtns[i].addEventListener("click", function(e) {
                var all = document.querySelectorAll(".sideBtn");
                var j;
                for (j = 0; j < all.length; j++) all[j].classList.remove("active");
                e.currentTarget.classList.add("active");
                dossierActif = e.currentTarget.getAttribute("data-folder") || "Tout";
                renderFichiers();
            });
        }

        // export dropbox
        var ex = $("btnExporterDropbox");
        if (ex) ex.addEventListener("click", function() { exporterDropbox(); });

        var nd = $("btnNouveauDossier");
        if (nd) nd.addEventListener("click", function() {
            ouvrirModal("Nouveau dossier", "<div class='mini muted'>Gestion dossiers complète: prochaine étape backend (D1) + structure R2.</div>");
        });

        var cl = $("btnCreerLien");
        if (cl) cl.addEventListener("click", function() {
            ouvrirModal("Créer un lien", "<div class='mini muted'>Liens signés + mot de passe + expiration: prochaine étape backend.</div>");
        });
    }

    function handleFiles(fileList) {
        if (!fileList || fileList.length === 0) return;
        var i;
        for (i = 0; i < fileList.length; i++) {
            creerUploadPuisEnvoyer(fileList[i]);
        }
    }

    function initBoutique() {
        var fp = $("filtreProduit");
        if (fp) fp.addEventListener("change", function() { renderProduits(); });
        renderProduits();
    }

    function initTarifs() {
        var pro = $("btnPlanPro");
        var ent = $("btnPlanEntreprise");
        var fr = $("btnPlanGratuit");
        if (pro) pro.addEventListener("click", function() { window.open(STRIPE_LIENS.planPro, "_blank"); });
        if (ent) ent.addEventListener("click", function() { window.open(STRIPE_LIENS.planEntreprise, "_blank"); });
        if (fr) fr.addEventListener("click", function() { toast("Plan Gratuit activé (placeholder)."); });
    }

    function initCompte() {
        var form = $("formContact");
        if (form) {
            form.addEventListener("submit", function(e) {
                e.preventDefault();
                var em = $("email");
                var tel = $("tel");
                var co = $("consent");
                var email = em ? em.value : "";
                var phone = tel ? tel.value : "";
                var consent = co ? co.checked : false;

                if (!consent) {
                    toast("Tu dois accepter le consentement.");
                    return;
                }
                if (!email) {
                    toast("Adresse courriel requise.");
                    return;
                }
                enregistrerContact(email, phone, consent);
            });
        }

        var g = $("btnConnecterGmail");
        var o = $("btnConnecterOutlook");
        if (g) g.addEventListener("click", function() { connecterGmail(); });
        if (o) o.addEventListener("click", function() { connecterOutlook(); });

        renderCompteResume("", "", false);
    }

    /* =======================
       BOOT
       ======================= */
    function boot() {
        var an = $("annee");
        if (an) an.textContent = String(new Date().getFullYear());

        initNav();
        initDevise();
        initPanier();
        initModal();
        initCoffre();
        initBoutique();
        initTarifs();
        initCompte();

        renderPanier();
        renderFichiers();
        refreshStats();
        refreshQuota();

        // affichage nom devise
        var dn1 = $("deviseNom");
        var dn2 = $("deviseNom2");
        if (dn1) dn1.textContent = deviseNom(devise);
        if (dn2) dn2.textContent = deviseNom(devise);

        // pré-check santé API (optionnel)
        apiGet("/api/sante")
            .then(function(rep) {
                if (rep && rep.ok === true) {
                    toast("Serveur connecté.");
                } else {
                    toast("Serveur non détecté (placeholder).");
                }
            })
            .catch(function() {
                toast("Serveur non détecté (placeholder).");
            });
    }

    // lancer
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }

})();