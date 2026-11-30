const express = require("express");
const { QueryTypes } = require("sequelize");
const { sequelize } = require("../database");
const { authenticate, authorize } = require("../middlewares/auth");
const { sensitiveActionRateLimit } = require("../middlewares/rateLimit");
const { rodarAuditoria, TEMAS } = require("../services/auditor.service");
const R = require("../services/auditorRelatorio.service");

// Aba "Auditor diário" (Gestão). Só leitura dos achados/execuções + uma simulação sob demanda. Nada aqui corrige dado de negócio.
const router = express.Router();
const soAdmin = [authenticate, authorize(["adm"])];

router.get("/achados", ...soAdmin, async (req, res) => {
    try {
        const resolvidos = req.query.estado === "resolvidos";
        const rows = await sequelize.query(
            `SELECT id, chave, grupo, checagem, severidade, titulo, detalhe, link, acao_sugerida, primeira_vez, ultima_vez, resolvido_em, ultimo_aviso_em
               FROM bmax_auditoria_achados
              WHERE ${resolvidos ? "resolvido_em IS NOT NULL" : "resolvido_em IS NULL"}
              ORDER BY ${resolvidos ? "resolvido_em DESC LIMIT 100" : "CASE severidade WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END, primeira_vez DESC"}`,
            { type: QueryTypes.SELECT }
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get("/execucoes", ...soAdmin, async (req, res) => {
    try {
        res.json(await sequelize.query(
            `SELECT id, iniciado_em, rodada, duracao_ms, total_achados, novos, resolvidos, avisados, email_enviado, erro
               FROM bmax_auditoria_execucoes ORDER BY iniciado_em DESC LIMIT 30`,
            { type: QueryTypes.SELECT }
        ));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Ações abertas por responsável, montadas só com o que o auditor já gravou (nenhuma consulta ao Pipefy ou ao ZEN). "Novo" = achado criado nas últimas 26 horas.
async function linhasAbertas() {
    const rows = await sequelize.query(
        `SELECT chave, checagem, severidade, titulo, detalhe, link, acao_sugerida, primeira_vez FROM bmax_auditoria_achados WHERE resolvido_em IS NULL`, { type: QueryTypes.SELECT });
    const novos = new Set(rows.filter(r => Date.now() - new Date(r.primeira_vez).getTime() < 26 * 3600000).map(r => r.chave));
    return R.linhasDeAcao(rows, { novos, temas: new Map(TEMAS), agora: new Date() });
}

router.get("/responsaveis", ...soAdmin, async (req, res) => {
    try { res.json(R.resumoPorResponsavel(await linhasAbertas())); } catch (err) { res.status(500).json({ error: err.message }); }
});

// Planilha das ações abertas: sem parâmetro = todas, com uma aba por responsável; com ?responsavel=Nome = só as ações dessa pessoa, para repassar a ela.
router.get("/planilha", ...soAdmin, async (req, res) => {
    try {
        const linhas = await linhasAbertas();
        const resp = req.query.responsavel ? String(req.query.responsavel) : null;
        const buf = await R.gerarPlanilha(linhas, { apenasResponsavel: resp });
        const nome = `Auditor_BMAX_acoes${resp ? "_" + resp.replace(/[^\w\-]+/g, "_").slice(0, 40) : "_por_responsavel"}_${new Date().toISOString().slice(0, 10)}.xlsx`;
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${nome}"`);
        res.send(buf);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// Roda as checagens agora, sem gravar nada e sem enviar e-mail.
router.post("/simular", ...soAdmin, sensitiveActionRateLimit, async (req, res) => {
    try {
        res.json(await rodarAuditoria({ rodada: "manual", dryRun: true }));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
