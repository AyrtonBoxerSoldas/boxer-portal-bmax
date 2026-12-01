// Visibilidade no Portal e Consulta de Lead no Pipefy (01/12/2026)
describe("ehFunilPortal: etiquetas que entram no Portal como venda Indústria", () => {
    const carrega = (env) => { let m; jest.isolateModules(() => { if (env === undefined) delete process.env.PORTAL_ETIQUETAS_VENDA_INDUSTRIA; else process.env.PORTAL_ETIQUETAS_VENDA_INDUSTRIA = env; m = require("./rd.leads.service"); }); return m; };
    afterAll(() => { delete process.env.PORTAL_ETIQUETAS_VENDA_INDUSTRIA; });
    test("padrão: só RD: Indústria", () => {
        const { ehFunilPortal } = carrega(undefined);
        expect(ehFunilPortal({ etiquetas: ["RD: Indústria"] })).toBe(true);
        expect(ehFunilPortal({ etiquetas: ["Qualificado", "Meta Ads"] })).toBe(false);
    });
    test("configurável por PORTAL_ETIQUETAS_VENDA_INDUSTRIA (lista separada por vírgula), mantendo RD: BMAX fora", () => {
        const { ehFunilPortal } = carrega("RD: Indústria, Meta Ads ,Via IA (WhatsApp)");
        expect(ehFunilPortal({ etiquetas: ["Meta Ads"] })).toBe(true);
        expect(ehFunilPortal({ etiquetas: ["Via IA (WhatsApp)", "Qualificado"] })).toBe(true);
        expect(ehFunilPortal({ etiquetas: ["RD: BMAX"] })).toBe(false);
        expect(ehFunilPortal({ etiquetas: [] })).toBe(false);
    });
});

describe("Consulta de Lead: 'no funil BMAX' pela ETIQUETA do pipe único (não pelo nome do pipe antigo)", () => {
    const { ehBmaxPipefy } = require("./rd.leads.service");
    test("card do CRM BOXER SOLDAS com RD: BMAX é BMAX; com RD: Indústria não", () => {
        expect(ehBmaxPipefy({ _pipelineNome: "CRM BOXER SOLDAS", etiquetas: ["RD: BMAX"] })).toBe(true);
        expect(ehBmaxPipefy({ _pipelineNome: "CRM BOXER SOLDAS", etiquetas: ["RD: Indústria"] })).toBe(false);
        expect(ehBmaxPipefy({ _pipelineNome: "CRM BOXER SOLDAS", etiquetas: ["RD: BMAX", "RD: Indústria"] })).toBe(false);
    });
    test("o pipe antigo BMAX continua valendo", () => { expect(ehBmaxPipefy({ _pipelineNome: "BMAX", etiquetas: [] })).toBe(true); });
});
