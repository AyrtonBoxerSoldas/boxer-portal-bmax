// RASTREIO DO PCI 12A NO PIPEFY (01/12/2026): cada interação do 12a (revenda assumiu, vendido, perdido, prazo de 60 dias vencido) deixa no CARD uma etiqueta, campos de data/motivo e um
// comentário, para o marketing e os relatórios (BAV, Performance) medirem aproveitamento, valor vendido (R$), ROI e MQL sem depender das tabelas internas do Portal.
// Tudo é "melhor esforço": uma falha aqui NUNCA desfaz a ação principal (botão, escolha de caminho, robô); só vai para o log e o retorno diz o que não gravou.
// Só ADICIONA etiquetas (nunca remove as que o card já tem).

const { logger } = require("../logger");
const EF = require("./etiquetasEfetivas");

const ETIQUETAS = {
    atende: { id: "318239917", nome: "12A – Revenda atende" },
    vendido: { id: "318239918", nome: "12A – Vendido (revenda)" },
    perdido: { id: "318239919", nome: "12A – Perdido (revenda)" },
    vencido: { id: "318239920", nome: "12A – Prazo vencido" },
};
const CAMPOS = { assumiuEm: "revenda_assumiu_em_12a", venceEm: "prazo_12a_vence_em", fechamento: "data_de_fechamento", motivo: "motivo_de_perda", obsPerda: "observa_o_da_perda" };
const PRAZO_DIAS = 60;
const PIPE_ID = "307242360";   // CRM BOXER SOLDAS

// motivo do Portal -> opção do campo "Motivo de perda" do Pipefy (o texto original do Portal vai sempre na observação)
const MOTIVO_PIPEFY = {
    "Já comprou a máquina": "OPTOU POR COMPRAR COM OUTRO FORNECEDOR",
    "Preço acima do esperado": "PREÇO FORA DE MERCADO/NÃO APROVOU PREÇO",
    "Sem contato com o cliente": "SEM RETORNO",
    "Optou por outra marca": "OPTOU POR COMPRAR COM OUTRO FORNECEDOR",
    "Desistiu da compra": "SEM INTERESSE DE COMPRA",
    "Prazo de entrega": "OUTROS",
    "Falta de crédito/financiamento": "NÃO APROVADO PELO FINANCEIRO",
    "Outro": "OUTROS",
};
const MOTIVO_VENCIDO = "SEM RETORNO";

const dataIso = (d = new Date()) => new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10);   // dia em Brasília (AAAA-MM-DD)
const somaDias = (d, n) => new Date(new Date(d).getTime() + n * 86400000);

function padrao() {
    const P = require("./pipefy.service");
    return { pipefyFetch: P.pipefyFetch, getPipeLabels: P.getPipeLabels, updateCardField: P.updateCardField, createComment: P.createComment, resolverCardId: require("./pipefyLeads.service").resolverCardId, modo: process.env.CRM_PROVIDER || "pipefy" };
}

// Soma a etiqueta às que o card já tem (nunca remove nenhuma)
async function adicionarEtiqueta(deps, cardId, etiquetaId) {
    const vivo = (await deps.pipefyFetch(`query($id: ID!) { card(id: $id) { labels { id } } }`, { id: String(cardId) })).card;
    const ids = [...new Set([...(vivo && vivo.labels || []).map(l => String(l.id)), String(etiquetaId)])];
    await deps.pipefyFetch(`mutation($id: ID!, $l: [ID]) { updateCard(input: { id: $id, label_ids: $l }) { card { id } } }`, { id: String(cardId), l: ids });
}

// 12A VENDIDO PELA REVENDA (André, 09/12/2026): o card sai de "RD: Indústria" e vai para "RD: BMAX" (responsabilidade da revenda) com a etiqueta
// "12A – Vendido (revenda)". O Portal segue lendo o card como venda Indústria (etiquetasEfetivas.js), então nada some e a comissão não muda.
// PCI12A_TROCA_ETIQUETA=ligado liga a troca; qualquer outro valor (padrão) = SIMULAÇÃO: só registra no log o que trocaria. Idempotente.
async function trocarEtiquetaVendido(deps, cardId) {
    if (!deps.getPipeLabels) return { trocou: false, motivo: "sem leitura das etiquetas do pipe" };
    const ligado = String(deps.modoTroca !== undefined ? deps.modoTroca : process.env.PCI12A_TROCA_ETIQUETA || "").toLowerCase() === "ligado";
    const lista = await deps.getPipeLabels(PIPE_ID);
    const idDe = nome => { const e = lista.find(l => l.name === nome); return e ? String(e.id) : null; };
    const ids = { bmax: idDe(EF.ETIQUETA_BMAX), industria: idDe(EF.ETIQUETA_INDUSTRIA), vendido: ETIQUETAS.vendido.id };
    if (!ids.bmax) throw new Error('etiqueta "RD: BMAX" não encontrada no pipe');
    const vivo = (await deps.pipefyFetch(`query($id: ID!) { card(id: $id) { labels { id name } } }`, { id: String(cardId) })).card;
    const plano = EF.planoTrocaVendido((vivo && vivo.labels) || [], ids);
    if (!plano.muda) return { trocou: false, motivo: "já está trocado" };
    if (!ligado) { logger.info({ message: "Rastreio 12a (SIMULAÇÃO, PCI12A_TROCA_ETIQUETA não está ligado): 12A vendido trocaria RD: Indústria por RD: BMAX", cardId, de: ((vivo && vivo.labels) || []).map(l => l.name), para: plano.ids }); return { trocou: false, simulado: true }; }
    await deps.pipefyFetch(`mutation($id: ID!, $l: [ID]) { updateCard(input: { id: $id, label_ids: $l }) { card { id } } }`, { id: String(cardId), l: plano.ids });
    logger.info({ message: "Rastreio 12a: 12A vendido trocou RD: Indústria por RD: BMAX", cardId });
    return { trocou: true };
}

