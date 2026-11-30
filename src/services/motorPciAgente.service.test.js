const A = require("./motorPciAgente.service");
const opcoes = { pci: ["PCI 10", "PCI 11", "PCI 12"], revenda: ["Sem revenda", "Ipanema Soldas (LT)"], representante: ["Sem representante", "Victor VLM"], estado: ["Goiás (GO)"], segmento: ["Máquinas", "Laser", "Robo"], classe: ["Classe 6"] };
const base = (over = {}, res = {}) => ({
    card: { id: "1", titulo: "Cliente X", fase: "Lead", pci: null, revenda: null, representante: null, segmento: null, estado: "Goiás (GO)", cidade: null, criadoEm: "2026-11-20", responsavel: null, classe: null, ...over },
    origem: { origem: "boxer", motivo: "marketing" }, geo: { uf: "GO", cidade: "Goiânia" }, responsavel: { nome: "Carlos" },
    resultado: { estado: "definido", pci: "PCI 11", confianca: "alta", revenda: { nome: "Ipanema Soldas (LT)", km: 10 }, representante: "Victor VLM", segmentoSugerido: "Laser", alertas: [], faltando: [], ...res },
});

describe("Agente PCI: plano de gravação (etapa 2, puro)", () => {
    test("classificação confiável grava os campos e guarda o valor anterior para desfazer", () => {
        const p = A.montarPlano(base({ pci: "PCI 10" }), opcoes);
        expect(p.acao).toBe("gravar");
        expect(p.campos.map(c => c.campo)).toEqual(expect.arrayContaining(["perfil_pci", "revenda_loja", "representante", "segmento_de_produto", "cidade"]));
        expect(p.desfazer.find(d => d.campo === "perfil_pci").valorAnterior).toBe("PCI 10");
    });
    test("só atua na fase Lead", () => { expect(A.montarPlano(base({ fase: "Negociação" }), opcoes).acao).toBe("ignorar"); });
    test("lead de revenda não é alterado", () => {
        const a = base(); a.origem = { origem: "revenda", motivo: 'etiqueta "RD: BMAX"' };
        expect(A.montarPlano(a, opcoes).acao).toBe("ignorar");
    });
    test("dúvida: PCI vazio, etiqueta ⚠ Incompleto e aviso (sem gravar o resto)", () => {
        const p = A.montarPlano(base({ pci: "PCI 10" }, { estado: "duvida", pci: null, faltando: ["CEP exato"] }), opcoes);
        expect(p.acao).toBe("avisar"); expect(p.etiqueta.name).toBe("⚠ Incompleto");
        expect(p.campos).toEqual([{ campo: "perfil_pci", rotulo: "PCI", de: "PCI 10", para: null }]);
    });
    test("confiança baixa não grava", () => { expect(A.montarPlano(base({}, { confianca: "baixa" }), opcoes).acao).toBe("avisar"); });
    test("revenda fora das opções do Pipefy vira aviso, não gravação", () => {
        expect(A.montarPlano(base({}, { revenda: { nome: "Loja Que Nao Existe", km: 5 } }), opcoes).acao).toBe("avisar");
    });
    test("responsável só em card criado após a entrada em produção", () => {
        expect(A.montarPlano(base({ criadoEm: "2026-11-20" }), opcoes).campos.some(c => c.campo === "respons_vel")).toBe(false);
        expect(A.montarPlano(base({ criadoEm: "2026-12-02" }), opcoes).campos.some(c => c.campo === "respons_vel")).toBe(true);
    });
    test("e-mail de aviso tem link do card e os 3 destinatários", () => {
        const m = A.montarEmailAviso([A.montarPlano(base({}, { confianca: "baixa" }), opcoes)]);
        expect(m.html).toContain("https://app.pipefy.com/open-cards/1");
        expect(m.para).toEqual(["andre.coelho@boxersoldas.com.br", "lucas.landriny@boxersoldas.com.br", "marketing@boxersoldas.com.br"]);
    });
});

describe("Agente PCI: nunca grava 12A/12B", () => {
    test("card que já está em 12A/12B não é tocado", () => { expect(A.montarPlano(base({ pci: "PCI 12B" }), opcoes).acao).toBe("ignorar"); expect(A.montarPlano(base({ pci: "PCI 12A" }), opcoes).acao).toBe("ignorar"); });
    test("sugestão 12A/12B do motor vira aviso, não gravação", () => { expect(A.montarPlano(base({}, { pci: "PCI 12B" }), { ...opcoes, pci: [...opcoes.pci, "PCI 12B"] }).acao).toBe("avisar"); });
    test("PCI 12 puro é gravado normalmente", () => { expect(A.montarPlano(base({}, { pci: "PCI 12" }), opcoes).acao).toBe("gravar"); });
});

describe("Agente PCI: CEP", () => {
    test("CEP vazio/torto é preenchido com o do CNPJ; CEP que já estava certo não é regravado", () => {
        const a = base({ cep: null }); a.cep = { status: "vazio", usado: "01310100" };
        expect(A.montarPlano(a, opcoes).campos.find(c => c.campo === "cep")).toMatchObject({ de: null, para: "01310100" });
        const b = base({ cep: "01310100" }); b.cep = { status: "ok", usado: "01310100" };
        expect(A.montarPlano(b, opcoes).campos.some(c => c.campo === "cep")).toBe(false);
        const c = base({ cep: "1310100" }); c.cep = { status: "corrigido", usado: "01310100" };
        expect(A.montarPlano(c, opcoes).campos.find(x => x.campo === "cep").para).toBe("01310100");
    });
});
