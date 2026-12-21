jest.mock("../logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
const { sendEmail } = require("./email.service");

const resposta = (status, headers = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => `erro ${status}`,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null }
});

describe("email.service.sendEmail — retry em 429 e Idempotency-Key (23/12/2026)", () => {
    const antigaApiKey = process.env.RESEND_API_KEY;
    beforeEach(() => {
        process.env.RESEND_API_KEY = "chave-teste";
        global.fetch = jest.fn();
        jest.useFakeTimers();
    });
    afterEach(() => {
        jest.useRealTimers();
        process.env.RESEND_API_KEY = antigaApiKey;
    });

    test("sucesso de primeira: 1 chamada só, com Idempotency-Key", async () => {
        global.fetch.mockResolvedValueOnce(resposta(200));
        const ok = await sendEmail("a@b.com", "Assunto", "<p>oi</p>");
        expect(ok).toBe(true);
        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(global.fetch.mock.calls[0][1].headers["Idempotency-Key"]).toEqual(expect.any(String));
    });

    test("429 seguido de sucesso: tenta de novo com a MESMA Idempotency-Key e retorna true", async () => {
        global.fetch.mockResolvedValueOnce(resposta(429)).mockResolvedValueOnce(resposta(200));
        const promessa = sendEmail("a@b.com", "Assunto", "<p>oi</p>");
        await jest.advanceTimersByTimeAsync(5000);
        const ok = await promessa;
        expect(ok).toBe(true);
        expect(global.fetch).toHaveBeenCalledTimes(2);
        const chave1 = global.fetch.mock.calls[0][1].headers["Idempotency-Key"];
        const chave2 = global.fetch.mock.calls[1][1].headers["Idempotency-Key"];
        expect(chave1).toBe(chave2);
    });

    test("429 nas 3 tentativas: desiste e retorna false", async () => {
        global.fetch.mockResolvedValue(resposta(429));
        const promessa = sendEmail("a@b.com", "Assunto", "<p>oi</p>");
        await jest.advanceTimersByTimeAsync(10000);
        const ok = await promessa;
        expect(ok).toBe(false);
        expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    test("respeita o header Retry-After quando o Resend manda", async () => {
        global.fetch.mockResolvedValueOnce(resposta(429, { "retry-after": "2" })).mockResolvedValueOnce(resposta(200));
        const promessa = sendEmail("a@b.com", "Assunto", "<p>oi</p>");
        await jest.advanceTimersByTimeAsync(1999);
        expect(global.fetch).toHaveBeenCalledTimes(1); // ainda não passou os 2s do Retry-After
        await jest.advanceTimersByTimeAsync(1);
        const ok = await promessa;
        expect(ok).toBe(true);
        expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    test("erro diferente de 429 (ex.: 400) não tenta de novo", async () => {
        global.fetch.mockResolvedValueOnce(resposta(400));
        const ok = await sendEmail("a@b.com", "Assunto", "<p>oi</p>");
        expect(ok).toBe(false);
        expect(global.fetch).toHaveBeenCalledTimes(1);
    });
});
