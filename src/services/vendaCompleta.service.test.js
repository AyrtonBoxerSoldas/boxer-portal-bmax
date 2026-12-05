const { lacunasObrigatorias } = require("./vendaCompleta.service");
const ok = { pci: "PCI 6", cnpj: "11.222.333/0001-81", revenda: "WST", representante: "Caio P Mancini", classePreco: "Classe 6", responsavel: "Ana" };

describe("lacunasObrigatorias (campos obrigatórios da venda)", () => {
    test("venda completa não tem lacuna", () => { expect(lacunasObrigatorias(ok)).toEqual([]); });
    test("'Sem revenda' e 'Sem representante' são respostas válidas", () => {
        expect(lacunasObrigatorias({ ...ok, revenda: "Sem revenda", representante: "Sem representante" })).toEqual([]);
    });
    test("PCI vazio ou 'Sem PCI' é lacuna", () => {
        expect(lacunasObrigatorias({ ...ok, pci: "" })).toEqual(["PCI"]);
        expect(lacunasObrigatorias({ ...ok, pci: "Sem PCI" })).toEqual(["PCI"]);
    });
    test("CNPJ precisa ter 14 dígitos", () => {
        expect(lacunasObrigatorias({ ...ok, cnpj: "" })).toEqual(["CNPJ"]);
        expect(lacunasObrigatorias({ ...ok, cnpj: "123.456.789-09" })).toEqual(["CNPJ"]);
    });
    test("classe de preço: vazia ou 'Sem Classe' é lacuna", () => {
        expect(lacunasObrigatorias({ ...ok, classePreco: "" })).toEqual(["Classe de preço"]);
        expect(lacunasObrigatorias({ ...ok, classePreco: "Sem Classe" })).toEqual(["Classe de preço"]);
    });
    test("revenda, representante e responsável vazios (ou '-') são lacunas", () => {
        expect(lacunasObrigatorias({ ...ok, revenda: "-", representante: "", responsavel: "" })).toEqual(["Revenda/Loja", "Representante", "Responsável"]);
    });
    test("tudo vazio lista os seis campos", () => { expect(lacunasObrigatorias({})).toHaveLength(6); });
});