async function executar(nome, dealId, passos, deps = null) {
    const d = deps || padrao();
    if (!deps && d.modo !== "pipefy") return { ok: false, motivo: "CRM_PROVIDER não é pipefy" };
    const falhas = [];
    let cardId;
    try { cardId = await d.resolverCardId(dealId); } catch (e) { logger.error({ message: "Rastreio 12a: card não encontrado", fluxo: nome, dealId, error: e.message }); return { ok: false, motivo: "card não encontrado" }; }
    for (const [rotulo, fn] of passos(d, cardId)) {
        try { await fn(); } catch (e) { falhas.push({ passo: rotulo, erro: String(e.message || e).slice(0, 160) }); logger.error({ message: "Rastreio 12a: falha num passo", fluxo: nome, passo: rotulo, cardId, error: e.message }); }
    }
    return { ok: falhas.length === 0, cardId, falhas };
}

// A revenda assumiu o 12a: etiqueta "Revenda atende", data de assumir e data em que vencem os 60 dias
function registrarAssumiu(dealId, quando = new Date(), deps = null) {
    return executar("assumiu", dealId, (d, c) => [
        ["etiqueta", () => adicionarEtiqueta(d, c, ETIQUETAS.atende.id)],
        ["assumiu em", () => d.updateCardField(c, CAMPOS.assumiuEm, dataIso(new Date(quando)))],
        ["vence em", () => d.updateCardField(c, CAMPOS.venceEm, dataIso(somaDias(quando, PRAZO_DIAS)))],
    ], deps);
}

// Vendido pela revenda: etiqueta, data de fechamento (o valor e a fase já foram gravados pelo botão)
function registrarVendido(dealId, deps = null) {
    return executar("vendido", dealId, (d, c) => [
        ["etiqueta", () => adicionarEtiqueta(d, c, ETIQUETAS.vendido.id)],
        ["fechamento", () => d.updateCardField(c, CAMPOS.fechamento, dataIso())],
        ["troca de etiqueta", () => trocarEtiquetaVendido(d, c)],
    ], deps);
}

// Venda do 12A detectada FORA do botão (card movido à mão no Pipefy): etiqueta de venda + troca. Não mexe na data de fechamento.
function registrarVendidoDetectado(dealId, deps = null) {
    return executar("vendido-detectado", dealId, (d, c) => [
        ["etiqueta", () => adicionarEtiqueta(d, c, ETIQUETAS.vendido.id)],
        ["troca de etiqueta", () => trocarEtiquetaVendido(d, c)],
    ], deps);
}

// Perdido pela revenda: etiqueta, data de fechamento, motivo (opção do Pipefy) e observação com o texto original do Portal
function registrarPerdido(dealId, { motivo, observacao, usuario, revenda } = {}, deps = null) {
    const opcao = MOTIVO_PIPEFY[motivo] || "OUTROS";
    const obs = ["Perdido pela revenda" + (revenda ? " " + revenda : "") + (usuario ? " (por " + usuario + ")" : ""), "Motivo informado: " + (motivo || "não informado"), observacao ? "Obs: " + observacao : ""].filter(Boolean).join(" | ");
    return executar("perdido", dealId, (d, c) => [
        ["etiqueta", () => adicionarEtiqueta(d, c, ETIQUETAS.perdido.id)],
        ["fechamento", () => d.updateCardField(c, CAMPOS.fechamento, dataIso())],
        ["motivo", () => d.updateCardField(c, CAMPOS.motivo, opcao)],
        ["observação", () => d.updateCardField(c, CAMPOS.obsPerda, obs)],
    ], deps);
}

// 60 dias sem venda nem perda: etiqueta, fechamento, motivo "SEM RETORNO", observação e comentário.
// responsavelNome (André/comercial, 17-21/12/2026): quando o cron devolveu o card ao vendedor Boxer da região,
// o comentário avisa quem é e por quê — a revenda pode já ter contatado o cliente, mas não fechou, então vale
// o vendedor tentar também.
function registrarVencido(dealId, deps = null, { responsavelNome } = {}) {
    const avisoResponsavel = responsavelNome ? ` Responsável devolvido para ${responsavelNome} — vale tentar contato também, a revenda pode já ter falado com o cliente mas não fechou.` : "";
    return executar("vencido", dealId, (d, c) => [
        ["etiqueta", () => adicionarEtiqueta(d, c, ETIQUETAS.vencido.id)],
        ["fechamento", () => d.updateCardField(c, CAMPOS.fechamento, dataIso())],
        ["motivo", () => d.updateCardField(c, CAMPOS.motivo, MOTIVO_VENCIDO)],
        ["observação", () => d.updateCardField(c, CAMPOS.obsPerda, "Prazo de " + PRAZO_DIAS + " dias da revenda (PCI 12A) venceu sem venda nem perda registrada.")],
        ["comentário", () => d.createComment(c, "⏱ PCI 12A — prazo de " + PRAZO_DIAS + " dias da revenda venceu sem venda nem perda registrada. O card foi movido para Perdidos | Sem Perfil (motivo: " + MOTIVO_VENCIDO + ")." + avisoResponsavel)],
    ], deps);
}

module.exports = { ETIQUETAS, CAMPOS, MOTIVO_PIPEFY, PRAZO_DIAS, dataIso, registrarAssumiu, registrarVendido, registrarVendidoDetectado, trocarEtiquetaVendido, registrarPerdido, registrarVencido, adicionarEtiqueta };
