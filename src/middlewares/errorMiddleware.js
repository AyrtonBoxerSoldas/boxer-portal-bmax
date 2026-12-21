const { logger } = require("../logger");
const { alertarAdminErro } = require("../services/email.service");
const { podeAlertar } = require("../services/erroAlertas.service");

function errorMiddleware(err, req, res, next) {
    logger.error({
        message: err.message,
        stack: err.stack,
        url: req.originalUrl,
        method: req.method,
        time: new Date().toISOString()
    });

    // Reaviso limitado (ver erroAlertas.service.js): sem isso, uma rota batida repetidamente em erro mandaria
    // um e-mail por requisição, sem teto — risco de estourar o limite do Resend.
    podeAlertar(req.method, req.originalUrl, err.message).then(({ alertar, ocorrenciasDesdeUltimoAviso }) => {
        if (!alertar) return;
        const detalhes = { usuario: req.user?.username || "não autenticado" };
        if (ocorrenciasDesdeUltimoAviso > 0) detalhes["ocorrências desde o último aviso"] = ocorrenciasDesdeUltimoAviso;
        return alertarAdminErro(`${req.method} ${req.originalUrl}`, err, detalhes);
    }).catch(() => {});

    return res.status(500).json({
        error: "Erro interno do servidor",
        detail: process.env.NODE_ENV !== "production" ? err.message : undefined
    });
}

module.exports = errorMiddleware;