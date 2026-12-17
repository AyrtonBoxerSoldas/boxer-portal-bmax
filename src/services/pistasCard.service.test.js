const { extrairPistas, textoDosComentarios, cnpjValido, lacunasDoVendido } = require("./pistasCard.service");

describe("extrairPistas", () => {
    test("CEP com e sem a palavra CEP, pontuado ou não; telefone e CPF não viram CEP", () => {
        expect(extrairPistas("cliente em Campinas, CEP 13.015-000").ceps).toEqual(["13015000"]);
        expect(extrairPistas("CEP: 18730000 e também 09423-530").ceps).toEqual(["18730000", "09423530"]);
        expect(extrairPistas("fone (15) 99627-1462, CPF 265.307.938-01").ceps).toEqual([]);
    });
    test("CNPJ só entra se os dígitos verificadores batem", () => {
        expect(cnpjValido("11.222.333/0001-81")).toBe(true);
        expect(cnpjValido("11222333000182")).toBe(false);
        expect(extrairPistas("CNPJ 11.222.333/0001-81 e 12.345.678/0001-00").cnpjs).toEqual(["11222333000181"]);
    });
    test("quantidade e modelos", () => {
        const p = extrairPistas("Quer comprar 2 máquinas, uma Laser LQ 1250 e uma Hardmig 325 Flex");
        expect(p.quantidade).toBe(2);
        expect(p.modelos).toEqual(["LQ1250", "HARDMIG325"]);
        expect(extrairPistas("sem nada").quantidade).toBeNull();
        expect(extrairPistas("preço 1500 reais").quantidade).toBeNull();
    });
    test("processo de solda citado sem modelo (17/12/2026, achado real card 1490303625)", () => {
        expect(extrairPistas("Solda lataria... Indicada linha MIG da Boxer.").processos).toEqual(["MIG"]);
        expect(extrairPistas("corte Plasma e solda TIG").processos).toEqual(["Plasma", "TIG"]);
        expect(extrairPistas("quer uma multiprocesso ou multi-processo").processos).toEqual(["Multiprocesso"]);
        expect(extrairPistas("sem processo nenhum citado").processos).toEqual([]);
    });
});

describe("textoDosComentarios", () => {
    test("ignora o que o auditor e o Portal escreveram", () => {
        const t = textoDosComentarios([{ text: "🤖 Auditor: CEP 11111-111" }, { text: "[Tarefa · x · responsável Revenda]" }, { text: "Cliente em Itaí CEP 18730-000" }]);
        expect(extrairPistas(t).ceps).toEqual(["18730000"]);
    });
});

describe("lacunasDoVendido", () => {
    const ok = { pci: "PCI 5", cnpj: "11222333000181", valorTotal: "10.000,00", revenda: "Sem revenda", representante: "Sem representante", classePreco: "Classe 6", responsavel: "Ana" };
    test("card completo (venda direta) não tem lacuna", () => { expect(lacunasDoVendido(ok)).toEqual([]); });
    test("falta PCI, CNPJ e valor", () => {
        expect(lacunasDoVendido({ ...ok, pci: "", cnpj: "", valorTotal: "" }).map(l => l.campo)).toEqual(["PCI", "CNPJ", "Valor total"]);
    });
    test("CNPJ vazio mas achado nas notas vira sugestão", () => {
        const l = lacunasDoVendido({ ...ok, cnpj: "", textos: ["cnpj 11.222.333/0001-81"] });
        expect(l).toEqual([{ campo: "CNPJ", sugestao: "CNPJ achado nas notas/comentários: 11222333000181" }]);
    });
    test("revenda, representante, classe de preço e responsável são sempre obrigatórios ('Sem revenda' vale)", () => {
        expect(lacunasDoVendido({ ...ok, revenda: "", representante: "" }).map(l => l.campo)).toEqual(["Revenda/Loja", "Representante"]);
        expect(lacunasDoVendido({ ...ok, classePreco: "", responsavel: "" }).map(l => l.campo)).toEqual(["Classe de preço", "Responsável"]);
        expect(lacunasDoVendido({ ...ok, classePreco: "Sem Classe" }).map(l => l.campo)).toEqual(["Classe de preço"]);
    });
});
