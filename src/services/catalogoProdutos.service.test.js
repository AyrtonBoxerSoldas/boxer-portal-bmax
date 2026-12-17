const C = require("./catalogoProdutos.service");
const it = (modelo, tipo) => ({ modelo, tipo, tokens: new Set(C.tokens(modelo)), compacto: modelo.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "") });
const itens = [
    it("Banco de cargas 650A para teste máquinas de solda", "acessorio"),
    it("HARDMIG450MV", "equipamento"),
    it("Roldana V x 1.2/1.6mm x ø30mm (HARDMIGs)", "acessorio"),
    it("Bico de contato 0.6mm M6 x 25mm BX15", "consumivel"),
];
describe("classificarMaquina (tabela de preços)", () => {
    test("Banco de carga é acessório (cai no escopo e na tabela)", async () => {
        const r = await C.classificarMaquina('["Banco de carga"]', { itens });
        expect(r.tipo).toBe("acessorio");
    });
    test("equipamento da família BMax não é tocado: quem decide é o Motor", async () => { expect((await C.classificarMaquina("Hardmig 450", { itens })).tipo).toBeNull(); });
    test("equipamento fora da família BMax é reconhecido pelo modelo", async () => { expect((await C.classificarMaquina("Touch 150", { itens: [it("TOUCH150BV - s/ máscara e picareta", "equipamento")] })).tipo).toBe("equipamento"); });
    test("consumível pela tabela", async () => { expect((await C.classificarMaquina("Bico de contato 0.6mm", { itens })).tipo).toBe("consumivel"); });
    test("misto (equipamento + acessório) e desconhecido não são classificados como acessório", async () => {
        expect((await C.classificarMaquina("Hardmig 450, Banco de carga", { itens })).tipo).toBeNull();
        expect((await C.classificarMaquina("Coisa que não existe", { itens })).tipo).toBeNull();
        expect((await C.classificarMaquina("", { itens })).tipo).toBeNull();
    });
    test("família BMax (Troly) nunca vira acessório fora do Portal: quem decide é o Motor", async () => {
        expect((await C.classificarMaquina("Troly 15", { itens: [it("TROLY 15 - com refrigerador", "acessorio")] })).tipo).toBeNull();
    });
    test("sem catálogo cai na lista do escopo (óculos/máscara/banco de carga)", async () => {
        expect((await C.classificarMaquina("Banco de carga", { itens: [] })).tipo).toBe("acessorio");
    });
    test("equipamento com modelo único na tabela: devolve o modelo exato (17/12/2026)", async () => {
        const r = await C.classificarMaquina("Touch 150", { itens: [it("TOUCH150BV - s/ máscara e picareta", "equipamento")] });
        expect(r.modelo).toBe("TOUCH150BV - s/ máscara e picareta");
    });
    test("equipamento com mais de um item, cada um de modelo diferente: modelo null (ambíguo)", async () => {
        const r = await C.classificarMaquina("Touch 150, Touch 200", { itens: [it("TOUCH150BV - s/ máscara e picareta", "equipamento"), it("TOUCH200XY - s/ máscara e picareta", "equipamento")] });
        expect(r.tipo).toBe("equipamento");
        expect(r.modelo).toBeNull();
    });
});

describe("encontrarModeloExato (17/12/2026, produto provável)", () => {
    test("texto bate com um único modelo da tabela: devolve o modelo", async () => {
        expect(await C.encontrarModeloExato("HARDMIG450", { itens })).toBe("HARDMIG450MV");
    });
    test("não bate com nada: null", async () => {
        expect(await C.encontrarModeloExato("Coisa que não existe", { itens })).toBeNull();
    });
    test("bate com mais de um modelo diferente (ambíguo): null, não adivinha", async () => {
        const dois = [it("ALUTIG 200 AC/DC", "equipamento"), it("ALUTIG 350 AC/DC", "equipamento")];
        expect(await C.encontrarModeloExato("ALUTIG", { itens: dois })).toBeNull();
    });
    test("texto vazio: null", async () => {
        expect(await C.encontrarModeloExato("", { itens })).toBeNull();
        expect(await C.encontrarModeloExato(null, { itens })).toBeNull();
    });
    test("acessório que cita o mesmo modelo no nome não gera ambiguidade (achado real, card 1490090485, 17/12/2026)", async () => {
        const catalogoComPecas = [
            it("ALUTIG200ACDC Tig 200A AC/DC 110/220V Boxer", "equipamento"),
            it("Placa de controle principal ALUTIG200ACDC", "acessorio"),
            it("Pedal controle remoto ALUTIG170 e 200ACDC", "acessorio"),
        ];
        expect(await C.encontrarModeloExato("ALUTIG200", { itens: catalogoComPecas })).toBe("ALUTIG200ACDC Tig 200A AC/DC 110/220V Boxer");
    });
});
