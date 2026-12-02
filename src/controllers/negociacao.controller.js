const {
    createNegociacao,
    listNegociacoes
} = require("../services/negociacao.service");
const { AuditLog } = require("../services/audit.service");
const { logger } = require("../logger");

async function create(req, res) {
    try {

        const data = req.body;

        data.user_id = req.user.id;
        // Funil nunca é decidido pelo cliente pra representante/revenda — só o
        // role real do token (não o que veio no body) importa aqui.
        data.role = req.user.role;

        const negociacao = await createNegociacao(data);
        await AuditLog(req, {
            action: "CREATE_NEGOCIACAO",
            entityType: "Negociacao",
            entityId: String(negociacao.id),
            metadata: {
                nome: negociacao.nome,
                cnpj: negociacao.cnpj,
                revenda: negociacao.revenda,
                representante: negociacao.representante,
                caminho: data.caminho || null
            }
        });
        return res.status(201).json(negociacao);

    } catch (err) {

        logger.error({ message: "Erro Create Negociação", error: err.message, stack: err.stack });

        return res.status(400).json({
            error: err.message || "Erro ao criar negociação"
        });
    }
}

// Negociações Blindadas (reserva de 60 dias): cards "RD: BMAX" que o usuário pode ver, com prazo, fase e situação
async function listBlindadas(req, res) {
    try {
        const { fetchDealsBmaxInterno, getCustomField, getAliasMaps } = require("../services/rd.leads.service");
        const { listarBlindadas } = require("../services/blindadas.service");
        return res.json(await listarBlindadas(req.user, { fetchDeals: fetchDealsBmaxInterno, getCustomField, getAliasMaps }));
    } catch (err) {
        logger.error({ message: "Erro List Negociações Blindadas", error: err.message, stack: err.stack });
        return res.status(500).json({ error: "Erro ao listar as Negociações Blindadas" });
    }
}

async function list(req, res) {
    try {

        const negociacoes = await listNegociacoes(req.user);

        return res.json(negociacoes);
    } catch (err) {

        logger.error({ message: "Erro List Negociacoes", error: err.message, stack: err.stack });

        return res.status(500).json({
            error: "Erro ao listar negociações"
        });
    }
}

module.exports = {
    create,
    list,
    listBlindadas
};