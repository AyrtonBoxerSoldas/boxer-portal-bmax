// Regressão 24/11/2026: a virada para o Pipefy trocou o lead_id (RD 24 hex -> numérico) e o robô creditou tudo de novo.
jest.mock("../database", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("./rd.leads.service", () => ({ getLeads: jest.fn(), getCustomField: jest.fn(), vendaLiberadaParaComissao: jest.fn(() => true) }));
jest.mock("./cashback.service", () => ({ calcularComissoes: jest.fn() }));
jest.mock("./saldo.service", () => ({ creditarCashback: jest.fn(), debitarCashback: jest.fn() }));
jest.mock("./representantesInicio.service", () => {
    const real = jest.requireActual("./representantesInicio.service");
    return { ...real, carregarInicios: jest.fn(async () => new Map()) };
});
jest.mock("../logger", () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }));
const { sequelize } = require("../database");
const rd = require("./rd.leads.service"); const cashback = require("./cashback.service"); const saldo = require("./saldo.service");
const { RD_STAGE_VENDA_EFETIVADA } = require("../config/constants");

test("lead já creditado com o id do RD não é creditado de novo quando aparece com o id do Pipefy", async () => {
    rd.getLeads.mockResolvedValue([{ id: "1479806928", rd_deal_id: "6afc8da14f0472001d84e5a0", deal_stage: { id: RD_STAGE_VENDA_EFETIVADA }, amount_total: 10000, user: { name: "Ana" } }]);
    rd.getCustomField.mockImplementation((d, c) => ({ "REVENDA/LOJA": "Ipanema Soldas", "REPRESENTANTE": "Sem representante", "PERFIL PCI": "PCI 6", "CLASSE DE PREÇO": "1", "CNPJ": "11222333000181" })[c] || "");
    cashback.calcularComissoes.mockResolvedValue({ revenda: { valor: 825, comissaoPct: 8.25 } });
    sequelize.query.mockResolvedValue([{ lead_id: "6afc8da14f0472001d84e5a0", tipo_agente: "revenda", nome: "Ipanema Soldas (LT)", total_credito: 825 }]);
    const { recalcularComissoes } = require("./comissao.service");
    const r = await recalcularComissoes();
    expect(saldo.creditarCashback).not.toHaveBeenCalled();
    expect(r.ajustados).toBe(0);
});
test("lead novo (sem crédito sob nenhum dos dois ids) é creditado uma vez", async () => {
    saldo.creditarCashback.mockClear(); sequelize.query.mockResolvedValue([]);
    const { recalcularComissoes } = require("./comissao.service");
    await recalcularComissoes();
    expect(saldo.creditarCashback).toHaveBeenCalledTimes(1);
});

test("PCI que não contempla a revenda (ex.: PCI 3) não credita para a revenda, mesmo com o nome dela no card", async () => {
    saldo.creditarCashback.mockClear();
    rd.getLeads.mockResolvedValue([{ id: "9001", deal_stage: { id: RD_STAGE_VENDA_EFETIVADA }, amount_total: 50000, user: { name: "Ana" } }]);
    rd.getCustomField.mockImplementation((d, c) => ({ "REVENDA/LOJA": "Eletro Solda", "REPRESENTANTE": "Victor VLM", "PERFIL PCI": "PCI 3", "CLASSE DE PREÇO": "6", "CNPJ": "11222333000181" })[c] || "");
    cashback.calcularComissoes.mockResolvedValue({ revenda: { valor: 123, comissaoPct: 3 }, representante: { nome: "Victor VLM", valor: 500, comissaoPct: 1 } });
    sequelize.query.mockResolvedValue([]);
    const { recalcularComissoes } = require("./comissao.service");
    await recalcularComissoes();
    const agentes = saldo.creditarCashback.mock.calls.map(c => c[4]);
    expect(agentes).not.toContain("revenda");
    expect(agentes).toContain("representante");
});

