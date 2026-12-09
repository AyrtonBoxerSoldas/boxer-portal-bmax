jest.mock("../database", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("./email.service", () => ({ sendEmail: jest.fn() }));
jest.mock("./roboMonitor.service", () => ({ ESPERADOS: {}, LIM_CREDITOS_24H: 40, LIM_VALOR_24H: 25000 }));
const { achadosCreditoForaEscopo, checarCreditoForaEscopo, CHECAGENS } = require("./auditor.service");

const card = (id, maquina, extra = {}) => ({ title: `Cliente ${id} `, created_at: "2026-07-01T00:00:00Z", fields: [
    { field: { id: "m_quina_de_interesse" }, value: JSON.stringify(maquina) }, { field: { id: "segmento_de_produto" }, value: "Máquinas" },
    { field: { id: "perfil_pci" }, value: "PCI 11" }, { field: { id: "respons_vel" }, value: '["Carlos Alberto Fernandes "]' }], ...extra });

describe("comissão em venda fora do escopo BMax (09/12/2026)", () => {
    test("banco de carga com crédito: 1 achado por card somando as contas", () => {
        const c = card("1", ["Banco de carga"]);
        const a = achadosCreditoForaEscopo([
            { lead_id: "6a3d", tipo_agente: "representante", revenda: "Fernando Marques", liquido: 45, card_id: "1479802417", card: c },
            { lead_id: "6a3d", tipo_agente: "vendedor_interno", revenda: "Carlos Fernandes", liquido: 94.5, card_id: "1479802417", card: JSON.stringify(c) },
        ]);
        expect(a).toHaveLength(1);
        expect(a[0]).toMatchObject({ chave: "credito_fora_escopo:1479802417", checagem: "credito_fora_escopo", grupo: "dinheiro", severidade: "alta", link: "https://app.pipefy.com/open-cards/1479802417" });
        expect(a[0].detalhe.total).toBe(139.5);
        expect(a[0].detalhe.responsavel).toBe("Carlos Alberto Fernandes");
        expect(a[0].titulo).toMatch(/Fernando Marques R\$ 45,00/);
        expect(a[0].titulo).toMatch(/produto fora da tabela BMax: Banco de carga/);
    });
    test("consumível também é avisado (inclusive misturado com máquina no card)", () => {
        const a = achadosCreditoForaEscopo([{ lead_id: "x", tipo_agente: "vendedor_interno", revenda: "Billy", liquido: 40.88, card_id: "9", card: card("9", ["Consumíveis", "Hardcut 105X"]) }]);
        expect(a).toHaveLength(1);
        expect(a[0].titulo).toMatch(/consumível/);
    });
    test("máquina BMax com crédito: nada a avisar", () => {
        expect(achadosCreditoForaEscopo([{ lead_id: "y", tipo_agente: "revenda", revenda: "Ipanema", liquido: 500, card_id: "8", card: card("8", ["Hardmig 450 MV"]) }])).toEqual([]);
    });
    test("lê os créditos pelo contexto e está registrada nas checagens do auditor", async () => {
        const ctx = { db: { creditosComCard: jest.fn(async () => [{ lead_id: "z", tipo_agente: "representante", revenda: "Victor VLM", liquido: 9, card_id: "7", card: card("7", ["Consumíveis"]) }]) } };
        expect(await checarCreditoForaEscopo(ctx)).toHaveLength(1);
        expect(CHECAGENS.find(c => c.id === "credito_fora_escopo").cobre).toEqual(["credito_fora_escopo"]);
    });
});
