const R = require("./auditorRelatorio.service");

const ach = (chave, checagem, detalhe = {}, extra = {}) => ({ chave, checagem, severidade: "media", titulo: "T " + chave + " · responsável: X", detalhe, link: "https://app.pipefy.com/open-cards/1", acao: "corrigir", ...extra });
const cards = new Map([["10", { responsavel: "Carlos Fernandes", nome: "Cliente 10", revenda: "Luitex", representante: "Victor" }], ["11", { responsavel: "", nome: "Cliente 11" }]]);

describe("responsável por ação", () => {
    test("usa o responsável do achado, depois o do card no Pipefy, e a gestão para o que não é de card", () => {
        expect(R.resolverResponsavel(ach("a", "venda_valor_zen", { card: "10", responsavel: "Billy" }), cards)).toBe("Billy");
        expect(R.resolverResponsavel(ach("b", "mudanca_campos", { card: "10" }), cards)).toBe("Carlos Fernandes");
        expect(R.resolverResponsavel(ach("c", "mudanca_campos", { card: "11" }), cards)).toBe(R.SEM_RESPONSAVEL);
        expect(R.resolverResponsavel(ach("d", "venda_valor_zen", { card: "10", responsavel: "(ninguém)" }), cards)).toBe("Carlos Fernandes");
        for (const t of ["saldo_vs_razao", "robo_sem_sucesso", "cheque_usado_sem_baixa", "creditos_anormais"]) expect(R.resolverResponsavel(ach("e", t, { responsavel: "Billy" }), cards)).toBe(R.GESTAO);
    });
    test("grava o responsável no detalhe, sem mexer nos achados agrupados do PCI12a", () => {
        const a = ach("a", "mudanca_campos", { card: "10" }), g = ach("g", "pci12a_sem_resposta", { revenda: "R", cards: [{ id: "5", nome: "N", dias: 50, responsavel: "André Coelho" }] });
        R.enriquecerResponsavel([a, g], cards);
        expect(a.detalhe.responsavel).toBe("Carlos Fernandes");
        expect(g.detalhe.responsavel).toBeUndefined();
    });
});

describe("linhas de ação", () => {
    const agora = new Date("2026-11-30T12:00:00Z");
    test("novos primeiro, dias em aberto contados da primeira vez, link do Pipefy, PCI12a vira uma linha por card", () => {
        const achados = [
            ach("velho", "venda_valor_zen", { card: "10", nome: "Cliente 10", responsavel: "Billy" }, { severidade: "alta" }),
            ach("novo", "venda_sem_nota_zen", { card: "11", nome: "Cliente 11", responsavel: "Lucas" }),
            ach("12a", "pci12a_sem_resposta", { revenda: "WST", cards: [{ id: "77", nome: "Card A", dias: 52, representante: "Rep", responsavel: "André Coelho" }, { id: "78", nome: "Card B", dias: 20, representante: "Rep", responsavel: "André Coelho" }] }),
        ];
        const l = R.linhasDeAcao(achados, { novos: new Set(["novo"]), primeiraVez: new Map([["velho", "2026-11-21T12:00:00Z"], ["12a", "2026-11-26T12:00:00Z"]]), temas: new Map([["venda_valor_zen", "Valor diferente"]]), agora, cardsPorId: cards });
        expect(l).toHaveLength(4);
        expect(l[0]).toMatchObject({ chave: "novo", novo: true, dias: 0, responsavel: "Lucas" });
        const velho = l.find(x => x.chave === "velho");
        expect(velho).toMatchObject({ novo: false, dias: 9, responsavel: "Billy", temaTitulo: "Valor diferente" });
        expect(velho.o_que).not.toMatch(/responsável:/);
        const doze = l.filter(x => x.chave === "12a");
        expect(doze.map(x => x.link)).toEqual(["https://app.pipefy.com/open-cards/77", "https://app.pipefy.com/open-cards/78"]);
        expect(doze[0].dias).toBe(52);
    });
    test("resumo por responsável conta ações, novas, altas e a mais antiga", () => {
        const l = [{ responsavel: "A", novo: true, severidade: "alta", dias: 0 }, { responsavel: "A", novo: false, severidade: "media", dias: 9 }, { responsavel: "B", novo: false, severidade: "media", dias: 3 }];
        const r = R.resumoPorResponsavel(l);
        expect(r[0]).toMatchObject({ responsavel: "A", total: 2, novos: 1, altas: 1, maisAntigoDias: 9 });
        expect(r[1]).toMatchObject({ responsavel: "B", total: 1 });
    });
});

describe("planilha", () => {
    const ExcelJS = require("exceljs");
    const linhas = [
        { chave: "1", novo: true, dias: 0, severidade: "alta", tema: "t", temaTitulo: "Tema 1", cliente: "Cliente 1", revenda: "R", representante: "P", o_que: "erro 1", acao: "corrigir 1", responsavel: "Billy", link: "https://app.pipefy.com/open-cards/1" },
        { chave: "2", novo: false, dias: 8, severidade: "media", tema: "t", temaTitulo: "Tema 2", cliente: "Cliente 2", revenda: "", representante: "", o_que: "erro 2", acao: "corrigir 2", responsavel: "Carlos / Lucas", link: "https://app.pipefy.com/open-cards/2" },
    ];
    test("completa: resumo, todas as ações e uma aba por responsável, com link", async () => {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await R.gerarPlanilha(linhas));
        expect(wb.worksheets.map(w => w.name)).toEqual(["Resumo", "Todas as ações", "Billy", "Carlos Lucas"]);
        const todas = wb.getWorksheet("Todas as ações");
        expect(todas.getRow(2).getCell(11).value.hyperlink).toBe("https://app.pipefy.com/open-cards/1");
        expect(todas.getRow(2).getCell(2).value).toBe("NOVO");
    });
    test("de um responsável só traz as ações dele", async () => {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await R.gerarPlanilha(linhas, { apenasResponsavel: "Billy" }));
        expect(wb.worksheets.map(w => w.name)).toEqual(["Resumo", "Minhas ações"]);
        expect(wb.getWorksheet("Minhas ações").rowCount).toBe(2);
    });
});
