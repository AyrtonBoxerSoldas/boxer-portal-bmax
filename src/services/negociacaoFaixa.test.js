const { normalizarFaixaValor } = require("./negociacao.service");

describe("Faixa de valor da Nova Negociação", () => {
    test("máquina exige 'Até' ou 'Acima de R$ 25 mil'", () => {
        expect(normalizarFaixaValor("Máquinas", "Até R$ 25 mil")).toBe("Até R$ 25 mil");
        expect(normalizarFaixaValor("Máquinas", "Acima de R$ 25 mil")).toBe("Acima de R$ 25 mil");
        expect(() => normalizarFaixaValor("Máquinas", "")).toThrow(/Faixa de valor/);
        expect(() => normalizarFaixaValor("Máquinas", "Não se aplica (robô ou laser)")).toThrow(/Faixa de valor/);
    });
    test("laser e robô sempre 'Não se aplica', mesmo que o navegador mande outra coisa", () => {
        expect(normalizarFaixaValor("Laser", "")).toBe("Não se aplica (robô ou laser)");
        expect(normalizarFaixaValor("Robo", "Acima de R$ 25 mil")).toBe("Não se aplica (robô ou laser)");
    });
    test("sem segmento conhecido só aceita valores válidos", () => {
        expect(normalizarFaixaValor(undefined, "Até R$ 25 mil")).toBe("Até R$ 25 mil");
        expect(normalizarFaixaValor(undefined, "lixo")).toBeNull();
    });
});
