// Varredura de segurança (2026-12-11, item M1): login não pode devolver uma
// mensagem diferente para "usuário não existe", "senha errada" e "role
// errada" — isso permite enumerar quais usuários existem e qual é o role de
// cada um. As 3 respostas agora são idênticas; o motivo real continua só no
// AuditLog. Mock de bcrypt/jwt/database/audit.service — nunca bate em DB real.

jest.mock("bcryptjs", () => ({ compare: jest.fn() }));
jest.mock("jsonwebtoken", () => ({ sign: jest.fn().mockReturnValue("token-fake") }));
jest.mock("../services/audit.service", () => ({ AuditLog: jest.fn().mockResolvedValue(null) }));
jest.mock("../database", () => ({
    User: { findOne: jest.fn(), findAll: jest.fn() },
    Revenda: { findOne: jest.fn() },
    sequelize: { where: jest.fn(), fn: jest.fn(), col: jest.fn() }
}));
jest.mock("../logger", () => ({ logger: { error: jest.fn() } }));

const bcrypt = require("bcryptjs");
const { User } = require("../database");
const { AuditLog } = require("../services/audit.service");
const { login } = require("./auth.controller");

function mockReq(body) {
    return { body };
}
function mockRes() {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
}

describe("login — mensagens de erro unificadas (M1)", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("usuário não encontrado: 401 com mensagem genérica", async () => {
        User.findOne.mockResolvedValue(null);
        User.findAll.mockResolvedValue([]);
        const req = mockReq({ username: "ninguem@x.com", password: "123", role: "revenda" });
        const res = mockRes();

        await login(req, res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({ error: "Usuário ou senha inválidos" });
        expect(AuditLog).toHaveBeenCalledWith(req, expect.objectContaining({
            metadata: expect.objectContaining({ reason: "usuario_nao_encontrado" })
        }));
    });

    it("senha errada: mesma mensagem genérica (não 'Senha inválida')", async () => {
        User.findOne.mockResolvedValue({ id: 1, username: "x@x.com", password: "hash", role: "revenda" });
        bcrypt.compare.mockResolvedValue(false);
        const req = mockReq({ username: "x@x.com", password: "errada", role: "revenda" });
        const res = mockRes();

        await login(req, res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({ error: "Usuário ou senha inválidos" });
        expect(AuditLog).toHaveBeenCalledWith(req, expect.objectContaining({
            metadata: expect.objectContaining({ reason: "senha_invalida" })
        }));
    });

    it("role errada: mesma mensagem genérica (não 'Tipo de acesso inválido')", async () => {
        User.findOne.mockResolvedValue({ id: 1, username: "x@x.com", password: "hash", role: "adm" });
        bcrypt.compare.mockResolvedValue(true);
        const req = mockReq({ username: "x@x.com", password: "certa", role: "revenda" });
        const res = mockRes();

        await login(req, res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({ error: "Usuário ou senha inválidos" });
        expect(AuditLog).toHaveBeenCalledWith(req, expect.objectContaining({
            metadata: expect.objectContaining({ reason: "role_invalida" })
        }));
    });

    it("login correto: 200 com token, sem passar pelas mensagens de erro", async () => {
        User.findOne.mockResolvedValue({ id: 1, username: "x@x.com", password: "hash", role: "adm" });
        bcrypt.compare.mockResolvedValue(true);
        const req = mockReq({ username: "x@x.com", password: "certa", role: "adm" });
        const res = mockRes();

        await login(req, res);

        expect(res.status).not.toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ token: "token-fake" }));
    });
});
