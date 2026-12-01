// FLUXO PCI 12 / 12A / 12B (01/12/2026): testes que fixam como o Portal deve se comportar e que MARCAM com test.failing as falhas conhecidas (viram erro quando forem corrigidas,
// para a gente atualizar o teste). Mocks: nenhum acesso a Pipefy/RD/banco.

jest.mock("../logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.mock("./rd.leads.service", () => ({
    updateLead: jest.fn(async () => ({})), createTask: jest.fn(async () => ({})), getLeadNotes: jest.fn(async () => []),
    getCustomField: jest.fn((d, k) => (d && d.cf && d.cf[k]) || null), getAliasMaps: jest.fn(async () => ({ rdToEmail: {}, usernameToRd: {} })),
    getContatoPrincipal: jest.fn(async () => null), getDealById: jest.fn(),
}));
jest.mock("./responsavel.service", () => ({ lerPlanilhaResponsavel: jest.fn() }));
jest.mock("./user.service", () => ({ getRepresentativeEmailByName: jest.fn(async () => null), getRevendaEmailByName: jest.fn(async () => null) }));
jest.mock("./email.service", () => ({ sendEmail: jest.fn(async () => true) }));
jest.mock("./pci12Tracking.service", () => ({ marcarResolvido: jest.fn(async () => {}), buscarOwnerOriginal: jest.fn(async () => null), registrarAssumido: jest.fn(async () => {}) }));

const RD = require("./rd.leads.service");
const Resp = require("./responsavel.service");
const Trk = require("./pci12Tracking.service");
const C = require("../config/constants");
const P = require("../config/pipefyConstants");
const { horasUteisEntre, diasUteisEntre } = require("./prazoUtil.service");
const { aplicarCaminhoVenda } = require("./caminhoVenda.service");

const BRT = (s) => new Date(s + "-03:00");   // hora de Brasília

beforeEach(() => {
    jest.clearAllMocks();
    RD.getDealById.mockResolvedValue({ deal_stage: { id: C.RD_STAGE_LEAD }, win: null });
    RD.updateLead.mockResolvedValue({});
    Resp.lerPlanilhaResponsavel.mockResolvedValue(null);
    Trk.buscarOwnerOriginal.mockResolvedValue(null);
});

describe("Prazo de 48h úteis (PCI12 pendente): sábado e domingo não contam", () => {
    test("sexta 15h -> segunda 15h = 24 horas úteis", () => { expect(horasUteisEntre(BRT("2026-11-27T15:00:00"), BRT("2026-11-30T15:00:00"))).toBeCloseTo(24, 5); });
    test("quinta 10h -> segunda 10h = 48 horas úteis (o prazo vence na segunda de manhã)", () => { expect(horasUteisEntre(BRT("2026-11-26T10:00:00"), BRT("2026-11-30T10:00:00"))).toBeCloseTo(48, 5); });
    test("detectado no sábado: o relógio só começa na segunda", () => {
        expect(horasUteisEntre(BRT("2026-11-28T09:00:00"), BRT("2026-11-29T23:00:00"))).toBe(0);
        expect(horasUteisEntre(BRT("2026-11-28T09:00:00"), BRT("2026-11-30T12:00:00"))).toBeCloseTo(12, 5);
    });
    test("dias úteis = horas úteis / 24; fim antes do início = 0", () => {
        expect(diasUteisEntre(BRT("2026-11-24T00:00:00"), BRT("2026-11-26T00:00:00"))).toBeCloseTo(2, 5);
        expect(horasUteisEntre(BRT("2026-11-30T10:00:00"), BRT("2026-11-30T09:00:00"))).toBe(0);
    });
    test("feriado conta como dia útil (não há calendário de feriados)", () => { expect(horasUteisEntre(BRT("2026-12-24T00:00:00"), BRT("2026-12-25T00:00:00"))).toBeCloseTo(24, 5); });
});

describe("Mapeamento caminho -> PCI (nunca inverter)", () => {
    test("BOX>REV = PCI 12a (revenda atende); BOX+REV>IND = PCI 12b (Boxer vende)", () => {
        expect(C.PCI_POR_CAMINHO).toEqual({ "BOX>REV": "PCI 12a", "BOX+REV>IND": "PCI 12b" });
    });
    test("no pipe CRM BOXER SOLDAS o campo do Pipefy usa 12A/12B em maiúsculo", () => {
        expect(P.pciParaPipefy("CRM BOXER SOLDAS", "PCI 12a")).toBe("PCI 12A");
        expect(P.pciParaPipefy("CRM BOXER SOLDAS", "PCI 12b")).toBe("PCI 12B");
        expect(P.pciDoPipefy("CRM BOXER SOLDAS", "PCI 12A")).toBe("PCI 12a");
    });
});

