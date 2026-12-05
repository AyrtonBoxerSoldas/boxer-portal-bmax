// Visibilidade no Portal e Consulta de Lead no Pipefy (01/12/2026; regra de entrada trocada em 05/12/2026)
describe("ehFunilPortal: só as etiquetas da lista de exclusão ficam fora do Portal", () => {
    const carrega = (env) => { let m; jest.isolateModules(() => { if (env === undefined) delete process.env.PORTAL_ETIQUETAS_FORA; else process.env.PORTAL_ETIQUETAS_FORA = env; m = require("./rd.leads.service"); }); return m; };
    afterAll(() => { delete process.env.PORTAL_ETIQUETAS_FORA; });
    test("padrão: RD: Revenda e RD: BMAX fora; o resto (SDR, Qualificado, sem etiqueta...) entra", () => {
        const { ehFunilPortal } = carrega(undefined);
        expect(ehFunilPortal({ etiquetas: ["RD: Indústria"] })).toBe(true);
        expect(ehFunilPortal({ etiquetas: ["Qualificado", "Meta Ads"] })).toBe(true);
        expect(ehFunilPortal({ etiquetas: ["RD: SDR"] })).toBe(true);
        expect(ehFunilPortal({ etiquetas: [] })).toBe(true);
        expect(ehFunilPortal({ etiquetas: ["RD: Revenda"] })).toBe(false);
        expect(ehFunilPortal({ etiquetas: ["RD: BMAX"] })).toBe(false);
    });
    test("RD: Indústria no card vence a exclusão (nunca esconde card que já era do Portal)", () => {
        const { ehFunilPortal } = carrega(undefined);
        expect(ehFunilPortal({ etiquetas: ["RD: BMAX", "RD: Indústria"] })).toBe(true);
    });
    test("configurável por PORTAL_ETIQUETAS_FORA: o SDR pode sair no futuro sem mexer no código", () => {
        const { ehFunilPortal } = carrega("RD: Revenda, RD: BMAX ,RD: SDR");
        expect(ehFunilPortal({ etiquetas: ["RD: SDR"] })).toBe(false);
        expect(ehFunilPortal({ etiquetas: ["Qualificado"] })).toBe(true);
    });
    test("venda só gera dinheiro com a etiqueta RD: Indústria (aprovação); sem etiquetas (modo RD) não filtra", () => {
        const { vendaLiberadaParaComissao } = carrega(undefined);
        expect(vendaLiberadaParaComissao({ etiquetas: ["RD: Indústria", "Qualificado"] })).toBe(true);
        expect(vendaLiberadaParaComissao({ etiquetas: ["Qualificado"] })).toBe(false);
        expect(vendaLiberadaParaComissao({ etiquetas: [] })).toBe(false);
        expect(vendaLiberadaParaComissao({ etiquetas: ["RD: SDR"] })).toBe(false);
        expect(vendaLiberadaParaComissao({})).toBe(true);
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
