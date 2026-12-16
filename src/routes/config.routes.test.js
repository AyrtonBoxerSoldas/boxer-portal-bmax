// Varredura de segurança (2026-12-11, item B1): GET /api/config é público (chamado
// antes do login — ver public/js/app.js) e só deveria expor o que o front-end
// realmente usa. Revenda só usa `nome`; cidade/estado/classe/id/nome_rd não podiam
// sair daqui. Mock do Supabase/Pipefy, nunca bate em rede real.

jest.mock("../config/supabaseSistemas", () => ({ sbSistemasAnon: jest.fn() }));
jest.mock("../services/rd.leads.service", () => ({ getRdUsuariosAtivos: jest.fn().mockResolvedValue([]) }));
jest.mock("../services/pipefyLeads.service", () => ({ getResponsaveisPipefy: jest.fn().mockResolvedValue(["André"]) }));

const express = require("express");
const request = require("supertest");
const { sbSistemasAnon } = require("../config/supabaseSistemas");

function buildApp() {
    const app = express();
    app.use("/api/config", require("./config.routes"));
    return app;
}

describe("GET /api/config", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        sbSistemasAnon.mockImplementation(async (path) => {
            if (path.includes("comercial_revendas_bmax")) {
                return [
                    { id: "abc-123", nome: "Revenda Teste", nome_rd: "Revenda Teste RD", cidade: "Campinas", estado: "SP", classe: "Ouro" }
                ];
            }
            if (path.includes("comercial_representantes_bmax")) {
                return [{ nome: "Fulano", rd_alias: null }];
            }
            return [];
        });
    });

    it("devolve só o nome de cada revenda — nunca cidade/estado/classe/id", async () => {
        const res = await request(buildApp()).get("/api/config");

        expect(res.status).toBe(200);
        expect(res.body.revendas).toEqual([{ nome: "Revenda Teste RD" }]);
        for (const r of res.body.revendas) {
            expect(r).not.toHaveProperty("cidade");
            expect(r).not.toHaveProperty("estado");
            expect(r).not.toHaveProperty("classe");
            expect(r).not.toHaveProperty("id");
            expect(r).not.toHaveProperty("nome_rd");
        }
    });

    it("mantém representantes/responsáveis/pcis/caminhos funcionando normalmente", async () => {
        const res = await request(buildApp()).get("/api/config");

        expect(res.body.representantes).toEqual(["Fulano"]);
        expect(Array.isArray(res.body.pcis)).toBe(true);
        expect(Array.isArray(res.body.caminhos)).toBe(true);
    });
});
