// Varredura de segurança (2026-12-11, item M3): generateRandomPassword gera a
// senha inicial de logins de revenda/representante e do Motor — precisa usar
// um gerador criptograficamente seguro (crypto.randomInt), não Math.random.
// Teste isolado (não o arquivo inteiro de users.controller.js, que arrasta
// vários serviços pesados) — só confere o comportamento observável da função.

const crypto = require("crypto");
const { generateRandomPassword } = require("./users.controller");

describe("generateRandomPassword", () => {
    it("usa crypto.randomInt (não Math.random) para sortear cada caractere", () => {
        const spy = jest.spyOn(crypto, "randomInt");
        generateRandomPassword(16);
        expect(spy).toHaveBeenCalled();
        spy.mockRestore();
    });

    it("gera senha do tamanho pedido, só com os caracteres permitidos", () => {
        const senha = generateRandomPassword(20);
        expect(senha).toHaveLength(20);
        expect(senha).toMatch(/^[A-Za-z0-9!@#$%]+$/);
    });

    it("usa 16 caracteres por padrão", () => {
        expect(generateRandomPassword()).toHaveLength(16);
    });
});
