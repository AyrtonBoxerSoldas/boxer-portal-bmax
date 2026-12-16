const crypto = require("crypto");

// Mesmo padrão de chaveBav (src/routes/auditor.routes.js): falha fechado se o
// segredo não estiver configurado (nunca compara contra "undefined") e usa
// timingSafeEqual (nunca "===" com segredo, que não é em tempo constante).
// Substitui as ~17 checagens inline que existiam em app.js (varredura de
// segurança, 2026-12-11, item A2). CRON_TRIGGER_KEY é opcional — só pra
// disparo manual — e só é aceita se estiver definida.
function timingSafeEqualStr(a, b) {
    const bufA = Buffer.from(String(a));
    const bufB = Buffer.from(String(b));
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function exigeCron(req, res, next) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) return res.status(503).json({ error: "indisponivel" });

    const enviado = String(req.headers["authorization"] || "");
    const valido =
        timingSafeEqualStr(enviado, `Bearer ${esperado}`) ||
        (!!process.env.CRON_TRIGGER_KEY && timingSafeEqualStr(enviado, `Bearer ${process.env.CRON_TRIGGER_KEY}`));

    if (!valido) return res.status(401).json({ error: "unauthorized" });
    next();
}

module.exports = { exigeCron };
