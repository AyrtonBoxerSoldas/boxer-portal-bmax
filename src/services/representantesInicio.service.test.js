jest.mock("../config/supabaseSistemas", () => ({ sbSistemasService: jest.fn() }));
const { sbSistemasService } = require("../config/supabaseSistemas");
const { carregarInicios, representanteElegivel, limparCache } = require("./representantesInicio.service");

const mapa = new Map([
    ["hugo carpanese", { desde: "2026-11-01", nome: "Hugo Carpanese" }],
    ["caio p mancini", { desde: "2026-05-01", nome: "Caio P Mancini" }],
    ["novo rep", { desde: null, nome: "Novo Rep" }],
]);

describe("representanteElegivel", () => {
    test("fechada antes do início: não", () => expect(representanteElegivel(mapa, "Hugo Carpanese", "2026-10-31").ok).toBe(false));
    test("fechada no dia do início: sim", () => expect(representanteElegivel(mapa, "Hugo Carpanese", "2026-11-01").ok).toBe(true));
    test("aceita data com hora e nome em outra caixa", () => expect(representanteElegivel(mapa, "hugo CARPANESE", "2026-11-20T10:00:00Z").ok).toBe(true));
    test("cadastro novo sem data: nunca recebe (novo cadastro não paga por engano)", () => expect(representanteElegivel(mapa, "Novo Rep", "2026-12-01").ok).toBe(false));
    test("sem data de fechamento: só quem está desde o começo", () => {
        expect(representanteElegivel(mapa, "Caio P Mancini", null).ok).toBe(true);
        expect(representanteElegivel(mapa, "Hugo Carpanese", null).ok).toBe(false);
    });
    test("fora do cadastro mantém o comportamento antigo", () => expect(representanteElegivel(mapa, "Cristina Perez", "2026-12-01").ok).toBe(true));
});

describe("carregarInicios", () => {
    beforeEach(() => { limparCache(); sbSistemasService.mockReset(); });
    test("indexa por nome, alias e e-mail; duplicado com data prevalece", async () => {
        sbSistemasService.mockResolvedValue([
            { nome: "a@x.com", email: "a@x.com", rd_alias: null, bmax_desde: null },
            { nome: "Ana", email: "a@x.com", rd_alias: "Ana RD", bmax_desde: "2026-11-01" },
        ]);
        const m = await carregarInicios();
        expect(m.get("a@x.com").desde).toBe("2026-11-01");
        expect(m.get("ana rd").desde).toBe("2026-11-01");
    });
    test("falha de leitura lança e não guarda cache", async () => {
        sbSistemasService.mockRejectedValueOnce(new Error("x"));
        await expect(carregarInicios()).rejects.toThrow();
        sbSistemasService.mockResolvedValue([]);
        await expect(carregarInicios()).resolves.toBeInstanceOf(Map);
    });
});
