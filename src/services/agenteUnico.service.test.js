const AU = require("./agenteUnico.service");
const runner = require("./motorPciRunner.service");
const corr = require("./auditorCorrecoes.service");

describe("agente único: chave única sem mudar o comportamento atual (15/12/2026)", () => {
    test("sem AGENTE_MODO, cada parte segue a chave antiga (nada muda no deploy)", () => {
        expect(runner.modoAtual({})).toBe("desligado");
        expect(runner.modoAtual({ AGENTE_PCI_MODO: "gravar" })).toBe("gravar");
        expect(runner.modoAtual({ AGENTE_PCI_MODO: "simulacao" })).toBe("simulacao");
        expect(corr.modoAtual({})).toBe("simulacao");
        expect(corr.modoAtual({ AUDITOR_CORRECOES: "ligado" })).toBe("ligado");
    });
    test("AGENTE_MODO manda nos dois", () => {
        expect(runner.modoAtual({ AGENTE_MODO: "gravar", AGENTE_PCI_MODO: "desligado" })).toBe("gravar");
        expect(corr.modoAtual({ AGENTE_MODO: "gravar" })).toBe("ligado");
        expect(runner.modoAtual({ AGENTE_MODO: "simulacao", AGENTE_PCI_MODO: "gravar" })).toBe("simulacao");
        expect(corr.modoAtual({ AGENTE_MODO: "simulacao", AUDITOR_CORRECOES: "ligado" })).toBe("simulacao");
        expect(runner.modoAtual({ AGENTE_MODO: "desligado", AGENTE_PCI_MODO: "gravar" })).toBe("desligado");
        expect(corr.modoAtual({ AGENTE_MODO: "desligado", AUDITOR_CORRECOES: "ligado" })).toBe("simulacao");
    });
    test("AGENTE_MODO inválido nunca liga nada: cai nas chaves antigas", () => {
        expect(AU.modoUnico({ AGENTE_MODO: "ligado" })).toBeNull();
        expect(runner.modoAtual({ AGENTE_MODO: "qualquer", AGENTE_PCI_MODO: "simulacao" })).toBe("simulacao");
        expect(corr.modoAtual({ AGENTE_MODO: "qualquer" })).toBe("simulacao");
    });
    test("modos() informa a origem da chave", () => {
        expect(AU.modos({ AGENTE_MODO: "gravar" })).toEqual({ origem: "AGENTE_MODO", rapido: "gravar", correcoes: "ligado" });
        expect(AU.modos({}).origem).toMatch(/chaves antigas/);
    });
    test("rodar rejeita escopo desconhecido e o rápido desligado não faz nada", async () => {
        await expect(AU.rodar({ escopo: "outro" })).rejects.toThrow(/escopo inválido/);
        const antes = process.env.AGENTE_MODO, antigo = process.env.AGENTE_PCI_MODO;
        delete process.env.AGENTE_MODO; delete process.env.AGENTE_PCI_MODO;
        try { const r = await AU.rodar({ escopo: "rapido" }); expect(r).toMatchObject({ agente: "unico", escopo: "rapido", modo: "desligado" }); }
        finally { if (antes !== undefined) process.env.AGENTE_MODO = antes; if (antigo !== undefined) process.env.AGENTE_PCI_MODO = antigo; }
    });
});
