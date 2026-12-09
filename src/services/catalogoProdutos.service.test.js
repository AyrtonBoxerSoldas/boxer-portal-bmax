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
});
