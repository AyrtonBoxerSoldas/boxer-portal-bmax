const E = require("./etiquetasEfetivas");

describe("12A vendido pela revenda: RD: BMAX no Pipefy, venda Indústria no Portal", () => {
    test("RD: BMAX + 12A – Vendido é lido como RD: Indústria; as demais etiquetas ficam", () => {
        expect(E.etiquetasEfetivas(["RD: BMAX", "12A – Vendido (revenda)", "Meta Ads"])).toEqual(["12A – Vendido (revenda)", "Meta Ads", "RD: Indústria"]);
    });
    test("lead BMAX comum (blindada, sem a etiqueta do 12A) continua RD: BMAX", () => {
        const l = ["RD: BMAX", "Meta Ads"];
        expect(E.etiquetasEfetivas(l)).toEqual(l);
    });
    test("12A ainda aberto (RD: Indústria + 12A – Revenda atende) e 12A vendido que ainda não trocou não mudam", () => {
        expect(E.etiquetasEfetivas(["RD: Indústria", "12A – Revenda atende"])).toEqual(["RD: Indústria", "12A – Revenda atende"]);
        expect(E.etiquetasEfetivas(["RD: Indústria", "12A – Vendido (revenda)"])).toEqual(["RD: Indústria", "12A – Vendido (revenda)"]);
    });
    test("card com as duas etiquetas de funil não duplica RD: Indústria", () => {
        expect(E.etiquetasEfetivas(["RD: Indústria", "RD: BMAX", "12A – Vendido (revenda)"])).toEqual(["RD: Indústria", "12A – Vendido (revenda)"]);
    });
    test("entradas inválidas não quebram", () => {
        expect(E.etiquetasEfetivas(undefined)).toEqual([]);
        expect(E.etiquetasEfetivasDoCard({})).toEqual([]);
        expect(E.etiquetasEfetivasDoCard({ labels: [{ id: "1", name: "RD: BMAX" }, { id: "2", name: "12A – Vendido (revenda)" }] })).toContain("RD: Indústria");
    });
    test("reconhece a etiqueta com hífen simples e caixa diferente", () => {
        expect(E.ehVendido12a("12A - vendido (Revenda)")).toBe(true);
        expect(E.ehVendido12a("12A – Revenda atende")).toBe(false);
    });
    test("o Portal enxerga o card como antes da troca: aparece, gera comissão e não é funil BMAX", () => {
        const rd = require("./rd.leads.service");
        const card = { etiquetas: E.etiquetasEfetivas(["RD: BMAX", "12A – Vendido (revenda)"]) };
        expect(rd.ehFunilPortal(card)).toBe(true);
        expect(rd.ehFunilPortal({ etiquetas: ["RD: BMAX"] })).toBe(false);   // blindada comum continua fora
    });
    test("12A vendido não trava nova negociação do CNPJ, nem na Consulta de Lead (Motor) nem na Nova Negociação; card aberto comum continua travando", () => {
        const rd = require("./rd.leads.service");
        const fase = { id: "negociacao-qualquer" };
        const vendido = { etiquetas: ["RD: Indústria"], vendido_12a: true, deal_stage: fase };
        const aberto = { etiquetas: ["RD: Indústria"], vendido_12a: false, deal_stage: fase };
        expect(rd.dealBloqueiaDuplicata(vendido)).toBe(false);
        expect(rd.dealBloqueiaDuplicata(aberto)).toBe(true);
        expect(rd.ehBmaxPipefy(vendido)).toBe(false);                    // Consulta do Motor não mostra "FUNIL BMAX"
        expect(rd.ehBmaxPipefy({ etiquetas: ["RD: BMAX"] })).toBe(true);  // blindada comum continua aparecendo
    });
    test("plano da troca: tira Indústria, põe BMAX e Vendido, preserva o resto; idempotente", () => {
        const ids = { bmax: "B", industria: "I", vendido: "V" };
        const p = E.planoTrocaVendido([{ id: "I" }, { id: "9" }], ids);
        expect(p).toEqual({ ids: ["9", "B", "V"], muda: true });
        expect(E.planoTrocaVendido([{ id: "9" }, { id: "B" }, { id: "V" }], ids).muda).toBe(false);
        expect(E.planoTrocaVendido([{ id: "I" }, { id: "V" }], ids).ids).toEqual(["V", "B"]);
    });
});
