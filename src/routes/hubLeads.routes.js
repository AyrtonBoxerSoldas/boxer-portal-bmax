const express = require("express");
const { registrarAcao } = require("../services/hubLeadsAcao.service");

const router = express.Router();

router.post("/acao", async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization || "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
        if (!token) return res.status(401).json({ error: "Token nao informado" });

        const { lead_id, acao, cnpj, motivo } = req.body;
        if (!lead_id || !acao) return res.status(400).json({ error: "lead_id e acao sao obrigatorios" });

        const result = await registrarAcao({ token, leadId: lead_id, acao, cnpj, motivo });
        return res.status(result.status).json(result);
    } catch (e) {
        return next(e);
    }
});

module.exports = router;
