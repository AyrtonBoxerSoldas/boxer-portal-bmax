jest.mock("../database", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../logger", () => ({ logger: { error: jest.fn() } }));
const { sequelize } = require("../database");
const { podeAlertar, montarChave } = require("./erroAlertas.service");

// Simula a tabela bmax_erros_alertados em memória, respeitando a mesma lógica de SELECT/UPDATE/INSERT do serviço.
function montarBancoFalso() {
    const tabela = new Map();
    sequelize.query.mockImplementation(async (sql, opts) => {
        const chave = opts && opts.replacements && opts.replacements.chave;
        if (sql.startsWith("CREATE TABLE")) return [];
        if (sql.startsWith("SELECT")) { const row = tabela.get(chave); return row ? [row] : []; }
        if (sql.startsWith("UPDATE")) { const row = tabela.get(chave); if (row) row.ocorrencias++; return []; }
        if (sql.startsWith("INSERT")) { tabela.set(chave, { alertado_em: new Date(), ocorrencias: 1 }); return []; }
        return [];
    });
    return tabela;
}

describe("erroAlertas.service — reaviso de erro (23/12/2026)", () => {
    beforeEach(() => jest.clearAllMocks());

    test("montarChave normaliza id numérico e uuid da rota, pra não criar uma chave nova por registro", () => {
        expect(montarChave("GET", "/api/leads/123", "boom")).toBe(montarChave("GET", "/api/leads/456", "boom"));
        expect(montarChave("GET", "/api/leads/11111111-2222-3333-4444-555555555555", "boom"))
            .toBe(montarChave("GET", "/api/leads/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "boom"));
    });

    test("1ª ocorrência de um erro manda e-mail (alertar=true)", async () => {
        montarBancoFalso();
        const r = await podeAlertar("GET", "/api/x", "falhou");
        expect(r).toEqual({ alertar: true, ocorrenciasDesdeUltimoAviso: 0 });
    });

    test("2ª ocorrência do mesmo erro dentro da janela NÃO manda e-mail", async () => {
        const tabela = montarBancoFalso();
        await podeAlertar("GET", "/api/x", "falhou");
        const r2 = await podeAlertar("GET", "/api/x", "falhou");
        expect(r2).toEqual({ alertar: false });
        expect(tabela.get(montarChave("GET", "/api/x", "falhou")).ocorrencias).toBe(2);
    });

    test("depois da janela de reaviso, manda de novo e reseta ocorrencias", async () => {
        const tabela = montarBancoFalso();
        await podeAlertar("GET", "/api/x", "falhou");
        await podeAlertar("GET", "/api/x", "falhou"); // ocorrencias = 2, ainda dentro da janela
        const chave = montarChave("GET", "/api/x", "falhou");
        tabela.get(chave).alertado_em = new Date(Date.now() - 61 * 60000); // força passar a janela padrão (60 min)
        const r3 = await podeAlertar("GET", "/api/x", "falhou");
        expect(r3).toEqual({ alertar: true, ocorrenciasDesdeUltimoAviso: 2 });
        expect(tabela.get(chave).ocorrencias).toBe(1);
    });

    test("erro ao checar o banco falha aberto: alerta mesmo assim", async () => {
        sequelize.query.mockRejectedValue(new Error("conexão recusada"));
        const r = await podeAlertar("GET", "/api/x", "falhou");
        expect(r).toEqual({ alertar: true, ocorrenciasDesdeUltimoAviso: 0 });
    });
});
