const { planejarVendaRevenda, opcaoDoItem } = require("./vendasRevenda.service");

const OPC = { maquina: ["Laser LQ1250", "Hardmig 325 Flex", "Migflex 160", "Migflex 250", "Migflex 280", "Banco de carga", "Consumíveis", "Outro", "Não sabe"], segmento: ["Máquinas", "Laser", "Robo", "Não se aplica"] };
const nf = (numero, data, total, id = numero) => ({ id, numero, data, total, cab: {} });
const it = (descricao, quantidade, valor_produto) => ({ codigo: "x", descricao, quantidade, valor_produto });
const base = { interesse: "", maquinas: [], produtos: "1x PRIMEIRA COMPRA — R$ 1,00", segmento: "", valor: "", fechadoEm: "2026-10-13", criadoEm: "2026-09-18" };
const campo = (p, c) => (p.campos.find(x => x.campo === c) || {}).para;

describe("vendas de revenda (casos reais de 18/12/2026)", () => {
    test("Zatti: sem valor, uma nota (banco de carga): valor, produtos, máquina e segmento Não se aplica", () => {
        const n = nf(146707, "2026-10-07", 3854.13);
        const p = planejarVendaRevenda({ v: base, nfs: [n], itensDe: () => [it("Banco de cargas 650A para teste máquinas de solda", 1, 3854.13)], opcoes: OPC });
        expect(campo(p, "interesse_compra_ou_revenda")).toBe("Revenda");
        expect(campo(p, "valor_total")).toBe("3.854,13");
        expect(campo(p, "m_quina_de_interesse")).toEqual(["Banco de carga"]);
        expect(campo(p, "segmento_de_produto")).toBe("Não se aplica");
        expect(campo(p, "produtos")).toMatch(/^1x Banco de cargas 650A.* — R\$ 3\.854,13$/);
    });
    test("Fermaquinas: valor do card = nota; máquina Migflex 160 e segmento Máquinas; valor não é tocado", () => {
        const n = nf(137334, "2026-08-04", 4325.12);
        const p = planejarVendaRevenda({ v: { ...base, valor: "4.325,12", fechadoEm: "2026-08-03" }, nfs: [n], itensDe: () => [it("Luva MIG MAG", 2, 85.46), it("MIGFLEX160BV - S/ Máscara e picareta", 2, 3770.6), it("Arame Mig E70S-6 0,8mm 5kg Boxer", 5, 454.3)], opcoes: OPC });
        expect(campo(p, "m_quina_de_interesse")).toEqual(["Migflex 160"]);
        expect(campo(p, "segmento_de_produto")).toBe("Máquinas");
        expect(p.campos.find(x => x.campo === "valor_total")).toBeUndefined();
        expect(p.alertas).toEqual([]);
    });
    test("Terra Viva: nenhuma nota fecha o valor do card: nada de nota é preenchido, vira alerta", () => {
        const p = planejarVendaRevenda({ v: { ...base, valor: "16.127,43", fechadoEm: "2026-09-03" }, nfs: [nf(141510, "2026-09-02", 11358.29)], itensDe: () => [it("MIGFLEX160BV - S/ Máscara e picareta", 2, 4122.42)], opcoes: OPC });
        expect(p.campos.map(x => x.campo)).toEqual(["interesse_compra_ou_revenda"]);
        expect(p.alertas[0]).toMatch(/nenhuma nota.*fecha o valor.*141510/);
    });
    test("duas notas na janela e card sem valor: não adivinha", () => {
        const p = planejarVendaRevenda({ v: base, nfs: [nf(1, "2026-10-10", 100), nf(2, "2026-10-12", 200)], itensDe: () => [], opcoes: OPC });
        expect(p.campos.map(x => x.campo)).toEqual(["interesse_compra_ou_revenda"]);
        expect(p.alertas[0]).toMatch(/2 notas/);
    });
    test("J C Máquinas (diferença de R$ 4,20 = 0,13%): segue; itens sem opção viram Máquina 'Outro' + nomes no comentário; valor preenchido não é trocado", () => {
        const p = planejarVendaRevenda({ v: { ...base, valor: "3.272,87", fechadoEm: "2026-06-16" }, nfs: [nf(130667, "2026-06-16", 3277.07)], itensDe: () => [it("MINI MONSTRO", 2, 789.54), it("MINI FLAMA", 2, 960.76), it("Arame Mig auto protegido E71T-11 0,8mm 1kg", 3, 129.33), it("OPTIARC 70 - Mascara de solda automatica", 2, 163.38)], opcoes: OPC });
        expect(campo(p, "produtos")).toMatch(/2x MINI MONSTRO/);
        expect(campo(p, "m_quina_de_interesse")).toEqual(["Outro"]);
        expect(campo(p, "segmento_de_produto")).toBe("Máquinas");
        expect(p.observacao.join(" ")).toMatch(/MINI MONSTRO; MINI FLAMA/);
        expect(p.observacao.join(" ")).not.toMatch(/Arame|OPTIARC/);
        expect(p.campos.find(x => x.campo === "valor_total")).toBeUndefined();
        expect(p.alertas.join(" ")).toMatch(/difere do pedido/);
    });
    test("nota só de consumíveis: Máquina 'Consumíveis' e Segmento 'Não se aplica'", () => {
        const p = planejarVendaRevenda({ v: { ...base, valor: "100,00", fechadoEm: "2026-10-13" }, nfs: [nf(9, "2026-10-12", 100)], itensDe: () => [it("Arame Mig E70S-6 0,8mm 5kg Boxer", 5, 100)], opcoes: OPC });
        expect(campo(p, "m_quina_de_interesse")).toEqual(["Consumíveis"]);
        expect(campo(p, "segmento_de_produto")).toBe("Não se aplica");
    });
    test("campos já preenchidos não são trocados e nada é consultado", () => {
        const p = planejarVendaRevenda({ v: { interesse: "Revenda", maquinas: ["Migflex 160"], produtos: "2x Migflex", segmento: "Máquinas", valor: "10,00", fechadoEm: "2026-10-13" }, nfs: [], itensDe: () => [], opcoes: OPC });
        expect(p).toEqual({ campos: [], alertas: [], nota: null, observacao: [] });
    });
    test("opcaoDoItem: casa pelo começo da descrição, sem 'Outro'/'Não sabe'", () => {
        expect(opcaoDoItem({ descricao: "MIGFLEX280 - Multi-processo 280A" }, OPC.maquina)).toBe("Migflex 280");
        expect(opcaoDoItem({ descricao: "Outro qualquer" }, OPC.maquina)).toBeNull();
    });
});
