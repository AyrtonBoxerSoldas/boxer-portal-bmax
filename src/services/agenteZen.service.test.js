// Testa agenteZen.service.js (Fase 3 — leads de revenda) com mocks do
// Supabase (sbSistemasService) e do Pipefy (pipefy.service). Nunca bate em
// rede real.

jest.mock("../config/supabaseSistemas", () => ({ sbSistemasService: jest.fn() }));
jest.mock("./pipefy.service", () => ({ createComment: jest.fn().mockResolvedValue({}), moveCardToPhase: jest.fn().mockResolvedValue({}) }));
jest.mock("./email.service", () => ({ sendEmail: jest.fn().mockResolvedValue(true) }));
jest.mock("./revendaLeads.service", () => ({
    MAPA_COMERCIAL: {
        "Interno - Cris": { tipo: "cris" },
        "Rodrigues Representacoes": { tipo: "rep", erp: "25996", email: "rodriguescostarepresentacoes@gmail.com", nome: "Rodrigues Representações" },
    },
}));
jest.mock("../logger", () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() } }));

const { sbSistemasService } = require("../config/supabaseSistemas");
const { createComment, moveCardToPhase } = require("./pipefy.service");
const { sendEmail } = require("./email.service");
const AgenteZen = require("./agenteZen.service");

function diasAtras(n) {
    return new Date(Date.now() - n * 86400000).toISOString();
}

function mockSb(handlers) {
    sbSistemasService.mockImplementation(async (path, method = "GET") => {
        for (const [pattern, fn] of handlers) {
            if (pattern.test(path) && (!fn.method || fn.method === method)) return fn(path, method);
        }
        throw new Error("sem mock para " + method + " " + path);
    });
}

