jest.mock("../database", () => ({ sequelize: { query: jest.fn() } }));
const S = require("./pci12CardAberto.service");

const cand = (o = {}) => ({ card_id: "1", titulo: "Cliente", fase: "Negociação", deal_id: "rd1", desfecho: "vencido", ...o });
const mk = (lista, vivos = {}) => {
    const mover = jest.fn(async id => { vivos[id] = { fase: "Perdidos | Sem Perfil", pci: "PCI 12A" }; });
    return { mover, rastrear: jest.fn(), comentar: jest.fn(), listar: async () => lista, vivo: async id => vivos[id] || { fase: "Negociação", pci: "PCI 12A" } };
};

describe("reconciliarCardsAbertos", () => {
    test("fecha card 12A aberto cujo controle diz vencido/perdido, rastreia e comenta", async () => {
        const d = mk([cand(), cand({ card_id: "2", deal_id: "rd2", desfecho: "perdido" })]);
        const r = await S.reconciliarCardsAbertos({ deps: d });
        expect(r.fechados.map(x => x.cardId)).toEqual(["1", "2"]);
        expect(d.mover).toHaveBeenCalledWith("2", "perdido");
        expect(d.rastrear).toHaveBeenCalledTimes(2); expect(d.comentar).toHaveBeenCalledTimes(2);
    });
    test("simulação não grava nada", async () => {
        const d = mk([cand()]);
        const r = await S.reconciliarCardsAbertos({ dryRun: true, deps: d });
        expect(r.fechados[0].simulado).toBe(true); expect(d.mover).not.toHaveBeenCalled();
    });
    test("pula card que já está em fase final ou que deixou de ser 12A", async () => {
        const d = mk([cand(), cand({ card_id: "2" })], { 1: { fase: "Venda Efetiva", pci: "PCI 12A" }, 2: { fase: "Negociação", pci: "PCI 6" } });
        const r = await S.reconciliarCardsAbertos({ deps: d });
        expect(r.fechados).toEqual([]); expect(r.pulados).toHaveLength(2); expect(d.mover).not.toHaveBeenCalled();
    });
    test("se o card não sai da fase aberta, conta erro e não grava rastreio", async () => {
        const d = mk([cand()]); d.mover = jest.fn(async () => {});
        const r = await S.reconciliarCardsAbertos({ deps: d });
        expect(r.erros).toBe(1); expect(r.fechados).toEqual([]); expect(d.rastrear).not.toHaveBeenCalled();
    });
    test("respeita o limite por rodada", async () => {
        const lista = Array.from({ length: S.LIMITE_POR_RODADA + 5 }, (_, i) => cand({ card_id: String(i), deal_id: "r" + i }));
        const r = await S.reconciliarCardsAbertos({ deps: mk(lista) });
        expect(r.candidatos).toBe(lista.length); expect(r.fechados).toHaveLength(S.LIMITE_POR_RODADA);
    });
    test("ehFinal reconhece as fases finais", () => {
        expect(S.ehFinal("Perdidos | Sem Perfil")).toBe(true); expect(S.ehFinal("Timming ")).toBe(true); expect(S.ehFinal("Negociação")).toBe(false);
    });
});
