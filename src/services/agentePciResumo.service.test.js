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
    test("e-mail curto: matriz card x campo (✔ preencheu / ✎ alterou / — não mexeu), dúvidas sem a renovação silenciosa e falhas", () => {
        const m = S.montarEmailResumo(linhas, { dataBr: "30/11/2026", limiteDia: 50 });
        expect(m.contagem).toEqual({ semCnpj: 0, gravados: 2, duvidas: 1, blindados: 0, resolvidos: 1, ignorados: 1, falhas: 1 });
        expect(m.html).toContain("✔"); expect(m.html).toContain("✎"); expect(m.html).toContain("planilha em anexo");
        expect(m.html).not.toContain("Ipanema Soldas (LT)");   // o valor de cada campo vai só na planilha
        expect(m.html).toContain("https://app.pipefy.com/open-cards/2"); expect(m.html).toContain("CEP exato do lead");
        expect(m.html).toContain("membro não achado"); expect(m.html).toContain("4/50");
        expect(m.html).not.toContain("Cliente C");
    });
    test("cada card aparece uma vez: tentativa que falhou e foi refeita no mesmo dia não vira falha", () => {
        const ls = [
            { action: "agente_pci_gravou", entity_id: "9", status: "parcial", metadata: { titulo: "Refeito", campos: [{ campo: "perfil_pci", rotulo: "PCI", de: null, para: "PCI 6" }], falhas: [{ campo: "perfil_pci", erro: "Acesso negado" }] } },
            { action: "agente_pci_gravou", entity_id: "9", status: "success", metadata: { titulo: "Refeito", campos: [{ campo: "perfil_pci", rotulo: "PCI", de: null, para: "PCI 6" }], falhas: [] } },
        ];
        const r = S.resumir(ls);
        expect(r.gravados.length).toBe(1); expect(r.falhas.length).toBe(0);
    });
    test("a planilha traz o detalhe completo: alterações campo a campo, matriz, dúvidas e sem CNPJ", async () => {
        const ExcelJS = require("exceljs");
        const buf = await S.gerarPlanilhaResumo(linhas, { semCnpj: [{ titulo: "Sem CNPJ SA", link: "https://app.pipefy.com/open-cards/77", problema: "CNPJ vazio", cnpj: "", dias: 13, responsavel: "André" }] });
        const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
        expect(wb.worksheets.map(w => w.name)).toEqual(expect.arrayContaining(["Alterações", "Cards x campos", "Em dúvida", "Blindados", "Sem CNPJ (ação manual)", "Não alterados", "Falhas"]));
        const alt = wb.getWorksheet("Alterações"); const valores = []; alt.eachRow(r => valores.push(r.values.map(v => (v && v.text) || v)));
        const linhaRev = valores.find(v => v.includes("Revenda/Loja")); expect(linhaRev).toContain("Preencheu"); expect(linhaRev).toContain("Ipanema Soldas (LT)");
        expect(valores.find(v => v.includes("PCI"))).toContain("Alterou");
        const m = wb.getWorksheet("Cards x campos"); const cab = m.getRow(1).values; expect(cab).toContain("PCI"); expect(cab).toContain("Revenda");
    }, 30000);
    test("sem atividade não gera e-mail", () => { expect(S.montarEmailResumo([])).toBeNull(); });
    test("secaoDoDia monta a seção (miolo do html + planilha) só se houver atividade, sem enviar nada", async () => {
        const sequelize = { query: async () => linhas };
        const r = await S.secaoDoDia({ sequelize });
        expect(r.html).toContain("<"); expect(r.html).not.toMatch(/<body|<html/i); expect(r.dataBr).toMatch(/\d{2}\/\d{2}\/\d{4}/);
        expect(r.anexo.filename).toMatch(/^Agente_PCI_detalhe_.*\.xlsx$/); expect(Buffer.isBuffer(r.anexo.content)).toBe(true);
        expect(r.contagem.gravados).toBeGreaterThan(0);
        expect(await S.secaoDoDia({ sequelize: { query: async () => [] } })).toBeNull();
    }, 30000);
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
    test("avisarRepresentantes manda 1 e-mail por representante com os blindados do dia anterior", async () => {
        const enviados = [];
        const r = await S.avisarRepresentantes({ sequelize: { query: async () => linhas }, enviarEmail: async (...a) => { enviados.push(a); return true; }, emailsReps: new Map([["victor vlm", "victor@rep.com"]]) });
        expect(r.enviados).toBe(1); expect(enviados[0][0]).toEqual(["victor@rep.com"]);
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

describe("seção do Agente PCI em dia útil (15/12/2026)", () => {
    const pega = async agora => { let dias = null; await S.secaoDoDia({ sequelize: { query: async (q, o) => { dias = o && o.replacements ? o.replacements.dias : dias; return []; } }, agora: new Date(agora) }); return dias; };
    test("segunda-feira cobre sexta a domingo (3 dias); terça a sexta, só o dia anterior", async () => {
        expect(await pega("2026-12-14T09:00:00Z")).toBe(3);
        expect(await pega("2026-12-15T09:00:00Z")).toBe(1);
        expect(await pega("2026-12-11T09:00:00Z")).toBe(1);
    });
});