describe("agenteZen.service", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("detecta cadastro no ZEN para lead vai_virar_boxer e avança status", async () => {
        mockSb([
            [/^\/hub_leads_revenda\?ativo=eq\.true/, () => ([
                { id: "lead-1", card_id: "111", status: "vai_virar_boxer", cnpj: "12345678000190", criado_em: diasAtras(1), representante_id: "rep-1" },
            ])],
            [/^\/hub_clientes\?cnpj=eq\./, () => ([{ id: "cli-1", razao_social: "Cliente Teste Ltda" }])],
            [/^\/hub_leads_revenda\?id=eq\.lead-1/, () => ([])],
        ]);

        const r = await AgenteZen.rodar({ dryRun: false });

        expect(r.cadastrados).toEqual([{ lead: "lead-1", card: "111", cliente: "Cliente Teste Ltda" }]);
        expect(r.erros).toEqual([]);
        const patch = sbSistemasService.mock.calls.find(c => c[0].startsWith("/hub_leads_revenda?id=eq.lead-1") && c[1] === "PATCH");
        expect(patch[2]).toMatchObject({ status: "cadastrado", cliente_id: "cli-1" });
        expect(createComment).toHaveBeenCalledWith("111", expect.stringContaining("Cliente Teste Ltda"));
    });

    it("não grava nem comenta no Pipefy em modo dry-run", async () => {
        mockSb([
            [/^\/hub_leads_revenda\?ativo=eq\.true/, () => ([
                { id: "lead-1", card_id: "111", status: "vai_virar_boxer", cnpj: "12345678000190", criado_em: diasAtras(1), representante_id: "rep-1" },
            ])],
            [/^\/hub_clientes\?cnpj=eq\./, () => ([{ id: "cli-1", razao_social: "Cliente Teste Ltda" }])],
        ]);

        const r = await AgenteZen.rodar({ dryRun: true });

        expect(r.cadastrados).toHaveLength(1);
        expect(createComment).not.toHaveBeenCalled();
        expect(sbSistemasService.mock.calls.some(c => c[1] === "PATCH")).toBe(false);
    });

    it("marca como vendido ao achar a primeira NF ativa e move o card", async () => {
        mockSb([
            [/^\/hub_leads_revenda\?ativo=eq\.true/, () => ([
                { id: "lead-2", card_id: "222", status: "cadastrado", cliente_id: "cli-2", criado_em: diasAtras(10), representante_id: "rep-1" },
            ])],
            [/^\/hub_notas_fiscais\?cliente_id=eq\.cli-2/, () => ([{ numero_nf: "999", data_emissao: "2026-12-01", valor_total: 1000 }])],
            [/^\/hub_leads_revenda\?id=eq\.lead-2/, () => ([])],
        ]);

        const r = await AgenteZen.rodar({ dryRun: false });

        expect(r.vendidos).toEqual([{ lead: "lead-2", card: "222", nf: "999", valor: 1000 }]);
        expect(moveCardToPhase).toHaveBeenCalledWith("222", AgenteZen.FASE_VENDA_EFETIVA);
        expect(createComment).toHaveBeenCalledWith("222", expect.stringContaining("999"));
        const patch = sbSistemasService.mock.calls.find(c => c[0].startsWith("/hub_leads_revenda?id=eq.lead-2") && c[1] === "PATCH");
        expect(patch[2]).toMatchObject({ status: "vendido" });
    });

    it("não marca como vendido sem NF ativa", async () => {
        mockSb([
            [/^\/hub_leads_revenda\?ativo=eq\.true/, () => ([
                { id: "lead-2", card_id: "222", status: "cadastrado", cliente_id: "cli-2", criado_em: diasAtras(10), representante_id: "rep-1" },
            ])],
            [/^\/hub_notas_fiscais\?cliente_id=eq\.cli-2/, () => ([])],
        ]);

        const r = await AgenteZen.rodar({ dryRun: false });

        expect(r.vendidos).toEqual([]);
        expect(moveCardToPhase).not.toHaveBeenCalled();
    });

    it("cobra o representante aos 3 dias e não repete se já cobrado", async () => {
        mockSb([
            [/^\/hub_leads_revenda\?ativo=eq\.true/, () => ([
                { id: "lead-3", card_id: "333", status: "aguardando", criado_em: diasAtras(4), representante_id: "rep-1", cobranca_3d_em: null, cobranca_7d_em: null },
                { id: "lead-4", card_id: "444", status: "aguardando", criado_em: diasAtras(5), representante_id: "rep-1", cobranca_3d_em: diasAtras(1), cobranca_7d_em: null },
            ])],
            [/^\/hub_perfis\?representante_id=eq\.rep-1/, () => ([{ user_id: "user-1", nome: "Rep Um" }])],
            [/^\/hub_notificacoes$/, () => ({ method: "POST" })],
            [/^\/hub_leads_revenda\?id=eq\.lead-3/, () => ([])],
        ]);

        const r = await AgenteZen.rodar({ dryRun: false });

        expect(r.cobrados3.map(c => c.lead)).toEqual(["lead-3"]);
        expect(r.cobrados7).toEqual([]);
        const notificacao = sbSistemasService.mock.calls.find(c => c[0] === "/hub_notificacoes" && c[1] === "POST");
        expect(notificacao[2]).toMatchObject({ usuario_id: "user-1", tipo: "sistema", referencia_tipo: "lead_revenda", referencia_id: "lead-3" });
    });

    it("gera achado para o André quando o lead passa de 30 dias parado", async () => {
        mockSb([
            [/^\/hub_leads_revenda\?ativo=eq\.true/, () => ([
                { id: "lead-5", card_id: "555", titulo: "Lead Antigo", status: "contato_feito", criado_em: diasAtras(35), representante_id: "rep-1", cobranca_3d_em: diasAtras(32), cobranca_7d_em: diasAtras(28) },
            ])],
            [/^\/hub_perfis\?representante_id=eq\.rep-1/, () => ([{ user_id: "user-1", nome: "Rep Um" }])],
            [/^\/hub_notificacoes$/, () => ({ method: "POST" })],
        ]);

        const r = await AgenteZen.rodar({ dryRun: false });

        expect(r.parados).toHaveLength(1);
        expect(r.parados[0]).toMatchObject({ chave: "lead_revenda_parado:lead-5", checagem: "lead_revenda_parado" });
    });

    it("não derruba a rodada se um lead der erro — segue para os outros e reporta em erros", async () => {
        mockSb([
            [/^\/hub_leads_revenda\?ativo=eq\.true/, () => ([
                { id: "lead-6", card_id: "666", status: "vai_virar_boxer", cnpj: "00000000000000", criado_em: diasAtras(1), representante_id: "rep-1" },
                { id: "lead-7", card_id: "777", status: "vai_virar_boxer", cnpj: "11111111111111", criado_em: diasAtras(1), representante_id: "rep-1" },
            ])],
            [/^\/hub_clientes\?cnpj=eq\.00000000000000/, () => { throw new Error("falha simulada"); }],
            [/^\/hub_clientes\?cnpj=eq\.11111111111111/, () => ([{ id: "cli-7", razao_social: "Outro Cliente" }])],
            [/^\/hub_leads_revenda\?id=eq\.lead-7/, () => ([])],
        ]);

        const r = await AgenteZen.rodar({ dryRun: false });

        expect(r.erros).toHaveLength(1);
        expect(r.erros[0].lead).toBe("lead-6");
        expect(r.cadastrados).toEqual([{ lead: "lead-7", card: "777", cliente: "Outro Cliente" }]);
    });

    describe("digest diário de leads novos (rodada === 'manha')", () => {
        it("não notifica fora da rodada da manhã", async () => {
            mockSb([
                [/^\/hub_leads_revenda\?ativo=eq\.true&status=in/, () => ([])],
            ]);

            const r = await AgenteZen.rodar({ dryRun: false, rodada: "tarde" });

            expect(r.notificados).toEqual([]);
            expect(sendEmail).not.toHaveBeenCalled();
        });

        it("agrupa leads por comercial, envia 1 e-mail por representante com André em cópia, e marca notificado_em", async () => {
            mockSb([
                [/^\/hub_leads_revenda\?ativo=eq\.true&status=in/, () => ([])],
                [/^\/hub_leads_revenda\?ativo=eq\.true&notificado_em=is\.null/, () => ([
                    { id: "lead-8", titulo: "Lead A", cidade: "Franca", estado: "SP", comercial: "Rodrigues Representacoes" },
                    { id: "lead-9", titulo: "Lead B", cidade: "Ribeirão Preto", estado: "SP", comercial: "Rodrigues Representacoes" },
                ])],
                [/^\/hub_leads_revenda\?id=in\./, () => ([])],
            ]);

            const r = await AgenteZen.rodar({ dryRun: false, rodada: "manha" });

            expect(r.notificados).toEqual([{ representante: "Rodrigues Representações", leads: 2 }]);
            expect(sendEmail).toHaveBeenCalledWith(
                "rodriguescostarepresentacoes@gmail.com",
                expect.stringContaining("2"),
                expect.stringContaining("Lead A"),
                { cc: ["andre.coelho@boxersoldas.com.br"] }
            );
            const patch = sbSistemasService.mock.calls.find(c => c[0].startsWith("/hub_leads_revenda?id=in.") && c[1] === "PATCH");
            expect(patch[0]).toContain("lead-8");
            expect(patch[0]).toContain("lead-9");
            expect(patch[2]).toHaveProperty("notificado_em");
        });

        it("não envia nem marca em modo dry-run", async () => {
            mockSb([
                [/^\/hub_leads_revenda\?ativo=eq\.true&status=in/, () => ([])],
                [/^\/hub_leads_revenda\?ativo=eq\.true&notificado_em=is\.null/, () => ([
                    { id: "lead-8", titulo: "Lead A", cidade: "Franca", estado: "SP", comercial: "Rodrigues Representacoes" },
                ])],
            ]);

            const r = await AgenteZen.rodar({ dryRun: true, rodada: "manha" });

            expect(r.notificados).toEqual([{ representante: "Rodrigues Representações", leads: 1 }]);
            expect(sendEmail).not.toHaveBeenCalled();
            expect(sbSistemasService.mock.calls.some(c => c[1] === "PATCH")).toBe(false);
        });

        it("pula leads do comercial 'Interno - Cris' (sem e-mail de representante)", async () => {
            mockSb([
                [/^\/hub_leads_revenda\?ativo=eq\.true&status=in/, () => ([])],
                [/^\/hub_leads_revenda\?ativo=eq\.true&notificado_em=is\.null/, () => ([
                    { id: "lead-10", titulo: "Lead C", cidade: "Boa Esperança", estado: "SP", comercial: "Interno - Cris" },
                ])],
            ]);

            const r = await AgenteZen.rodar({ dryRun: false, rodada: "manha" });

            expect(r.notificados).toEqual([]);
            expect(sendEmail).not.toHaveBeenCalled();
        });

        it("não derruba a rodada se o envio de um representante falhar", async () => {
            mockSb([
                [/^\/hub_leads_revenda\?ativo=eq\.true&status=in/, () => ([])],
                [/^\/hub_leads_revenda\?ativo=eq\.true&notificado_em=is\.null/, () => ([
                    { id: "lead-11", titulo: "Lead D", cidade: "Franca", estado: "SP", comercial: "Rodrigues Representacoes" },
                ])],
            ]);
            sendEmail.mockRejectedValueOnce(new Error("resend fora do ar"));

            const r = await AgenteZen.rodar({ dryRun: false, rodada: "manha" });

            expect(r.erros).toHaveLength(1);
            expect(r.erros[0].erro).toContain("Rodrigues Representacoes");
        });
    });
});