describe("aplicarCaminhoVenda: a escolha da revenda no card", () => {
    test("caminho inválido é recusado", async () => { await expect(aplicarCaminhoVenda("1", "XYZ", "Bauru", "SP")).rejects.toMatchObject({ status: 400 }); });

    test.each([
        ["etapa Venda Efetivada", { deal_stage: { id: C.RD_STAGE_VENDA_EFETIVADA }, win: null }],
        ["etapa Perdido pela Revenda", { deal_stage: { id: C.RD_STAGE_PERDIDO_REVENDA }, win: null }],
        ["status ganho (win)", { deal_stage: { id: C.RD_STAGE_NEGOCIACAO }, win: true }],
        ["status perdido (win)", { deal_stage: { id: C.RD_STAGE_NEGOCIACAO }, win: false }],
    ])("lead já finalizado (%s) nunca aceita caminho — não desfaz a venda", async (_n, deal) => {
        RD.getDealById.mockResolvedValue(deal);
        await expect(aplicarCaminhoVenda("1", "BOX>REV", "Bauru", "SP")).rejects.toThrow(/finalizado/);
        expect(RD.updateLead).not.toHaveBeenCalled();
    });

    test("12a (revenda assume): vai para Negociação, responsável ANDRÉ, PCI 12a, tarefa, abre o prazo de 60 dias e encerra o controle de 48h", async () => {
        const r = await aplicarCaminhoVenda("1", "BOX>REV", "Bauru", "SP");
        const body = RD.updateLead.mock.calls[0][1].data;
        expect(r.novoPci).toBe("PCI 12a");
        expect(body.stage_id).toBe(C.RD_STAGE_NEGOCIACAO); expect(body.owner_id).toBe(C.RD_OWNERS["Revenda"]);
        expect(body.custom_fields["perfil-pci"]).toBe("PCI 12a"); expect(body.custom_fields["seguimento-do-produto"]).toBe("Máquinas");
        expect(RD.createTask).toHaveBeenCalledWith(expect.objectContaining({ name: "Revenda Assumiu o Atendimento" }));
        expect(Trk.registrarAssumido).toHaveBeenCalledWith("1");   // começa a contar os 60 dias
        expect(Trk.marcarResolvido).toHaveBeenCalledWith("1");     // para o relógio de 48h
    });

    test("12b (Boxer vende, escolha manual): vendedor da região pela planilha, NUNCA o André; não abre prazo de 60 dias", async () => {
        Resp.lerPlanilhaResponsavel.mockResolvedValue("Carlos");
        const r = await aplicarCaminhoVenda("1", "BOX+REV>IND", "Bauru", "SP");
        const body = RD.updateLead.mock.calls[0][1].data;
        expect(r.novoPci).toBe("PCI 12b"); expect(body.owner_id).toBe(C.RD_OWNERS["Carlos"]); expect(body.owner_id).not.toBe(C.RD_OWNERS["Revenda"]);
        expect(body.stage_id).toBe(C.RD_STAGE_NEGOCIACAO); expect(body.custom_fields["perfil-pci"]).toBe("PCI 12b");
        expect(RD.createTask).toHaveBeenCalledWith(expect.objectContaining({ name: "Revenda Autorizou" }));
        expect(Trk.registrarAssumido).not.toHaveBeenCalled(); expect(Trk.marcarResolvido).toHaveBeenCalledWith("1");
    });

    test("12b manual sem vendedor da região: recusa (não deixa o lead sem responsável)", async () => {
        await expect(aplicarCaminhoVenda("1", "BOX+REV>IND", "Cidadezinha", "ZZ")).rejects.toThrow(/Responsável não encontrado/);
        expect(RD.updateLead).not.toHaveBeenCalled();
    });

    test("12b AUTOMÁTICO (48h): devolve o dono anterior ao André e cria a tarefa 'Prazo de 48h expirou'", async () => {
        const r = await aplicarCaminhoVenda("1", "BOX+REV>IND", "Bauru", "SP", { automatico: true, ownerOriginalId: C.RD_OWNERS["Max"], ownerOriginalNome: "Max" });
        expect(RD.updateLead.mock.calls[0][1].data.owner_id).toBe(C.RD_OWNERS["Max"]); expect(r.responsavel).toBe("Max");
        expect(RD.createTask).toHaveBeenCalledWith(expect.objectContaining({ name: "Prazo de 48h expirou" }));
    });

    test("12b automático cujo dono anterior era o próprio André: cai na planilha da região (nunca fica com o André)", async () => {
        Resp.lerPlanilhaResponsavel.mockResolvedValue("Lucas Ferreira");
        await aplicarCaminhoVenda("1", "BOX+REV>IND", "Bauru", "SP", { automatico: true, ownerOriginalId: C.RD_OWNERS["Revenda"] });
        expect(RD.updateLead.mock.calls[0][1].data.owner_id).toBe(C.RD_OWNERS["Lucas Ferreira"]);
    });

    test("12b automático sem NINGUÉM para assumir: o 12b vale mesmo assim e mantém o responsável atual", async () => {
        await aplicarCaminhoVenda("1", "BOX+REV>IND", "x", "ZZ", { automatico: true });
        expect(RD.updateLead.mock.calls[0][1].data.owner_id).toBeUndefined();
    });

    test("se o Pipefy recusar a atualização, NÃO cria tarefa nem abre prazo (não sobra estado pela metade)", async () => {
        RD.updateLead.mockRejectedValue(new Error("falha"));
        await expect(aplicarCaminhoVenda("1", "BOX>REV", "Bauru", "SP")).rejects.toThrow("falha");
        expect(RD.createTask).not.toHaveBeenCalled(); expect(Trk.registrarAssumido).not.toHaveBeenCalled();
    });
});

