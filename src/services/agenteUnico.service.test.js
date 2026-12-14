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

describe("agente único: robôs de prazo (etapa 3)", () => {
    test("catálogo com os 6 robôs e rejeita regra desconhecida", async () => {
        expect(Object.keys(AU.REGRAS_PRAZO).sort()).toEqual(["blindadas-prazo", "pci12-followup", "pci12a-prazo", "pcix-prazo", "status-x-etapa", "termos-prazos"]);
        for (const r of Object.values(AU.REGRAS_PRAZO)) { expect(r.caminho).toMatch(/^\/api\/cron\//); expect(r.faz.length).toBeGreaterThan(10); }
        await expect(AU.rodar({ escopo: "prazo", regra: "nao-existe" })).rejects.toThrow(/regra de prazo inválida/);
        await expect(AU.rodar({ escopo: "prazo" })).rejects.toThrow(/regra de prazo inválida/);
    });
    test("aciona o mesmo caminho do despachante, com ?dry=1 quando simulado", async () => {
        const D = require("./despachante.service"); const orig = D.chamarRobo; const chamadas = [];
        D.chamarRobo = async (path, ms) => { chamadas.push([path, ms]); return { status: 200, ok: true }; };
        try {
            const r = await AU.rodar({ escopo: "prazo", regra: "pci12a-prazo", dryRun: true });
            expect(r).toMatchObject({ agente: "unico", escopo: "prazo", regra: "pci12a-prazo", dryRun: true, status: 200, ok: true });
            await AU.rodar({ escopo: "prazo", regra: "termos-prazos" });
            expect(chamadas.map(c => c[0])).toEqual(["/api/cron/pci12a-prazo?dry=1", "/api/cron/termos-prazos"]);
        } finally { D.chamarRobo = orig; }
    });
});

describe("relatório único: destinatários (15/12/2026)", () => {
    test("EMAIL_AUDITOR + equipe fixa, sem duplicados e em minúsculas", () => {
        expect(AU.destinatarios({})).toEqual(AU.EQUIPE_FIXA);
        expect(AU.destinatarios({ EMAIL_AUDITOR: "Andre.Coelho@boxersoldas.com.br, novo@x.com; outro@x.com" })).toEqual(["andre.coelho@boxersoldas.com.br", "novo@x.com", "outro@x.com", "lucas.landriny@boxersoldas.com.br", "marketing@boxersoldas.com.br"]);
    });
});
