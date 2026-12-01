const B = require("./motorPciBlindagem.service");
const A = require("./motorPciAgente.service");

const hoje = new Date("2026-12-01T12:00:00Z");
const dias = n => new Date(hoje.getTime() - n * 86400000).toISOString();
const bmax = (o = {}) => ({ id: "500", fase: "Negociação", etiquetas: ["RD: BMAX"], criadoEm: dias(10), atualizadoEm: dias(2), revenda: "Mil Máquinas", representante: "Victor VLM", titulo: "Cliente", ...o });

describe("decidirBlindagem (prazo de 60 dias)", () => {
    test("card da revenda ATIVO (qualquer idade) blinda", () => {
        const r = B.decidirBlindagem({ outros: [bmax({ criadoEm: dias(200) })], hoje });
        expect(r.blindado).toBe(true); expect(r.tipo).toBe("card"); expect(r.revenda).toBe("Mil Máquinas");
    });
    test("card da revenda ENCERRADO há 30 dias ainda blinda; há 90 dias, não", () => {
        expect(B.decidirBlindagem({ outros: [bmax({ fase: "Perdidos | Sem Perfil", atualizadoEm: dias(30) })], hoje }).blindado).toBe(true);
        expect(B.decidirBlindagem({ outros: [bmax({ fase: "Venda Efetiva", atualizadoEm: dias(90) })], hoje }).blindado).toBe(false);
    });
    test("card sem a etiqueta RD: BMAX não blinda", () => {
        expect(B.decidirBlindagem({ outros: [bmax({ etiquetas: ["RD: Indústria"] })], hoje }).blindado).toBe(false);
    });
    test("negociação do Portal por revenda/representante: blinda só dentro de 60 dias", () => {
        expect(B.decidirBlindagem({ negociacoes: [{ papel: "revenda", revenda: "Luitex", em: dias(20) }], hoje }).blindado).toBe(true);
        expect(B.decidirBlindagem({ negociacoes: [{ papel: "revenda", revenda: "Luitex", em: dias(120) }], hoje }).blindado).toBe(false);
    });
    test("filial (outra unidade) NÃO blinda, só avisa", () => {
        const r = B.decidirBlindagem({ unidades: [{ id: "9", titulo: "Matriz SA" }], hoje });
        expect(r.blindado).toBe(false); expect(r.avisoUnidade).toMatch(/outra unidade/);
    });
    test("card ativo vale mais que encerrado", () => {
        const r = B.decidirBlindagem({ outros: [bmax({ id: "1", fase: "Venda Efetiva", atualizadoEm: dias(1) }), bmax({ id: "2" })], hoje });
        expect(r.cardId).toBe("2");
    });
});

describe("plano do lead blindado", () => {
    const opcoes = { pci: ["PCI 10"], revenda: ["Mil Máquinas", "Sem revenda"], representante: ["Victor VLM", "Sem representante"], estado: [], segmento: [], classe: [] };
    const analise = (c = {}) => ({ card: { id: "7", titulo: "Duplicado", fase: "Lead", pci: null, revenda: null, representante: null, responsavel: "Carlos Alberto", ...c }, origem: { origem: "revenda", motivo: "x", blindado: { blindado: true, cardId: "500", revenda: "Mil Máquinas", representante: "Victor VLM", motivo: "CNPJ já está no funil BMAX (card 500, fase Negociação, revenda Mil Máquinas)" } }, geo: {}, resultado: { estado: "nao_se_aplica" } });
    test("preenche Revenda/Representante da dona onde está vazio, NÃO mexe no PCI, não atribui vendedor", () => {
        const p = A.montarPlano(analise(), opcoes);
        expect(p.acao).toBe("blindado");
        expect(p.campos.map(c => c.campo).sort()).toEqual(["representante", "revenda_loja"]);
        expect(p.campos.some(c => c.campo === "perfil_pci" || c.campo === "respons_vel")).toBe(false);
        expect(p.comentario).toContain("BLINDADO"); expect(p.comentario).toContain("open-cards/500");
    });
    test("não sobrescreve Revenda/Representante já preenchidos", () => {
        const p = A.montarPlano(analise({ revenda: "Outra", representante: "Victor VLM" }), opcoes);
        expect(p.campos).toEqual([]);
    });
    test("etiqueta de blindado só existe se configurada", () => {
        delete process.env.AGENTE_PCI_ETIQUETA_BLINDADO_ID;
        expect(A.montarPlano(analise(), opcoes).etiqueta).toBeNull();
        process.env.AGENTE_PCI_ETIQUETA_BLINDADO_ID = "777";
        expect(A.montarPlano(analise(), opcoes).etiqueta).toMatchObject({ id: "777" });
        delete process.env.AGENTE_PCI_ETIQUETA_BLINDADO_ID;
    });
});
