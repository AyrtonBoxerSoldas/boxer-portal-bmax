jest.mock("../database", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../config/supabaseSistemas", () => ({ sbSistemasService: jest.fn() }));
const L = require("./revendaLeads.service");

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
