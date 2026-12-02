jest.mock("../database", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../logger", () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }));
const bl = require("./blindadas.service");
const DIA = 86_400_000;
const card = (diasAtras, win = null) => ({ created_at: new Date(Date.now() - diasAtras * DIA).toISOString(), win });

describe("Negociações Blindadas", () => {
    test("reserva de 60 dias desde o cadastro", () => {
        expect(bl.situacaoDoCard(card(10))).toMatchObject({ status: "reservada", diasRestantes: 50 });
        expect(bl.situacaoDoCard(card(59)).status).toBe("reservada");
        expect(bl.situacaoDoCard(card(61)).status).toBe("vencida");
    });
    test("venda concluída antes dos 60 dias segue o fluxo normal; card finalizado fica encerrado", () => {
        expect(bl.situacaoDoCard(card(20, true)).status).toBe("venda");
        expect(bl.situacaoDoCard(card(80, true)).status).toBe("venda");   // venda nunca vira 'vencida'
        expect(bl.situacaoDoCard(card(20, false)).status).toBe("encerrada");
    });
    test("avisos só quando faltam 15 e 7 dias", () => {
        expect(bl.marcoDevido(40)).toBeNull();
        expect(bl.marcoDevido(15)).toBe(15);
        expect(bl.marcoDevido(10)).toBe(15);
        expect(bl.marcoDevido(7)).toBe(7);
        expect(bl.marcoDevido(3)).toBe(7);
        expect(bl.marcoDevido(-1)).toBeNull();
    });
});
