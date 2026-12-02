const { sequelize } = require("../database");
const { QueryTypes } = require("sequelize");
const { logger } = require("../logger");

// NEGOCIAÇÕES BLINDADAS (André, 02/12/2026): negociação que a revenda cadastra (Nova Negociação, etiqueta "RD: BMAX") reserva o cliente para ela.
//  - Prazo: 60 dias corridos desde o cadastro. Não renova: só cadastrando de novo o card (orçamento e tudo).
//  - Venda concluída antes dos 60 dias segue o fluxo normal (Venda Efetiva) e deixa de ser "reserva".
//  - Passou do prazo sem venda: o card vai para "Perdidos | Sem Perfil" (robô /api/cron/blindadas-prazo) e o cliente deixa de estar blindado;
//    uma entrada futura é tratada como nova (a trava de duplicidade só considera card em aberto).
const PRAZO_DIAS = 60;
const MARCOS_AVISO = [15, 7];          // avisos por e-mail quando faltam 15 e 7 dias
const DIA = 86_400_000;

const digitos = s => String(s || "").replace(/\D/g, "");
const campo = (d, rotulo, getCustomField) => String(getCustomField(d, rotulo) || "").trim();

// Situação da reserva a partir do card
function situacaoDoCard(d, agora = Date.now()) {
    const criado = new Date(d.created_at).getTime();
    const venceEm = criado + PRAZO_DIAS * DIA;
    const diasRestantes = Math.ceil((venceEm - agora) / DIA);
    let status;
    if (d.win === true) status = "venda";
    else if (d.win === false) status = "encerrada";            // perdida / encerrada por prazo / fora do funil
    else status = diasRestantes < 0 ? "vencida" : "reservada";   // "vencida" = aberta além do prazo (o robô encerra no próximo ciclo)
    return { status, criadoEm: new Date(criado).toISOString(), venceEm: new Date(venceEm).toISOString(), diasRestantes };
}

// Cards "RD: BMAX" que o usuário pode ver
async function listarBlindadas(user, { fetchDeals, getCustomField, getAliasMaps }) {
    const deals = await fetchDeals();
    let visiveis = deals;
    if (user.role === "revenda") {
        const { codigoDe } = require("./codigoUnico.service");
        const meu = await codigoDe(String(user.name || "").trim(), "revenda");
        const grupo = user.grupo ? await codigoDe(String(user.grupo).trim(), "revenda") : {};
        const ids = new Set([meu.revenda_id, meu.grupo_id, grupo.revenda_id, grupo.grupo_id].filter(Boolean));
        const nome = String(user.name || "").trim().toLowerCase();
        visiveis = [];
        for (const d of deals) {
            const rev = campo(d, "REVENDA/LOJA", getCustomField);
            if (!rev) continue;
            let ok = rev.toLowerCase() === nome;
            if (!ok && ids.size) { const c = await codigoDe(rev, "revenda", { semRecarga: true }); ok = !!((c.revenda_id && ids.has(c.revenda_id)) || (c.grupo_id && ids.has(c.grupo_id))); }
            if (ok) visiveis.push(d);
        }
    } else if (user.role === "representante") {
        const { usernameToRd, rdToUsername, loginToNomes } = await getAliasMaps();
        const rdName = usernameToRd[user.username] || user.username;
        const nomes = new Set([user.username, rdName, ...Object.entries(rdToUsername).filter(([, v]) => v === user.username).map(([k]) => k), ...(loginToNomes[user.username] || [])]);
        visiveis = deals.filter(d => nomes.has(campo(d, "REPRESENTANTE", getCustomField)));
    }   // adm / funcionario veem todas
    const agora = Date.now();
    return visiveis.map(d => ({
        id: String(d.id || d._id), nome: d.name, cnpj: campo(d, "CNPJ", getCustomField), cidade: campo(d, "CIDADE", getCustomField),
        maquina: campo(d, "MÁQUINA DE INTERESSE", getCustomField).replace(/^\[\"?|\"?\]$/g, ""), revenda: campo(d, "REVENDA/LOJA", getCustomField),
        representante: campo(d, "REPRESENTANTE", getCustomField), fase: d.deal_stage ? d.deal_stage.name : "", atualizadoEm: d.updated_at || null,
        ...situacaoDoCard(d, agora)
    })).sort((a, b) => (a.status === "reservada" ? 0 : 1) - (b.status === "reservada" ? 0 : 1) || new Date(b.criadoEm) - new Date(a.criadoEm));
}

async function garantirTabela() {
    await sequelize.query(`CREATE TABLE IF NOT EXISTS bmax_blindadas_avisos (deal_id TEXT NOT NULL, marco INT NOT NULL, enviado_em TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (deal_id, marco))`, { type: QueryTypes.RAW });
}
async function jaAvisou(dealId, marco) { return (await sequelize.query(`SELECT 1 FROM bmax_blindadas_avisos WHERE deal_id = :d AND marco = :m`, { replacements: { d: dealId, m: marco }, type: QueryTypes.SELECT })).length > 0; }
async function registrarAviso(dealId, marco) { await sequelize.query(`INSERT INTO bmax_blindadas_avisos (deal_id, marco) VALUES (:d, :m) ON CONFLICT DO NOTHING`, { replacements: { d: dealId, m: marco }, type: QueryTypes.INSERT }); }

// Marco de aviso devido hoje (15 ou 7 dias restantes; se o robô ficou parado, o marco mais próximo já atingido)
function marcoDevido(diasRestantes) {
    if (diasRestantes < 0 || diasRestantes > Math.max(...MARCOS_AVISO)) return null;
    return [...MARCOS_AVISO].sort((a, b) => a - b).find(m => diasRestantes <= m) ?? null;
}

module.exports = { PRAZO_DIAS, MARCOS_AVISO, situacaoDoCard, listarBlindadas, garantirTabela, jaAvisou, registrarAviso, marcoDevido };
