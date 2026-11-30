const S = require("./agentePciResumo.service");
const L = (action, id, m, extra = {}) => ({ action, entity_id: id, status: "success", metadata: m, ...extra });

describe("Resumo diário do Agente PCI", () => {
    const linhas = [
        L("agente_pci_gravou", "1", { titulo: "Cliente A", campos: [{ campo: "perfil_pci", rotulo: "PCI", de: "PCI 10", para: "PCI 11" }, { campo: "revenda_loja", rotulo: "Revenda/Loja", de: null, para: "Ipanema Soldas (LT)" }], falhas: [] }),
        L("agente_pci_avisou", "2", { titulo: "Cliente B", aviso: { motivos: ["CEP exato do lead"], sugestao: "PCI 6" }, campos: [{ campo: "perfil_pci", de: "PCI 6", para: null }] }),
        L("agente_pci_avisou", "3", { titulo: "Cliente C", reanalisadoSemMudanca: true, aviso: { motivos: ["x"] } }),
        L("agente_pci_resolvido", "4", { titulo: "Cliente D" }),
        L("agente_pci_ignorou", "5", { titulo: "Cliente E", motivo: "lead de revenda (etiqueta RD: BMAX): não é alterado" }),
        L("agente_pci_gravou", "6", { titulo: "Cliente F", campos: [], falhas: [{ campo: "respons_vel", erro: "membro não achado" }] }),
    ];
    test("separa inserido (campo vazio) de alterado (já tinha valor) e conta as dúvidas sem a renovação silenciosa", () => {
        const m = S.montarEmailResumo(linhas, { dataBr: "30/11/2026", limiteDia: 50 });
        expect(m.contagem).toEqual({ gravados: 2, duvidas: 1, resolvidos: 1, ignorados: 1, falhas: 1 });
        expect(m.html).toContain("PCI 10"); expect(m.html).toContain("Ipanema Soldas (LT)");
        expect(m.html).toContain("https://app.pipefy.com/open-cards/2"); expect(m.html).toContain("CEP exato do lead");
        expect(m.html).toContain("membro não achado"); expect(m.html).toContain("4/50");
        expect(m.html).not.toContain("Cliente C");
    });
    test("sem atividade não gera e-mail", () => { expect(S.montarEmailResumo([])).toBeNull(); });
    test("só envia se houver atividade", async () => {
        const enviados = [];
        process.env.AGENTE_PCI_EMAIL_RESUMO = "";
        const sequelize = { query: async () => linhas };
        const r = await S.enviarResumoDiario({ sequelize, enviarEmail: async (...a) => enviados.push(a) });
        expect(r.enviado).toBe(true); expect(enviados[0][0]).toEqual(["andre.coelho@boxersoldas.com.br", "marketing@boxersoldas.com.br", "lucas.landriny@boxersoldas.com.br"]);
        expect((await S.enviarResumoDiario({ sequelize: { query: async () => [] }, enviarEmail: async () => { throw new Error("não deveria"); } })).enviado).toBe(false);
    });
});
