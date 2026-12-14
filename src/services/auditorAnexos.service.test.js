jest.mock("../database", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("./email.service", () => ({ sendEmail: jest.fn() }));
jest.mock("./roboMonitor.service", () => ({ ESPERADOS: {}, LIM_CREDITOS_24H: 40, LIM_VALOR_24H: 25000 }));
const ExcelJS = require("exceljs");
const A = require("./auditorAnexos.service");
const { montarEmail } = require("./auditor.service");

const AGORA = new Date("2026-12-09T12:00:00Z");
const achado = (checagem, d, extra = {}) => ({ chave: `${checagem}:${d.card}`, checagem, titulo: "t", detalhe: d, link: `https://app.pipefy.com/open-cards/${d.card}`, acao_sugerida: "fazer", primeira_vez: "2026-11-29T12:00:00Z", ...extra });
const ler = async buf => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb.worksheets[0]; };

describe("cards x NF do ZEN: lista completa dos abertos", () => {
    const rows = [
        achado("venda_produto_zen", { card: "3", nome: "Paluci", cnpj: "11222333000181", valorCard: 5000, fechadoEm: "2026-11-20", nota: "123", itens: ["Tocha", "Cabo"], maquinaCard: "Hardcut", responsavel: "Ana", revenda: "WST" }),
        achado("venda_valor_zen", { card: "1", nome: "Fjvr", cnpj: "11222333000181", valorCard: 10000, nota: "55", notaData: "2026-11-21", notaTotal: 9800, diferenca: -200, pct: 0.02, responsavel: "Bia" }),
        achado("venda_sem_cnpj_zen", { card: "4", nome: "Toda Obra", cnpj: "", valorCard: 800 }),
        achado("venda_valor_zen", { card: "2", nome: "Favorito Grill", valorCard: 20000, nota: "56", notaTotal: 15000, diferenca: -5000, pct: 0.25 }),
    ];
    test("ordena por tipo (valor, produto, sem nota, sem CNPJ) e, dentro do tipo, pelo maior valor", () => {
        const l = A.linhasNf(rows, { agora: AGORA });
        expect(l.map(x => x.cliente)).toEqual(["Favorito Grill", "Fjvr", "Paluci", "Toda Obra"]);
        expect(l[1]).toMatchObject({ tipo: "Valor diferente", valorNota: 9800, diferenca: -200, pct: 2, dias: 10 });
        expect(l[2]).toMatchObject({ tipo: "Produto diferente", produtoNota: "Tocha; Cabo", produtoCard: "Hardcut" });
    });
    test("detalhe pode vir como texto JSON do banco", () => {
        const l = A.linhasNf([{ ...rows[0], detalhe: JSON.stringify(rows[0].detalhe) }], { agora: AGORA });
        expect(l[0].cliente).toBe("Paluci");
    });
    test("contagem por tipo", () => {
        expect(A.contagemNf(A.linhasNf(rows, { agora: AGORA }))).toEqual({ "Valor diferente": 2, "Produto diferente": 1, "Sem CNPJ válido no card": 1 });
    });
    test("lê só os achados ABERTOS das 4 checagens da conferência com o ZEN", async () => {
        const { sequelize } = require("../database");
        sequelize.query.mockResolvedValueOnce(rows);
        const l = await A.carregarNfAbertos(sequelize, { agora: AGORA });
        expect(sequelize.query.mock.calls[0][0]).toMatch(/resolvido_em IS NULL/);
        expect(sequelize.query.mock.calls[0][1].replacements.checagens).toEqual(A.CHECAGENS_NF);
        expect(l).toHaveLength(4);
    });
    test("planilha tem uma linha por card e o link clicável", async () => {
        const ws = await ler(await A.gerarPlanilhaNf(A.linhasNf(rows, { agora: AGORA }), { geradoEm: AGORA }));
        expect(ws.name).toBe("Cards x NF (ZEN)");
        expect(ws.getRow(1).getCell(1).value).toBe("Tipo");
        expect(ws.getRow(2).getCell(2).value).toBe("Favorito Grill");
        expect(ws.getRow(5).getCell(17).value.hyperlink).toMatch(/open-cards\/4/);
    });
    test("zerada: sai com a mensagem, para o anexo não parecer faltando", async () => {
        const ws = await ler(await A.gerarPlanilhaNf([]));
        expect(String(ws.getRow(2).getCell(1).value)).toMatch(/Nenhum card em aberto/);
    });
});

describe("leads sem CNPJ válido", () => {
    test("uma linha por lead, com o problema e o link", async () => {
        const ws = await ler(await A.gerarPlanilhaSemCnpj([{ titulo: "Sem CNPJ SA", problema: "CNPJ vazio", cnpj: "", dias: 13, responsavel: "André", contato: "Zé", origem: "Meta", etiquetas: "RD: Indústria", link: "https://app.pipefy.com/open-cards/77" }]));
        expect(ws.name).toBe("Leads sem CNPJ válido");
        expect(ws.getRow(2).getCell(1).value).toBe("Sem CNPJ SA");
        expect(ws.getRow(2).getCell(2).value).toBe("CNPJ vazio");
        expect(ws.getRow(2).getCell(9).value.hyperlink).toMatch(/77/);
    });
    test("zerada também sai com mensagem", async () => {
        const ws = await ler(await A.gerarPlanilhaSemCnpj([]));
        expect(String(ws.getRow(2).getCell(1).value)).toMatch(/Nenhum lead/);
    });
});

describe("relatório do agente mostra o resumo da planilha cards x NF (a lista de sem CNPJ está na seção do Agente PCI)", () => {
    test("com casos: total e quebra por tipo; zerado: mostra 0", () => {
        const a = montarEmail({ novos: [], pendentes: [], abertosTotal: 1, atuais: [{ chave: "x", checagem: "saldo_vs_razao", severidade: "media", titulo: "t" }], linhas: [], anexosFixos: { nf: { total: 3, porTipo: { "Valor diferente": 2, "Sem nota no ZEN": 1 } } } });
        expect(a.html).toMatch(/Planilhas anexas/); expect(a.html).toMatch(/3 \(Valor diferente: 2 · Sem nota no ZEN: 1\)/); expect(a.html).not.toMatch(/Leads sem CNPJ/);
        const b = montarEmail({ novos: [], pendentes: [], abertosTotal: 1, atuais: [{ chave: "x", checagem: "saldo_vs_razao", severidade: "media", titulo: "t" }], linhas: [], anexosFixos: { nf: { total: 0, porTipo: {} } } });
        expect(b.html).toMatch(/NF do ZEN: <strong>0<\/strong>/);
        expect(montarEmail({ novos: [], pendentes: [], abertosTotal: 0, atuais: [], linhas: [] }).html).not.toMatch(/Planilhas anexas/);
    });
});

describe("relatório único: seção do Agente PCI no e-mail (15/12/2026)", () => {
    test("seção aparece com a data e o miolo do resumo; sem seção, nada", () => {
        const base = { novos: [], pendentes: [], abertosTotal: 1, atuais: [{ chave: "x", checagem: "saldo_vs_razao", severidade: "media", titulo: "t" }], linhas: [] };
        const com = montarEmail({ ...base, pci: { dataBr: "14/12/2026", html: "<table><tr><td>cliente-pci</td></tr></table>" } });
        expect(com.assunto).toMatch(/Relatório do agente/); expect(com.html).toContain("Relatório diário do agente BMAX"); expect(com.html).toContain("Agente PCI: o que fez em 14/12/2026"); expect(com.html).toContain("cliente-pci");
        expect(montarEmail(base).html).not.toContain("Agente PCI: o que fez");
    });
});
