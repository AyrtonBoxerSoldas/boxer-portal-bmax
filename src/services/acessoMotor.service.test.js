// Varredura de segurança (2026-12-11, item C2): temAcessoMotor é a segunda
// camada de proteção do endpoint /api/motor/consulta-lead — garante que o
// e-mail tem uma linha ATIVA em comercial_bmax_admins, não só uma conta
// válida no Supabase Auth. Mock do Supabase, nunca bate em rede real.

jest.mock("../config/supabaseSistemas", () => ({ sbSistemasService: jest.fn() }));
jest.mock("../logger", () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() } }));

const { sbSistemasService } = require("../config/supabaseSistemas");
const { temAcessoMotor } = require("./acessoMotor.service");

describe("temAcessoMotor", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("devolve true quando o e-mail tem linha ativa em comercial_bmax_admins", async () => {
        sbSistemasService.mockResolvedValue([{ email: "admin@boxersoldas.com.br" }]);
        const ok = await temAcessoMotor("Admin@boxersoldas.com.br");
        expect(ok).toBe(true);
        expect(sbSistemasService).toHaveBeenCalledWith(
            expect.stringContaining("email=eq.admin%40boxersoldas.com.br")
        );
        expect(sbSistemasService).toHaveBeenCalledWith(expect.stringContaining("ativo=eq.true"));
    });

    it("devolve false quando não há linha ativa (não é admin do Motor)", async () => {
        sbSistemasService.mockResolvedValue([]);
        const ok = await temAcessoMotor("desconhecido@gmail.com");
        expect(ok).toBe(false);
    });

    it("devolve false (nega por padrão) quando o Supabase falha", async () => {
        sbSistemasService.mockRejectedValue(new Error("timeout"));
        const ok = await temAcessoMotor("admin@boxersoldas.com.br");
        expect(ok).toBe(false);
    });

    it("devolve false para e-mail vazio ou inválido, sem chamar o Supabase", async () => {
        expect(await temAcessoMotor("")).toBe(false);
        expect(await temAcessoMotor(null)).toBe(false);
        expect(await temAcessoMotor("sem-arroba")).toBe(false);
        expect(sbSistemasService).not.toHaveBeenCalled();
    });
});