describe("Botões Vendido / Perdido: para onde cada um leva o card no pipe CRM BOXER SOLDAS", () => {
    test("Vendido -> Venda Efetiva; Perdido (revenda) -> Perdidos | Sem Perfil; escolha de caminho -> Negociação", () => {
        expect(P.faseParaEtapaRdReversa("CRM BOXER SOLDAS", C.RD_STAGE_VENDIDO)).toBe("Venda Efetiva");
        expect(P.faseParaEtapaRdReversa("CRM BOXER SOLDAS", C.RD_STAGE_PERDIDO_REVENDA)).toBe("Perdidos | Sem Perfil");
        expect(P.faseParaEtapaRdReversa("CRM BOXER SOLDAS", C.RD_STAGE_NEGOCIACAO)).toBe("Negociação");
    });
    test("Perdidos | Sem Perfil sai do painel (vira EXCLUIDO + perdida); Venda Efetiva conta como ganha", () => {
        expect(P.PIPEFY_FASE_PARA_ETAPA_RD["CRM BOXER SOLDAS"]["Perdidos | Sem Perfil"]).toEqual({ etapa: C.RD_STAGE_EXCLUIDO, win: false });
        expect(P.PIPEFY_FASE_PARA_ETAPA_RD["CRM BOXER SOLDAS"]["Venda Efetiva"]).toMatchObject({ win: true });
    });
});

describe("FALHAS CONHECIDAS (01/12/2026) — test.failing: o teste passa enquanto a falha existe e quebra quando for corrigida", () => {
    // O robô pci12a-prazo (60 dias) manda o card para a etapa "Prazo Vencido" (RD_STAGE_PERDIDO). No pipe único CRM BOXER SOLDAS essa fase NÃO existe,
    // então updateLead lança "etapa sem fase correspondente" e o 12a vencido nunca é arquivado (os primeiros vencem em ~4 dias).
    test.failing("o 12a vencido (60 dias) tem fase de destino no pipe CRM BOXER SOLDAS", () => {
        expect(P.faseParaEtapaRdReversa("CRM BOXER SOLDAS", C.RD_STAGE_PERDIDO)).toBeTruthy();
    });
});

describe("Visibilidade: só aparece no Portal (para a revenda) card com a etiqueta RD: Indústria", () => {
    const { ehFunilPortal } = jest.requireActual("./rd.leads.service");
    test("PCI12 sem a etiqueta RD: Indústria NÃO aparece para a revenda (nem entra no controle de 48h)", () => {
        expect(ehFunilPortal({ etiquetas: ["Qualificado", "Via IA (WhatsApp)"] })).toBe(false);
        expect(ehFunilPortal({ etiquetas: [] })).toBe(false);
        expect(ehFunilPortal({ etiquetas: ["RD: BMAX"] })).toBe(false);
        expect(ehFunilPortal({ etiquetas: ["RD: Indústria"] })).toBe(true);
    });
});
