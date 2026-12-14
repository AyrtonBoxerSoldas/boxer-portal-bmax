// AGENTE ÚNICO BMax (15/12/2026) — ETAPA 1: ponto de entrada e chave únicos.
// Hoje existem dois agentes com a mesma biblioteca de regras (motorPciAgente): o AGENTE PCI (motorPciRunner: cards novos em Lead, a cada 10 min, chave AGENTE_PCI_MODO)
// e o AUDITOR (auditor.service + auditorCorrecoes: todos os cards, 2x/dia, chave AUDITOR_CORRECOES). Este módulo NÃO reescreve nenhuma regra: só junta os dois num
// ponto de entrada (`rodar`) e numa chave (`AGENTE_MODO`: desligado | simulacao | gravar). Enquanto AGENTE_MODO não existir, cada agente segue exatamente a chave antiga.
//   escopo "rapido"   = o que o Agente PCI faz (cards novos em Lead);  escopo "completo" = a rodada do auditor (correções + checagens + e-mail).
// Etapas seguintes (ver DOCUMENTACAO_TECNICA.md): registro único (AuditLogs x correções do auditor), um e-mail só, e os robôs de prazo como regras do mesmo agente.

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

async function rodar({ escopo = "completo", rodada = "manual", dryRun = false } = {}) {
    if (escopo === "rapido") {
        const runner = require("./motorPciRunner.service");
        if (runner.modoAtual() === "desligado") return { agente: "unico", escopo, modo: "desligado", resumo: "agente desligado (AGENTE_MODO / AGENTE_PCI_MODO)" };
        return { agente: "unico", escopo, ...(await runner.rodar()) };
    }
    if (escopo === "completo") return { agente: "unico", escopo, ...(await require("./auditor.service").rodarAuditoria({ rodada, dryRun })) };
    throw new Error(`escopo inválido: ${escopo} (use "rapido" ou "completo")`);
}

module.exports = { MODOS, modoUnico, modos, rodar };