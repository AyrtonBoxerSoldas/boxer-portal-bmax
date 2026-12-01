// Botões Vendido / Perdido do PCI12A (01/12/2026): quem pode, o que grava e para onde a informação vai. Tudo com mocks (sem Pipefy, banco ou e-mail).

jest.mock("../logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.mock("../services/rd.leads.service", () => ({ buildLeadsCards: jest.fn(async () => []), updateLead: jest.fn(async () => ({ ok: true })), getTask: jest.fn(), updateTask: jest.fn(), createNote: jest.fn() }));
jest.mock("../services/cache.service", () => ({ getCachedLeads: jest.fn(), setCachedLeads: jest.fn(), invalidateLeadsCache: jest.fn(async () => {}) }));
jest.mock("../services/caminhoVenda.service", () => ({ aplicarCaminhoVenda: jest.fn() }));
jest.mock("../services/audit.service", () => ({ AuditLog: jest.fn(async () => {}) }));
jest.mock("../services/negociacaoStatus.service", () => ({ validar: jest.fn(({ motivo }) => (motivo ? null : "Informe o motivo da perda")), registrar: jest.fn(async () => ({})), STATUS: [], MOTIVOS_PERDA: [] }));
jest.mock("../services/pciX.service", () => ({ ehPciX: jest.fn(() => false), encerrar: jest.fn(async () => {}) }));
jest.mock("../services/codigoUnico.service", () => ({ nomeUnico: jest.fn(async n => n) }));
jest.mock("../services/pci12Desfecho.service", () => ({ registrarResultado12a: jest.fn(async () => {}) }));

const RD = require("../services/rd.leads.service");
const Cache = require("../services/cache.service");
const Audit = require("../services/audit.service");
const And = require("../services/negociacaoStatus.service");
const Desf = require("../services/pci12Desfecho.service");
const C = require("../config/constants");
const { updateLeadResultado } = require("./leads.controller");

const res = () => { const r = { code: 200, body: null }; r.status = c => { r.code = c; return r; }; r.json = b => { r.body = b; return r; }; return r; };
const req = (role, body, extra = {}) => ({ user: { role, name: "Mil Máquinas", username: "mil", grupo: null, ...extra }, body, headers: {}, socket: {} });

beforeEach(() => {
    jest.clearAllMocks();
    Cache.getCachedLeads.mockResolvedValue([{ id: "100", rdDealId: "rd-100", nome: "Cliente 12A", pci: "PCI 12a", revenda: "Mil Máquinas" }, { id: "200", nome: "Cliente 13", pci: "PCI 13", revenda: "Mil Máquinas" }]);
    And.validar.mockImplementation(({ motivo }) => (motivo ? null : "Informe o motivo da perda"));
});

describe("Vendido / Perdido do PCI12A", () => {
    test("revenda marca VENDIDO com valor: vai para Venda Efetiva com o valor, grava o desfecho do 12a, o andamento e a auditoria", async () => {
        const r = res(); await updateLeadResultado(req("revenda", { dealId: "100", resultado: "vendido", valor: "12345,50" }), r);
        expect(r.code).toBe(200);
        expect(RD.updateLead).toHaveBeenCalledWith("100", { data: { stage_id: C.RD_STAGE_VENDIDO, amount_total: 12345.5 } });
        expect(Desf.registrarResultado12a).toHaveBeenCalledWith("100", "vendido", "portal", ["rd-100"]);
        expect(Audit.AuditLog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "UPDATE_RESULTADO_LEAD", metadata: expect.objectContaining({ resultado: "vendido", valor: 12345.5 }) }));
        expect(Cache.invalidateLeadsCache).toHaveBeenCalled();
    });

    test("PERDIDO exige o motivo; com motivo vai para a etapa de perda da revenda SEM mexer no valor e registra o motivo", async () => {
        let r = res(); await updateLeadResultado(req("revenda", { dealId: "100", resultado: "perdido" }), r);
        expect(r.code).toBe(400); expect(RD.updateLead).not.toHaveBeenCalled();
        r = res(); await updateLeadResultado(req("revenda", { dealId: "100", resultado: "perdido", motivo: "PREÇO", observacao: "achou mais barato" }), r);
        expect(r.code).toBe(200);
        expect(RD.updateLead).toHaveBeenCalledWith("100", { data: { stage_id: C.RD_STAGE_PERDIDO_REVENDA } });
        expect(And.registrar).toHaveBeenCalledWith(expect.objectContaining({ tipo: "perda", motivo: "PREÇO", pci: "PCI 12a" }), expect.anything());
        expect(Desf.registrarResultado12a).toHaveBeenCalledWith("100", "perdido", "portal", expect.anything());
    });

    test("VENDIDO com valor não numérico ou negativo é recusado", async () => {
        for (const valor of ["abc", "-5"]) {
            const r = res(); await updateLeadResultado(req("revenda", { dealId: "100", resultado: "vendido", valor }), r);
            expect(r.code).toBe(400);
        }
        expect(RD.updateLead).not.toHaveBeenCalled();
    });

    test("VENDIDO com valor vazio, zero ou negativo é recusado: tem que ser o valor da venda, maior que zero", async () => {
        for (const valor of [undefined, "", "0", "0,00", 0, "-1"]) {
            const r = res(); await updateLeadResultado(req("revenda", { dealId: "100", resultado: "vendido", valor }), r);
            expect(r.code).toBe(400); expect(String(r.body.error)).toMatch(/maior que zero/);
        }
        expect(RD.updateLead).not.toHaveBeenCalled();
    });

    test("toda venda deixa COMENTÁRIO no card (VENDIDO PELA REVENDA com o valor), não só o PCI X", async () => {
        const r = res(); await updateLeadResultado(req("revenda", { dealId: "100", resultado: "vendido", valor: 999 }), r);
        expect(And.registrar).toHaveBeenCalledWith(expect.objectContaining({ tipo: "venda", observacao: "Valor R$ 999", pci: "PCI 12a" }), expect.anything());
    });

    test("resultado inválido é recusado", async () => { const r = res(); await updateLeadResultado(req("revenda", { dealId: "100", resultado: "talvez" }), r); expect(r.code).toBe(400); });

    test("revenda só age no que ela atende (12a / PCI X): em PCI 13 é recusada", async () => {
        const r = res(); await updateLeadResultado(req("revenda", { dealId: "200", resultado: "vendido", valor: 100 }), r);
        expect(r.code).toBe(403); expect(RD.updateLead).not.toHaveBeenCalled();
    });

    test("admin também marca Vendido no 12a (como a revenda); representante e funcionário NÃO", async () => {
        let r = res(); await updateLeadResultado(req("adm", { dealId: "100", resultado: "vendido", valor: 500 }, { name: "Admin", username: "adm" }), r);
        expect(r.code).toBe(200);
        for (const role of ["representante", "funcionario"]) { r = res(); await updateLeadResultado(req(role, { dealId: "100", resultado: "vendido", valor: 500 }), r); expect(r.code).toBe(403); }
    });

    test("lead que não está na lista da revenda (outro dono) é recusado", async () => {
        Cache.getCachedLeads.mockResolvedValue([]);
        RD.buildLeadsCards.mockResolvedValue([]);
        const r = res(); await updateLeadResultado(req("revenda", { dealId: "999", resultado: "vendido", valor: 10 }), r);
        expect(r.code).toBe(403);
    });

    test("falha ao gravar o desfecho do 12a NÃO desfaz o resultado já aplicado no card", async () => {
        Desf.registrarResultado12a.mockRejectedValueOnce(new Error("banco fora"));
        const r = res(); await updateLeadResultado(req("revenda", { dealId: "100", resultado: "vendido", valor: 100 }), r);
        expect(r.code).toBe(200); expect(RD.updateLead).toHaveBeenCalled();
    });
});
