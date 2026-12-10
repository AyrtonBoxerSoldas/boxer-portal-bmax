const { ehCnpjProprio } = require("./cnpjProprio");
const { achadosCnpjProprio } = require("./auditor.service");
const R = require("./auditorRelatorio.service");

const card = (id, { cnpj, fase = "Negociação", criado = "2026-12-12T12:00:00Z", pci = "PCI 12", revenda = "Ultra Maquinas" }) => ({
    card_id: id,
    card: {
        title: "Card " + id, created_at: criado, current_phase: { name: fase },
        fields: [
            { field: { id: "cnpj" }, value: cnpj },
            { field: { id: "perfil_pci" }, value: pci },
            { field: { id: "revenda_loja" }, value: revenda },
        ],
    },
});

describe("ehCnpjProprio", () => {
    afterEach(() => { delete process.env.CNPJS_PROPRIOS; });
    test("Tekweld com e sem pontuação, matriz e filial", () => {
        expect(ehCnpjProprio("13.881.630/0001-64")).toBe(true);
        expect(ehCnpjProprio("13881630000164")).toBe(true);
        expect(ehCnpjProprio("13.881.630/0002-45")).toBe(true);
    });
    test("cliente comum, vazio e CNPJ incompleto não são próprios", () => {
        expect(ehCnpjProprio("51.396.046/0001-02")).toBe(false);
        expect(ehCnpjProprio("")).toBe(false);
        expect(ehCnpjProprio(null)).toBe(false);
        expect(ehCnpjProprio("13881630")).toBe(false);
    });
    test("lista configurável por CNPJS_PROPRIOS", () => {
        process.env.CNPJS_PROPRIOS = "51.396.046/0001-02, 13881630";
        expect(ehCnpjProprio("51396046000102")).toBe(true);
        expect(ehCnpjProprio("13881630000164")).toBe(true);
    });
});

describe("achadosCnpjProprio (auditor, só avisa)", () => {
    test("card aberto com CNPJ próprio gera achado médio com link", () => {
        const a = achadosCnpjProprio([card("1480453932", { cnpj: "13881630000164" })]);
        expect(a).toHaveLength(1);
        expect(a[0]).toMatchObject({ chave: "cnpj_proprio:1480453932", checagem: "cnpj_proprio", severidade: "media", grupo: "cards" });
        expect(a[0].link).toBe("https://app.pipefy.com/open-cards/1480453932");
    });
    test("Perdidos e cliente comum ficam de fora", () => {
        expect(achadosCnpjProprio([
            card("1", { cnpj: "13881630000164", fase: "Perdidos | Sem Perfil" }),
            card("2", { cnpj: "51396046000102" }),
        ])).toEqual([]);
    });
    test("venda antiga (Viviane, 30/11) fica como está; venda nova gera achado alto", () => {
        const a = achadosCnpjProprio([
            card("1485028622", { cnpj: "13.881.630/0001-64", fase: "Venda Efetiva", criado: "2026-11-30T18:58:53Z" }),
            card("9", { cnpj: "13.881.630/0001-64", fase: "Venda Efetiva", criado: "2026-12-11T10:00:00Z" }),
        ]);
        expect(a.map(x => x.detalhe.card)).toEqual(["9"]);
        expect(a[0].severidade).toBe("alta");
    });
    test("responsável pelo tema é a Gestão", () => {
        expect(R.TEMAS_GESTAO.has("cnpj_proprio")).toBe(true);
    });
});
