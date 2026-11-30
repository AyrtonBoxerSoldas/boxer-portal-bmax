const { erroAprovacaoEmNome } = require("./saque.service");

describe("Aprovação de saque pedido em nome da revenda", () => {
    const sol = { por: "andre.coelho", papel: "adm" };
    test("pedido normal da revenda: os aprovadores de sempre podem", () => { expect(erroAprovacaoEmNome(null, { role: "representante", username: "x" })).toBeNull(); });
    test("quem pediu não aprova o próprio pedido (nem com caixa diferente)", () => {
        expect(erroAprovacaoEmNome(sol, { role: "adm", username: "andre.coelho" })).toMatch(/não pode aprová-lo/);
        expect(erroAprovacaoEmNome(sol, { role: "adm", username: "Andre.Coelho" })).toMatch(/não pode aprová-lo/);
    });
    test("outro administrador pode aprovar", () => { expect(erroAprovacaoEmNome(sol, { role: "adm", username: "outro.admin" })).toBeNull(); });
    test("representante não aprova pedido feito em nome da revenda", () => {
        expect(erroAprovacaoEmNome({ por: "rep1", papel: "representante" }, { role: "representante", username: "rep2" })).toMatch(/outro administrador/);
    });
});
