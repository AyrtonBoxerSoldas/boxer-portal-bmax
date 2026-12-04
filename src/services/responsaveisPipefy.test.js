jest.mock("./pipefy.service", () => ({
    pipefyFetch: jest.fn(async () => ({ pipe: { members: [
        { user: { id: "1", name: "Cristina A. Lima Perez", email: "c@x" } },
        { user: { id: "2", name: "Lucas Ferreira da Silva ", email: "l@x" } },
        { user: { id: "3", name: "Suporte Boxer Soldas", email: "s@x" } },
        { user: { id: "4", name: "brainchat", email: "b@x" } },
        { user: { id: "5", name: "max.santos@boxersoldas.com.br", email: "m@x" } },
        { user: { id: "6", name: "cristina a.  lima perez", email: "d@x" } }
    ] } })),
    getStartFormFields: jest.fn()
}));
const L = require("./pipefyLeads.service");

describe("responsáveis do Portal vêm dos membros do Pipefy", () => {
    test("lista só pessoas: sem contas de sistema, sem nome-e-mail, sem repetidos, nome limpo", async () => {
        expect(await L.getResponsaveisPipefy()).toEqual(["Cristina A. Lima Perez", "Lucas Ferreira da Silva"]);
    });
    test("acha o membro pelo nome ignorando acento/caixa/espaço e nunca chuta", async () => {
        expect(await L.membroPipefyPorNome("lucas ferreira da silva")).toBe("2");
        expect(await L.membroPipefyPorNome("Lucas")).toBeNull();
        expect(await L.membroPipefyPorNome("")).toBeNull();
    });
});

describe("Representante 'Sem representante' no Pipefy", () => {
    test("N/D e 'Sem Representante' viram a opção real do Pipefy; nome de representante passa igual", () => {
        expect(L.representanteParaPipefy("N/D")).toBe("Sem representante");
        expect(L.representanteParaPipefy("Sem Representante")).toBe("Sem representante");
        expect(L.representanteParaPipefy("")).toBe("Sem representante");
        expect(L.representanteParaPipefy("Victor VLM")).toBe("Victor VLM");
    });
});
