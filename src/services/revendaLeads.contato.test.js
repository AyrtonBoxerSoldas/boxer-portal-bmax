jest.mock("../database", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../config/supabaseSistemas", () => ({ sbSistemasService: jest.fn() }));
jest.mock("./pipefy.service", () => ({
    createComment: jest.fn().mockResolvedValue({}), updateCardField: jest.fn().mockResolvedValue({}), moveCardToPhase: jest.fn().mockResolvedValue({}),
    pipefyFetch: jest.fn().mockResolvedValue({ pipe: { phases: [{ id: "111", name: "Lead" }, { id: "999", name: "Perdidos" }] } }),
}));
const L = require("./revendaLeads.service");
const P = require("./pipefy.service");
const { sbSistemasService } = require("../config/supabaseSistemas");

const raw = fields => ({ id: "1", created_at: "2026-12-10T10:00:00Z", fields: Object.entries(fields).map(([id, value]) => ({ field: { id }, value })) });

describe("contato do lead para o Hub (14/12/2026)", () => {
    test("nome, telefone, e-mail e data de criação no RD (dd/mm/aaaa) viram contato_nome, contato_telefone, contato_email e contato_em", () => {
        const c = L.contatoDoCard(raw({ nome_do_contato: "Melquiel", telefone: "+55 98 98574-6826", e_mail: "melquiel@exemplo.com", data_de_cria_o_rd: "23/11/2026" }));
        expect(c).toEqual({ nome: "Melquiel", telefone: "+55 98 98574-6826", email: "melquiel@exemplo.com", em: "2026-11-23T12:00:00.000Z" });
        expect(L.contatoParaHub(c)).toEqual({ contato_nome: "Melquiel", contato_telefone: "+55 98 98574-6826", contato_email: "melquiel@exemplo.com", contato_em: "2026-11-23T12:00:00.000Z" });
    });
    test("sem data do RD usa a criação do card; campo vazio (inclusive e-mail) não entra (o PATCH não apaga o que já existe)", () => {
        const c = L.contatoDoCard(raw({ nome_do_contato: "", telefone: "11999990000" }));
        expect(c.em).toBe("2026-12-10T10:00:00Z");
        expect(c.email).toBe("");
        expect(L.contatoParaHub(c)).toEqual({ contato_telefone: "11999990000", contato_em: "2026-12-10T10:00:00Z" });
        expect(L.contatoParaHub({})).toEqual({});
    });
});

describe("CNPJ já cliente ativo tira o card do fluxo do Hub (21/12/2026)", () => {
    beforeEach(() => { jest.clearAllMocks(); P.pipefyFetch.mockResolvedValue({ pipe: { phases: [{ id: "111", name: "Lead" }, { id: "999", name: "Perdidos" }] } }); });

    test("com carteira vinculada: resolve tudo no Pipefy, não chama o motor nem upsert no Hub, e nunca mexe no card em modo relatório", async () => {
        sbSistemasService.mockImplementation((path) => {
            if (path.includes("/hub_clientes")) return Promise.resolve([{ id: "cli-1", razao_social: "Cliente Já Boxer Ltda" }]);
            if (path.includes("/hub_carteira")) return Promise.resolve([{ representante_id: "rep-1", origem: "cadastro_zen", hub_representantes: { nome: "Fulano Representante" } }]);
            return Promise.resolve([]);
        });
        const card = raw({ cnpj: "11.431.412/0001-00" });
        const deps = { motor: { analisarCard: jest.fn(), areaDoMunicipio: jest.fn() }, contextoMotor: jest.fn() };

        // modo relatório (aplicar=false): sinaliza mas não mexe no card de verdade
        const vSimulado = await L.rotearLeadRevenda(card, {}, deps, false);
        expect(vSimulado).toEqual({ jaEhClientePerdido: true, jaClienteRep: "Fulano Representante", pciPlano: null });
        expect(P.updateCardField).not.toHaveBeenCalled();
        expect(P.moveCardToPhase).not.toHaveBeenCalled();
        expect(deps.motor.analisarCard).not.toHaveBeenCalled();

        // modo aplicar=true: grava representante, comenta e move pra Perdidos
        const v = await L.rotearLeadRevenda(card, {}, deps, true);
        expect(v).toEqual({ jaEhClientePerdido: true, jaClienteRep: "Fulano Representante", pciPlano: null });
        expect(P.updateCardField).toHaveBeenCalledWith("1", "representante", "Fulano Representante");
        expect(P.createComment).toHaveBeenCalledWith("1", expect.stringContaining("Cliente Já Boxer Ltda"));
        expect(P.moveCardToPhase).toHaveBeenCalledWith("1", "999");
        expect(sbSistemasService).not.toHaveBeenCalledWith(expect.stringContaining("/hub_leads_revenda"), expect.anything(), expect.anything(), expect.anything());
    });

    test("cliente ativo mas SEM carteira vinculada: segue o fluxo normal (não mexe no Pipefy)", async () => {
        sbSistemasService.mockImplementation((path) => {
            if (path.includes("/hub_clientes")) return Promise.resolve([{ id: "cli-2", razao_social: "Outro Cliente" }]);
            if (path.includes("/hub_carteira")) return Promise.resolve([]);
            return Promise.resolve([]);
        });
        const card = raw({ cnpj: "61.080.516/0001-88" });
        const deps = { motor: { analisarCard: jest.fn().mockResolvedValue({ geo: null }), areaDoMunicipio: jest.fn() }, contextoMotor: jest.fn() };

        const v = await L.rotearLeadRevenda(card, {}, deps, true);
        expect(v.jaEhClientePerdido).toBeUndefined();
        expect(P.moveCardToPhase).not.toHaveBeenCalled();
        expect(deps.motor.analisarCard).toHaveBeenCalled();
    });
});