describe("vendas retidas (regra de 05/12/2026): sem aprovação ou incompleta não gera dinheiro", () => {
    const venda = (extra = {}) => ({ id: "7001", name: "Cliente X", deal_stage: { id: RD_STAGE_VENDA_EFETIVADA }, amount_total: 20000, user: { name: "Ana" }, ...extra });
    const campos = (o = {}) => rd.getCustomField.mockImplementation((d, c) => ({ "REVENDA/LOJA": "WST", "REPRESENTANTE": "Caio P Mancini", "PERFIL PCI": "PCI 12B", "CLASSE DE PREÇO": "6", "CNPJ": "11222333000181", ...o })[c] || "");
    beforeEach(() => { saldo.creditarCashback.mockClear(); saldo.debitarCashback.mockClear(); sequelize.query.mockResolvedValue([]); cashback.calcularComissoes.mockResolvedValue({ revenda: { valor: 400, comissaoPct: 0.02 }, representante: { nome: "Caio P Mancini", valor: 200, comissaoPct: 0.01 } }); rd.vendaLiberadaParaComissao.mockImplementation(() => true); });
    test("venda sem a etiqueta RD: Indústria fica retida: não credita e é listada", async () => {
        rd.vendaLiberadaParaComissao.mockImplementation(() => false);
        rd.getLeads.mockResolvedValue([venda({ etiquetas: ["Qualificado"] })]); campos();
        const r = await require("./comissao.service").recalcularComissoes();
        expect(saldo.creditarCashback).not.toHaveBeenCalled();
        expect(r.retidos_aprovacao).toHaveLength(1); expect(r.retidos_aprovacao[0].id).toBe("7001");
    });
    test("venda sem CNPJ fica retida e lista o campo faltando", async () => {
        rd.getLeads.mockResolvedValue([venda()]); campos({ "CNPJ": "" });
        const r = await require("./comissao.service").recalcularComissoes();
        expect(saldo.creditarCashback).not.toHaveBeenCalled();
        expect(r.retidos_incompletos[0].faltando).toEqual(["CNPJ"]);
    });
    test("venda sem classe de preço ou sem responsável fica retida", async () => {
        rd.getLeads.mockResolvedValue([venda({ user: null })]); campos({ "CLASSE DE PREÇO": "" });
        const r = await require("./comissao.service").recalcularComissoes();
        expect(saldo.creditarCashback).not.toHaveBeenCalled();
        expect(r.retidos_incompletos[0].faltando).toEqual(["Classe de preço", "Responsável"]);
    });
    test("retida não debita o que já foi pago", async () => {
        sequelize.query.mockResolvedValue([{ lead_id: "7001", tipo_agente: "revenda", nome: "WST", total_credito: 400 }]);
        rd.getLeads.mockResolvedValue([venda()]); campos({ "CNPJ": "" });
        await require("./comissao.service").recalcularComissoes();
        expect(saldo.debitarCashback).not.toHaveBeenCalled();
    });
    test("PCI 12B completa e aprovada paga revenda e representante", async () => {
        rd.getLeads.mockResolvedValue([venda()]); campos();
        await require("./comissao.service").recalcularComissoes();
        expect(saldo.creditarCashback.mock.calls.map(c => c[4]).sort()).toEqual(["representante", "revenda"]);
    });
    test("'Sem revenda' (grafia do Pipefy) não credita conta fantasma para a revenda", async () => {
        rd.getLeads.mockResolvedValue([venda({ etiquetas: ["RD: Indústria"] })]); campos({ "REVENDA/LOJA": "Sem revenda", "PERFIL PCI": "PCI 6" });
        await require("./comissao.service").recalcularComissoes();
        const credRevenda = saldo.creditarCashback.mock.calls.filter(c => c[4] === "revenda");
        expect(credRevenda).toHaveLength(0);
    });
});

describe("início do representante no BMax (07/12/2026)", () => {
    const inicio = require("./representantesInicio.service");
    const venda = fechado => ({ id: "9100", deal_stage: { id: RD_STAGE_VENDA_EFETIVADA }, amount_total: 10000, closed_at: fechado, user: { name: "Ana" } });
    const prepara = (fechado, existente) => {
        saldo.creditarCashback.mockClear(); saldo.debitarCashback.mockClear();
        rd.getLeads.mockResolvedValue([venda(fechado)]);
        rd.getCustomField.mockImplementation((d, c) => ({ "REVENDA/LOJA": "Sem revenda", "REPRESENTANTE": "Hugo Carpanese", "PERFIL PCI": "PCI 6", "CLASSE DE PREÇO": "1", "CNPJ": "11222333000181" }[c]));
        cashback.calcularComissoes.mockResolvedValue({ revenda: null, representante: { nome: "Hugo Carpanese", valor: 170, comissaoPct: 1.7 } });
        sequelize.query.mockResolvedValue(existente || []);
        inicio.carregarInicios.mockResolvedValue(new Map([["hugo carpanese", { desde: "2026-11-01", nome: "Hugo Carpanese" }]]));
    };
    test("venda fechada ANTES do início não credita o representante", async () => {
        prepara("2026-10-20");
        const r = await require("./comissao.service").recalcularComissoes();
        expect(saldo.creditarCashback).not.toHaveBeenCalled();
        expect(r.representante_fora_do_periodo).toHaveLength(1);
    });
    test("venda fechada ANTES do início estorna o que já tinha sido pago", async () => {
        prepara("2026-10-20", [{ lead_id: "9100", tipo_agente: "representante", nome: "Hugo Carpanese", total_credito: 170 }]);
        await require("./comissao.service").recalcularComissoes();
        expect(saldo.debitarCashback).toHaveBeenCalledWith("Hugo Carpanese", 170, expect.any(String), null, "representante", "9100");   // grava o lead: sem isso o robô repetia o débito a cada rodada
    });
    test("estorno já feito (crédito 170 e débito 170 no mesmo lead) NÃO é debitado de novo (regressão 09/12/2026: Hugo -R$ 1.575)", async () => {
        prepara("2026-10-20", [{ lead_id: "9100", tipo_agente: "representante", nome: "Hugo Carpanese", total_credito: 0 }]);
        await require("./comissao.service").recalcularComissoes();
        expect(saldo.debitarCashback).not.toHaveBeenCalled();
        expect(saldo.creditarCashback).not.toHaveBeenCalled();
    });
    test("venda fechada na data de início ou depois credita normalmente", async () => {
        prepara("2026-11-01");
        await require("./comissao.service").recalcularComissoes();
        expect(saldo.creditarCashback).toHaveBeenCalledTimes(1);
    });
    test("cadastro ilegível: não credita nem estorna representante", async () => {
        prepara("2026-10-20", [{ lead_id: "9100", tipo_agente: "representante", nome: "Hugo Carpanese", total_credito: 170 }]);
        inicio.carregarInicios.mockRejectedValue(new Error("fora do ar"));
        await require("./comissao.service").recalcularComissoes();
        expect(saldo.creditarCashback).not.toHaveBeenCalled();
        expect(saldo.debitarCashback).not.toHaveBeenCalled();
    });
});
