const { sequelize } = require("../database");
const { QueryTypes } = require("sequelize");
const { logger } = require("../logger");

// Controle de reaviso do alerta de erro (23/12/2026, pedido do André após levantamento de outro Claude sobre risco de
// estourar o limite de envio de e-mail): o errorMiddleware chamava alertarAdminErro em TODA requisição que caísse em
// erro 500, sem nenhum limite — diferente do roboMonitor.service.js, que só reavisa 1x/24h por robô. Uma rota com bug
// recebendo tráfego repetido (ou um bot/scanner batendo nela), ou um pico de erro num deploy ruim, podia gerar uma
// chamada ao Resend por requisição, sem teto — estourando o limite da API e derrubando junto e-mails importantes
// (convite, credenciais). Agora só reavisa a cada ERRO_REAVISO_MINUTOS (padrão 60) pela mesma combinação rota+erro.
const REAVISO_MINUTOS = Number(process.env.ERRO_REAVISO_MINUTOS) || 60;

async function garantirTabela() {
    await sequelize.query(`CREATE TABLE IF NOT EXISTS bmax_erros_alertados (
        chave TEXT PRIMARY KEY, alertado_em TIMESTAMPTZ NOT NULL DEFAULT now(), ocorrencias INT NOT NULL DEFAULT 1)`, { type: QueryTypes.RAW });
}

// Normaliza a rota (tira id numérico/uuid da URL) + mensagem do erro, pra uma mesma falha repetida cair sempre na mesma chave.
function montarChave(method, url, mensagem) {
    const rota = String(url || "").split("?")[0]
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id")
        .replace(/\/\d+(?=\/|$)/g, "/:id");
    return `${method} ${rota} :: ${String(mensagem || "").slice(0, 200)}`;
}

// true = pode mandar o e-mail agora (1ª vez pra essa chave, ou já passou a janela de reaviso); false = já avisou
// recentemente, só soma em "ocorrencias". Se a própria checagem falhar (banco fora do ar etc.), falha aberto:
// deixa alertar, pra nunca travar um alerta de verdade por causa do controle.
async function podeAlertar(method, url, mensagem) {
    const chave = montarChave(method, url, mensagem);
    try {
        await garantirTabela();
        const linhas = await sequelize.query(
            `SELECT alertado_em, ocorrencias FROM bmax_erros_alertados WHERE chave = :chave`,
            { replacements: { chave }, type: QueryTypes.SELECT }
        );
        const row = linhas[0];
        const dentroDaJanela = row && (Date.now() - new Date(row.alertado_em).getTime()) < REAVISO_MINUTOS * 60000;
        if (dentroDaJanela) {
            await sequelize.query(`UPDATE bmax_erros_alertados SET ocorrencias = ocorrencias + 1 WHERE chave = :chave`, { replacements: { chave }, type: QueryTypes.UPDATE });
            return { alertar: false };
        }
        const ocorrenciasAnteriores = row ? row.ocorrencias : 0;
        await sequelize.query(
            `INSERT INTO bmax_erros_alertados (chave, alertado_em, ocorrencias) VALUES (:chave, now(), 1)
             ON CONFLICT (chave) DO UPDATE SET alertado_em = now(), ocorrencias = 1`,
            { replacements: { chave }, type: QueryTypes.INSERT }
        );
        return { alertar: true, ocorrenciasDesdeUltimoAviso: ocorrenciasAnteriores };
    } catch (e) {
        logger.error({ message: "erroAlertas: falha ao checar reaviso — alertando mesmo assim (falha aberto)", error: e.message });
        return { alertar: true, ocorrenciasDesdeUltimoAviso: 0 };
    }
}

module.exports = { podeAlertar, montarChave, REAVISO_MINUTOS };
