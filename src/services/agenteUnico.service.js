// AGENTE ÚNICO BMax (15/12/2026) — ETAPA 1: ponto de entrada e chave únicos.
// Hoje existem dois agentes com a mesma biblioteca de regras (motorPciAgente): o AGENTE PCI (motorPciRunner: cards novos em Lead, a cada 10 min, chave AGENTE_PCI_MODO)
// e o AUDITOR (auditor.service + auditorCorrecoes: todos os cards, 2x/dia, chave AUDITOR_CORRECOES). Este módulo NÃO reescreve nenhuma regra: só junta os dois num
// ponto de entrada (`rodar`) e numa chave (`AGENTE_MODO`: desligado | simulacao | gravar). Enquanto AGENTE_MODO não existir, cada agente segue exatamente a chave antiga.
//   escopo "rapido"   = o que o Agente PCI faz (cards novos em Lead);  escopo "completo" = a rodada do auditor (correções + checagens + e-mail).
// Etapas seguintes (ver DOCUMENTACAO_TECNICA.md): registro único (AuditLogs x correções do auditor), um e-mail só, e os robôs de prazo como regras do mesmo agente.

// ETAPA 3 (15/12/2026): robôs de PRAZO e de FASE do card, agora sob o mesmo agente. Cada um continua com o próprio cron, a própria agenda no despachante e a mesma lógica
// (nada foi movido de lugar: mover o código de 6 robôs que fecham card e avisam revenda por e-mail, de uma vez, seria o maior risco do projeto). O agente os conhece, descreve
// e aciona pelo mesmo caminho que o despachante usa; ?dry=1 só lista, sem escrever. Mover a lógica para dentro do agente fica para depois, um robô por vez, com teste de equivalência.
const REGRAS_PRAZO = {
    "pci12a-prazo": { caminho: "/api/cron/pci12a-prazo", quando: "11:00 UTC", faz: "12A: encerra o controle de 60 dias, fecha no Pipefy o card com desfecho vencido/perdido e etiqueta 12A – Prazo vencido" },
    "pcix-prazo": { caminho: "/api/cron/pcix-prazo", quando: "11:30 UTC", faz: "PCI X: prazo de 30 dias; avisa a revenda nos dias 15, 25 e 30 (e a cada 7 dias depois) e encerra quando o card fica final" },
    "blindadas-prazo": { caminho: "/api/cron/blindadas-prazo", quando: "11:45 UTC", faz: "Negociação blindada: reserva de 60 dias; avisa a revenda aos 15 e 7 dias e, vencido o prazo sem venda, move para Perdidos | Sem Perfil" },
    "pci12-followup": { caminho: "/api/cron/pci12-followup", quando: "10, 13, 17 e 20h UTC", faz: "PCI 12: acompanhamento do lead entregue à revenda (aviso em 24h, resolução e caminho de venda)" },
    "status-x-etapa": { caminho: "/api/cron/status-x-etapa", quando: "11:30 UTC", faz: "Confere se o status do card bate com a etapa final (ganha/perdida) e corrige" },
    "termos-prazos": { caminho: "/api/cron/termos-prazos", quando: "13:00 UTC", faz: "Termo BPartner Diamante: encerra termo sem a compra das duas máquinas após 30 dias e avisa o admin 5 dias antes" },
};
// DESTINATÁRIOS DO RELATÓRIO ÚNICO (15/12/2026): quem recebia o e-mail do auditor (EMAIL_AUDITOR) mais quem recebia o resumo do Agente PCI. Um só lugar; sem duplicados.
const EQUIPE_FIXA = ["andre.coelho@boxersoldas.com.br", "lucas.landriny@boxersoldas.com.br", "marketing@boxersoldas.com.br"];
function destinatarios(env = process.env) {
    const extras = String(env.EMAIL_AUDITOR || "").split(/[;,\s]+/);
    return [...new Set([...extras, ...EQUIPE_FIXA].map(s => s.trim().toLowerCase()).filter(Boolean))];
}
const MODOS = ["desligado", "simulacao", "gravar"];

// Valor de AGENTE_MODO, ou null quando ausente/inválido (inválido nunca liga nada: cai nas chaves antigas).
function modoUnico(env = process.env) {
    const m = String(env.AGENTE_MODO || "").trim().toLowerCase();
    return MODOS.includes(m) ? m : null;
}

// Modo efetivo de cada parte (só para informar; quem decide de fato são motorPciRunner.modoAtual e auditorCorrecoes.modoAtual, que já leem AGENTE_MODO).
function modos(env = process.env) {
    const runner = require("./motorPciRunner.service"), corr = require("./auditorCorrecoes.service");
    return { origem: modoUnico(env) ? "AGENTE_MODO" : "chaves antigas (AGENTE_PCI_MODO e AUDITOR_CORRECOES)", rapido: runner.modoAtual(env), correcoes: corr.modoAtual(env) };
}

async function rodar({ escopo = "completo", rodada = "manual", dryRun = false, regra = null, cardId = null } = {}) {
    if (escopo === "rapido") {
        const runner = require("./motorPciRunner.service");
        if (runner.modoAtual() === "desligado") return { agente: "unico", escopo, modo: "desligado", resumo: "agente desligado (AGENTE_MODO / AGENTE_PCI_MODO)" };
        return { agente: "unico", escopo, ...(await runner.rodar()) };
    }
    if (escopo === "completo") return { agente: "unico", escopo, ...(await require("./auditor.service").rodarAuditoria({ rodada, dryRun, cardId })) };
    if (escopo === "prazo") {
        const r = REGRAS_PRAZO[regra];
        if (!r) throw new Error(`regra de prazo inválida: ${regra} (use ${Object.keys(REGRAS_PRAZO).join(", ")})`);
        const resp = await require("./despachante.service").chamarRobo(r.caminho + (dryRun ? "?dry=1" : ""), 280000);
        return { agente: "unico", escopo, regra, dryRun, status: resp.status, ok: resp.ok };
    }
    throw new Error(`escopo inválido: ${escopo} (use "rapido", "completo" ou "prazo")`);
}

module.exports = { MODOS, REGRAS_PRAZO, EQUIPE_FIXA, destinatarios, modoUnico, modos, rodar };