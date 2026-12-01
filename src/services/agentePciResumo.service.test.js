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
        expect(m.contagem).toEqual({ semCnpj: 0, gravados: 2, duvidas: 1, resolvidos: 1, ignorados: 1, falhas: 1 });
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

describe("Aviso ao representante (leads blindados)", () => {
    const linhas = [
        { action: "agente_pci_blindou", entity_id: "7", metadata: { titulo: "Duplicado SA", lead: { cnpj: "11222333000181", cidade: "Bauru", estado: "SP", contato: "Maria", telefone: "14999990000", aplicacao: "Inox 304 1,5 mm" }, blindado: { revenda: "Mil Máquinas", representante: "Victor VLM", cardId: "500" } } },
        { action: "agente_pci_blindou", entity_id: "8", metadata: { titulo: "Outro", blindado: { revenda: "X", representante: "Sem Email Rep", cardId: "501" } } },
        { action: "agente_pci_blindou", entity_id: "9", metadata: { titulo: "Renovado", reanalisadoSemMudanca: true, blindado: { representante: "Victor VLM" } } },
        { action: "agente_pci_gravou", entity_id: "1", metadata: { titulo: "Normal" } },
    ];
    test("um e-mail por representante, só dele, com cliente, pedido e link da revenda; sem e-mail cadastrado vai para a lista", async () => {
        const enviados = [];
        const r = await S.enviarAvisosRepresentantes({ linhas, enviarEmail: async (...a) => { enviados.push(a); return true; }, emails: new Map([["victor vlm", "victor@rep.com"]]), dataBr: "01/12/2026" });
        expect(r).toEqual({ enviados: 1, semEmail: ["Sem Email Rep"] });
        expect(enviados[0][0]).toEqual(["victor@rep.com"]);
        expect(enviados[0][2]).toContain("Duplicado SA"); expect(enviados[0][2]).toContain("Mil Máquinas"); expect(enviados[0][2]).toContain("open-cards/500"); expect(enviados[0][2]).toContain("Inox 304");
        expect(enviados[0][2]).not.toContain("Renovado");
    });
    test("resumo diário também dispara os avisos aos representantes (só no resumo das 06h)", async () => {
        const enviados = [];
        const sequelize = { query: async () => linhas };
        const r = await S.enviarResumoDiario({ sequelize, enviarEmail: async (...a) => { enviados.push(a); return true; }, emailsReps: new Map([["victor vlm", "victor@rep.com"]]) });
        expect(r.representantes.enviados).toBe(1);
        const hoje = await S.enviarResumoDiario({ sequelize, enviarEmail: async () => true, dia: "hoje", emailsReps: new Map([["victor vlm", "victor@rep.com"]]) });
        expect(hoje.representantes).toBeUndefined();
    });
});

describe("Leads sem CNPJ válido no resumo", () => {
    test("cnpjValido confere o dígito verificador", () => {
        expect(S.cnpjValido("11.222.333/0001-81")).toBe(true);
        expect(S.cnpjValido("11222333000182")).toBe(false);
        expect(S.cnpjValido("00000000000000")).toBe(false);
        expect(S.cnpjValido("123")).toBe(false);
    });
    test("lista de ação manual aparece no e-mail mesmo sem atividade do agente, com link do card", () => {
        const semCnpj = [{ id: "1479773618", titulo: "MARCELO CUSTODIO PEREIRA", link: "https://app.pipefy.com/open-cards/1479773618", problema: "CNPJ vazio", cnpj: "", dias: 13, responsavel: "André Coelho" }];
        const m = S.montarEmailResumo([], { semCnpj });
        expect(m).not.toBeNull(); expect(m.html).toContain("Ação manual"); expect(m.html).toContain("open-cards/1479773618"); expect(m.html).toContain("CNPJ vazio"); expect(m.contagem.semCnpj).toBe(1);
    });
    test("sem atividade e sem cards sem CNPJ: não envia", () => { expect(S.montarEmailResumo([], { semCnpj: [] })).toBeNull(); });
});
