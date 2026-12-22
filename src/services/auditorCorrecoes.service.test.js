jest.mock("../database", () => ({ sequelize: { query: jest.fn() } }));

const C = require("./auditorCorrecoes.service");
const ANDRE = "andre.coelho@boxersoldas.com.br", CARLOS = "vendas.2@boxersoldas.com.br", MAX = "max.santos@boxersoldas.com.br";
const card = (o = {}) => ({ id: "1", titulo: "Card", fase: "Lead", etiquetas: [], pci: "", header: [], form: [], ...o });

describe("modo", () => {
    test("padrão é simulação; só 'ligado' grava", () => {
        expect(C.modoAtual({})).toBe("simulacao");
        expect(C.modoAtual({ AUDITOR_CORRECOES: "ligado" })).toBe("ligado");
        expect(C.modoAtual({ AUDITOR_CORRECOES: "qualquer" })).toBe("simulacao");
    });
});

describe("planejarEtiqueta (só acrescenta, só em card aberto)", () => {
    test('"Qualificado" e "Via IA" sem funil recebem RD: Indústria', () => {
        expect(C.planejarEtiqueta(card({ etiquetas: ["Qualificado"] })).acao).toBe("adicionar");
        expect(C.planejarEtiqueta(card({ etiquetas: ["Qualificado", "Via IA (WhatsApp)", "⚠ Incompleto"] })).acao).toBe("adicionar");
        expect(C.planejarEtiqueta(card({ etiquetas: ["Meta Ads", "Qualificado"] })).acao).toBe("adicionar");
    });
    test("já tem Indústria ou outro funil: não mexe", () => {
        expect(C.planejarEtiqueta(card({ etiquetas: ["RD: Indústria", "Qualificado"] })).acao).toBe("nada");
        for (const f of ["RD: BMAX", "RD: SDR", "RD: Revenda"]) expect(C.planejarEtiqueta(card({ etiquetas: [f, "Qualificado"] })).acao).toBe("nada");
    });
    test("card vendido ou perdido nunca recebe a etiqueta (entraria na comissão)", () => {
        expect(C.planejarEtiqueta(card({ fase: "Venda Efetiva", etiquetas: ["Qualificado"] })).acao).toBe("nada");
        expect(C.planejarEtiqueta(card({ fase: "Perdidos | Sem Perfil", etiquetas: ["Qualificado"] })).acao).toBe("nada");
    });
    test("sem etiqueta: PCI da Indústria acrescenta; PCI de revenda ou vazio é dúvida", () => {
        expect(C.planejarEtiqueta(card({ pci: "PCI 6" })).acao).toBe("adicionar");
        expect(C.planejarEtiqueta(card({ pci: "PCI 12A" })).acao).toBe("adicionar");
        expect(C.planejarEtiqueta(card({ pci: "PCI 14" })).acao).toBe("duvida");
        expect(C.planejarEtiqueta(card({ pci: "" })).acao).toBe("duvida");
    });
    test("etiqueta de campanha sozinha, sem PCI: o auditor não decide; com PCI da Indústria, acrescenta", () => {
        expect(C.planejarEtiqueta(card({ etiquetas: ["Meta Ads"] })).acao).toBe("nada");
        expect(C.planejarEtiqueta(card({ etiquetas: ["Meta Ads"], pci: "PCI 6" })).acao).toBe("adicionar");
    });
    test('card só com "12A – Revenda atende" e PCI 12A (caso Terraplenagem Três Irmãos) recebe a etiqueta', () => {
        expect(C.planejarEtiqueta(card({ etiquetas: ["12A – Revenda atende"], pci: "PCI 12A" })).acao).toBe("adicionar");
    });
});

describe("remoção só do que o auditor inseriu", () => {
    test("remove a Indústria que ele pôs quando o card passou a ser BMAX", () => {
        expect(C.deveRemoverEtiquetaInserida(card({ etiquetas: ["RD: Indústria", "RD: BMAX"] }), true)).toBe(true);
    });
    test("nunca remove etiqueta que já estava (não inserida por ele)", () => {
        expect(C.deveRemoverEtiquetaInserida(card({ etiquetas: ["RD: Indústria", "RD: BMAX"] }), false)).toBe(false);
    });
    test("não remove se o card continua só da Indústria", () => {
        expect(C.deveRemoverEtiquetaInserida(card({ etiquetas: ["RD: Indústria", "Qualificado"] }), true)).toBe(false);
    });
});

describe("planejarPci (motor com confiança alta)", () => {
    const analise = (codigo, confianca = "alta", origem = "boxer", estado = "definido") => ({ resultado: { estado, codigo, confianca }, origem: { origem } });
    test("corrige PCI 1 a 11 e preenche vazio quando o motor tem confiança alta", () => {
        expect(C.planejarPci({ pciCard: "PCI 4", analise: analise(6) })).toEqual({ de: "PCI 4", para: "PCI 6", codigo: 6 });
        expect(C.planejarPci({ pciCard: "", analise: analise(6) }).para).toBe("PCI 6");
    });
    test("não mexe com confiança menor, dúvida, origem revenda ou PCI igual", () => {
        expect(C.planejarPci({ pciCard: "PCI 4", analise: analise(6, "media") })).toBeNull();
        expect(C.planejarPci({ pciCard: "PCI 4", analise: analise(6, "alta", "revenda") })).toBeNull();
        expect(C.planejarPci({ pciCard: "PCI 4", analise: analise(null, "alta", "boxer", "duvida") })).toBeNull();
        expect(C.planejarPci({ pciCard: "PCI 6", analise: analise(6) })).toBeNull();
    });
    test("nunca sobrescreve 12/12A/12B, 13 a 16 e X, nem grava PCI 12", () => {
        for (const p of ["PCI 12", "PCI 12A", "PCI 12B", "PCI 13", "PCI 15", "PCI X"]) expect(C.planejarPci({ pciCard: p, analise: analise(6) })).toBeNull();
        expect(C.planejarPci({ pciCard: "PCI 4", analise: analise(12) })).toBeNull();
    });
});

describe("planejarResponsavel (os dois campos)", () => {
    const esp = (email, nome, firme) => ({ email, nome, firme, motivo: "regra" });
    test("PCI 12/12A (regra firme): grava André nos dois, mesmo com os campos iguais em outra pessoa", () => {
        expect(C.planejarResponsavel({ header: [CARLOS], form: [CARLOS], esperado: esp(ANDRE, "André Coelho", true) })).toMatchObject({ acao: "definir", para: ANDRE });
        expect(C.planejarResponsavel({ header: [ANDRE], form: [ANDRE], esperado: esp(ANDRE, "André Coelho", true) }).acao).toBe("nada");
    });
    test("PCI 1 a 11 (motor): campos incoerentes recebem o vendedor do município; campos iguais em outra pessoa são respeitados", () => {
        expect(C.planejarResponsavel({ header: [CARLOS], form: [], esperado: esp(MAX, "Max", false) })).toMatchObject({ acao: "definir", para: MAX });
        expect(C.planejarResponsavel({ header: [], form: [], esperado: esp(MAX, "Max", false) })).toMatchObject({ acao: "definir", para: MAX });
        expect(C.planejarResponsavel({ header: [CARLOS], form: [CARLOS], esperado: esp(MAX, "Max", false) }).acao).toBe("nada");   // campos iguais em outra pessoa: troca deliberada, respeita (caso Edvaldo/Lucas, 03/12)
    });
    test("sem regra do PCI: copia o campo preenchido para o vazio; divergência ou vazio nos dois é dúvida", () => {
        expect(C.planejarResponsavel({ header: [CARLOS], form: [], esperado: null })).toMatchObject({ acao: "copiar", para: CARLOS });
        expect(C.planejarResponsavel({ header: [], form: [MAX], esperado: null })).toMatchObject({ acao: "copiar", para: MAX });
        expect(C.planejarResponsavel({ header: [CARLOS], form: [MAX], esperado: null }).acao).toBe("duvida");
        expect(C.planejarResponsavel({ header: [], form: [], esperado: null }).acao).toBe("duvida");
        expect(C.planejarResponsavel({ header: [ANDRE, CARLOS], form: [ANDRE], esperado: null }).acao).toBe("duvida");
        expect(C.planejarResponsavel({ header: [], form: ["?fulano"], esperado: null }).acao).toBe("duvida");
    });
});

describe("leitura do card", () => {
    test("campo Responsável do formulário é lista JSON de nomes; casa com o membro pelo nome (sem espaço sobrando)", () => {
        const m = C.indexarMembros([{ id: "308413442", name: "Carlos Alberto Fernandes ", email: "VENDAS.2@boxersoldas.com.br" }]);
        const e = C.estadoDoCard({ id: "9", title: "T", current_phase: { name: "Lead" }, labels: [{ name: "Qualificado" }], assignees: [{ email: "vendas.2@boxersoldas.com.br" }],
            fields: [{ field: { id: "respons_vel" }, value: '["Carlos Alberto Fernandes "]' }, { field: { id: "perfil_pci" }, value: "PCI 6" }] }, m);
        expect(e).toMatchObject({ header: [CARLOS], form: [CARLOS], pci: "PCI 6", etiquetas: ["Qualificado"], fase: "Lead" });
        expect(C.nomesDoCampoResponsavel("[]")).toEqual([]);
        expect(C.nomesDoCampoResponsavel(null)).toEqual([]);
    });
});

describe("lead que quer ser revendedor (caso Nelson Ferramentas)", () => {
    test('interesse "Revenda" sem etiqueta de funil recebe RD: Revenda, mesmo com PCI vazio', () => {
        const r = C.planejarEtiqueta(card({ interesse: "Revenda" }));
        expect(r.acao).toBe("adicionar");
        expect(r.etiqueta.name).toBe("RD: Revenda");
    });
    test("com etiqueta de funil já definida, não mexe", () => {
        expect(C.planejarEtiqueta(card({ interesse: "Revenda", etiquetas: ["RD: Revenda"] })).acao).toBe("nada");
        expect(C.planejarEtiqueta(card({ interesse: "Revenda", etiquetas: ["RD: Indústria"] })).acao).toBe("nada");
    });
});

describe("responsável escrito pelo Portal no comentário do card", () => {
    const com = (text, created_at = "2026-12-02T20:19:32Z") => ({ text, created_at });
    test('"responsável Revenda" é lido; "não informado" é ignorado; vale o mais antigo com nome', () => {
        const lista = [
            com("[Tarefa · task · prazo sem prazo · responsável não informado]\nLead BMAX", "2026-12-02T20:19:31Z"),
            com("[Tarefa · task · prazo sem prazo · responsável Revenda]\nRevenda conduz o atendimento", "2026-12-02T20:19:32Z"),
            com("ORCAMENTO anexado no Portal BMAX", "2026-12-02T20:19:32Z"),
        ];
        expect(C.responsavelDosComentarios(lista)).toBe("Revenda");
        expect(C.responsavelDosComentarios([com("sem nada")])).toBeNull();
        expect(C.responsavelDosComentarios([])).toBeNull();
    });
});

describe("completar Segmento e Estado de card de revenda", () => {
    const opcoes = { segmento: ["Máquinas", "Laser", "Robo"], estado: ["São Paulo (SP)", "Minas Gerais (MG)"] };
    const analise = (seg, uf, fraca = false, confianca = "alta") => ({ resultado: { segmentoSugerido: seg }, produto: { fraca, confianca }, geo: { uf } });
    test("preenche o que falta, com o texto exato das opções do Pipefy", () => {
        const r = C.planejarCampos({ c: card({ segmento: "", estado: "" }), analise: analise("Laser", "SP"), opcoes });
        expect(r.map(x => [x.campo, x.para])).toEqual([["segmento_de_produto", "Laser"], ["estado", "São Paulo (SP)"]]);
    });
    test("não sobrescreve o que já existe nem usa produto deduzido de dica fraca", () => {
        expect(C.planejarCampos({ c: card({ segmento: "Laser", estado: "São Paulo (SP)" }), analise: analise("Máquinas", "MG"), opcoes })).toEqual([]);
        expect(C.planejarCampos({ c: card({ segmento: "", estado: "" }), analise: analise("Máquinas", null, true), opcoes })).toEqual([]);
        expect(C.planejarCampos({ c: card({ segmento: "", estado: "" }), analise: analise("Máquinas", null, false, "media"), opcoes })).toEqual([]);   // só com certeza
    });
});

describe("caminho dos comentários (regra 'Boxer vende' de 03/12/2026)", () => {
    const { caminhoDosComentarios } = require("./auditorCorrecoes.service");
    it("lê 'Boxer vende' e 'Revenda vende'", () => {
        expect(caminhoDosComentarios([{ created_at: "1", text: "[Tarefa] Lead trazido pela revenda (PCI 14). Caminho: Boxer vende e a revenda ganha comissao." }])).toBe("BOX+REV>IND");
        expect(caminhoDosComentarios([{ created_at: "1", text: "Caminho: Revenda vende." }])).toBe("BOX>REV");
        expect(caminhoDosComentarios([{ created_at: "1", text: "sem nada" }])).toBeNull();
        expect(caminhoDosComentarios(null)).toBeNull();
    });
});

describe("CEP vazio (03/12/2026)", () => {
    const opcoes = { segmento: [], estado: [] };
        it("Indústria com CEP mas sem Estado/Cidade: completa pelo CEP/CNPJ (card Flavio Alves, BA)", () => {
        const opc = { segmento: [], estado: ["Bahia (BA)", "São Paulo (SP)"] };
        const r = C.planejarCampos({ c: { cep: "48970000", cidade: "", estado: "" }, analise: { geo: { uf: "BA", cidade: "SENHOR DO BONFIM", cep: "48970000" } }, opcoes: opc, soCep: true });
        expect(r.map(x => [x.campo, x.para])).toEqual([["estado", "Bahia (BA)"], ["cidade", "Senhor Do Bonfim"]]);
        expect(C.planejarCampos({ c: { cep: "48970000", cidade: "Senhor do Bonfim", estado: "Bahia (BA)" }, analise: { geo: { uf: "BA", cidade: "Senhor do Bonfim" } }, opcoes: opc, soCep: true })).toEqual([]);
    });
it("CEP digitado no campo Cidade vai para o CEP e a cidade vem do CEP", () => {
        const r = C.planejarCampos({ c: { cep: "", cidade: "CEP 18730-000", segmento: "x", estado: "y" }, analise: null, opcoes, cepInfo: { cidade: "Itaí" }, soCep: true });
        expect(r).toEqual([expect.objectContaining({ campo: "cep", para: "18730000" }), expect.objectContaining({ campo: "cidade", para: "Itaí" })]);
    });
    it("sem CEP em lugar nenhum: usa o CEP do cadastro do CNPJ", () => {
        const r = C.planejarCampos({ c: { cep: "", cidade: "Itaí" }, analise: { geo: { cep: "18734280", fonteCnpj: "BrasilAPI" } }, opcoes, soCep: true });
        expect(r).toEqual([expect.objectContaining({ campo: "cep", para: "18734280" })]);
    });
    it("CEP já preenchido: não mexe", () => {
        expect(C.planejarCampos({ c: { cep: "13015000", cidade: "CEP 1" }, analise: null, opcoes, soCep: true })).toEqual([]);
    });
});

describe("CEP digitado na Cidade de outra região do CNPJ (03/12/2026)", () => {
    it("CEP digitado que não bate com a região do CNPJ e não é consultável: usa o cadastro do CNPJ", () => {
        const r = C.planejarCampos({ c: { cep: "", cidade: "CEP 99999-000" }, analise: { geo: { cep: "18734280", cidade: "ITAI", fonteCnpj: "BrasilAPI" } }, opcoes: {}, cepInfo: null, soCep: true });
        expect(r).toEqual([expect.objectContaining({ campo: "cep", para: "18734280" }), expect.objectContaining({ campo: "cidade", para: "Itai" })]);
    });
});

describe("CEP geral de município pequeno digitado na Cidade (caso Edvaldo)", () => {
    it("CEP não consultável mas da mesma região do CNPJ: usa o digitado", () => {
        const r = C.planejarCampos({ c: { cep: "", cidade: "CEP 18730-000" }, analise: { geo: { cep: "18734280", cidade: "ITAI", fonteCnpj: "BrasilAPI" } }, opcoes: {}, cepInfo: null, soCep: true });
        expect(r).toEqual([expect.objectContaining({ campo: "cep", para: "18730000" }), expect.objectContaining({ campo: "cidade", para: "Itai" })]);
    });
});

describe("CEP escrito nas notas/comentários e cards vendidos (03/12/2026)", () => {
    test("CEP das notas vai para o campo CEP; cidade só se estiver vazia", () => {
        const geo = { geo: { cep: "13015999", cidade: "CAMPINAS", fonteCnpj: "BrasilAPI" } };
        expect(C.planejarCampos({ c: { cep: "", cidade: "" }, analise: geo, opcoes: {}, cepInfo: { cidade: "Campinas" }, soCep: true, cepTexto: "13015000" }))
            .toEqual([expect.objectContaining({ campo: "cep", para: "13015000", origem: expect.stringMatching(/notas/) }), expect.objectContaining({ campo: "cidade", para: "Campinas" })]);
        const r = C.planejarCampos({ c: { cep: "", cidade: "Sorocaba" }, analise: geo, opcoes: {}, cepInfo: { cidade: "Campinas" }, soCep: true, cepTexto: "13015000" });
        expect(r.map(x => x.campo)).toEqual(["cep"]);
    });
    test("CEP das notas de outra região do CNPJ e não consultável: não usa, cai no CEP do CNPJ", () => {
        const r = C.planejarCampos({ c: { cep: "", cidade: "" }, analise: { geo: { cep: "13015999", cidade: "CAMPINAS", fonteCnpj: "BrasilAPI" } }, opcoes: {}, cepInfo: null, soCep: true, cepTexto: "99999000" });
        expect(r[0]).toEqual(expect.objectContaining({ campo: "cep", para: "13015999" }));
    });
    const vend = (nome, campos) => ({ id: nome, title: nome, updated_at: new Date().toISOString(), current_phase: { name: "Venda Efetiva" }, fields: Object.entries(campos).map(([id, value]) => ({ field: { id }, value })) });
    const deps = (extra = {}) => ({ papeis: new Map(), comentarios: async () => [], contextoMotor: async () => ({}), motor: {}, pipefyFetch: async () => ({ card: { fields: [], phases_history: [] } }), updateCardField: jest.fn(), createComment: jest.fn(), ...extra });
    test("vendido antigo (legado) não é tocado nem gera alerta; só conta", async () => {
        const d = deps();
        const r = await C.verificarVendidos([vend("Antigo", { cnpj: "", data_de_cria_o_rd: "10/01/2026", data_de_fechamento: "10/01/2026" })], d, { aplicar: true });
        expect(r).toMatchObject({ total: 1, incompletos: 1, antigos: 1, recentes: 0, alertas: [] });
        expect(d.updateCardField).not.toHaveBeenCalled();
    });
    test("venda nova: grava CNPJ único das notas e Valor de produto único; o que não tem certeza vira alerta", async () => {
        const d = deps();
        const novo = vend("Novo", { cep: "13015000", cnpj: "", perfil_pci: "PCI 5", valor_total: "", data_de_fechamento: "03/12/2026", notas: "cnpj 11.222.333/0001-81", produtos: "1x LQ 1250 — R$ 40.000,00", revenda_loja: "Suprimig", classe_de_pre_o: "Classe 6", respons_vel: "Ana" });
        const feitos = [];
        const r = await C.verificarVendidos([novo, vend("Ok", { cep: "13015000", cnpj: "11222333000181", perfil_pci: "PCI 5", valor_total: "9,00", data_de_fechamento: "03/12/2026", revenda_loja: "Sem revenda", representante: "Sem representante", classe_de_pre_o: "Classe 6", respons_vel: "Ana" })], d, { aplicar: true, feito: (c, t) => feitos.push(t) });
        expect(d.updateCardField).toHaveBeenCalledWith("Novo", "cnpj", "11222333000181");
        expect(d.updateCardField).toHaveBeenCalledWith("Novo", "valor_total", "40.000,00");
        expect(d.createComment).toHaveBeenCalledTimes(1);
        expect(r.corrigidos).toBe(2);
        expect(r.alertas).toHaveLength(1);
        expect(r.alertas[0].motivo).toMatch(/Representante/);
        expect(feitos).toHaveLength(2);
    });
    test("janela do Portal: criado desde 01/05/2026 ou vendido com fechamento desde 01/09/2026", () => {
        const f = (campos, created_at) => ({ created_at, fields: Object.entries(campos).map(([id, value]) => ({ field: { id }, value })) });
        expect(C.dentroDaJanelaPortal(f({ data_de_cria_o_rd: "02/05/2026" }))).toBe(true);
        expect(C.dentroDaJanelaPortal(f({}, "2026-11-30T10:00:00Z"))).toBe(true);                       // card nativo do Pipefy: usa a data do Pipefy
        expect(C.dentroDaJanelaPortal(f({ data_de_cria_o_rd: "10/01/2026", data_de_fechamento: "25/09/2026" }))).toBe(true);
        expect(C.dentroDaJanelaPortal(f({ data_de_cria_o_rd: "10/01/2026", data_de_fechamento: "31/08/2026" }))).toBe(false);
        expect(C.dentroDaJanelaPortal(f({ data_de_cria_o_rd: "30/04/2026" }))).toBe(false);
    });
    test("venda LEGADA fora da janela (criada antes de 01/05/2026, fechada antes de 01/09/2026) com CEP vazio: nada é gravado, nem o CEP (regra fixa de 15/12)", async () => {
        const d = deps({ pipefyFetch: async () => ({ card: { fields: [], phases_history: [] } }) });
        const antigo = vend("Legado", { cep: "", cnpj: "11222333000181", data_de_cria_o_rd: "10/01/2025", data_de_fechamento: "10/03/2026" });
        const r = await C.verificarVendidos([antigo], d, { aplicar: true });
        expect(d.updateCardField).not.toHaveBeenCalled();
        expect(d.createComment).not.toHaveBeenCalled();
        expect(r.corrigidos).toBe(0);
    });
    test("espelho dos dois CEPs só considera card dentro da janela", () => {
        const f = (campos, created_at) => ({ id: "1", created_at, current_phase: { name: "Negociação" }, fields: Object.entries(campos).map(([id, value]) => ({ field: { id }, value })) });
        expect(C.planejarEspelhoCep(f({ cep: "13015000" }, "2025-07-01T00:00:00Z"))).toEqual(expect.objectContaining({ campo: "cep_da_empresa" }));   // o plano existe, mas o filtro da janela barra
        expect(C.dentroDaJanelaPortal(f({ cep: "13015000" }, "2025-07-01T00:00:00Z"))).toBe(false);
        expect(C.dentroDaJanelaPortal(f({ cep: "13015000" }, "2026-06-01T00:00:00Z"))).toBe(true);
    });    const cardF = (nome, etiquetas, campos = {}, fase = "Negociação") => ({ id: nome, title: nome, created_at: "2026-11-30T10:00:00Z", current_phase: { name: fase }, labels: etiquetas.map((n, i) => ({ id: String(i + 1), name: n })), fields: Object.entries(campos).map(([id, value]) => ({ field: { id }, value })) });
    test("tipo de funil: Indústria é uma etiqueta só; as de apoio não mudam o tipo; duas de funil = Indústria", () => {
        expect(C.tipoFunil(cardF("a", ["RD: Indústria", "Qualificado", "Meta Ads"]))).toBe("industria");
        expect(C.tipoFunil(cardF("b", ["RD: Revenda"]))).toBe("revenda");
        expect(C.tipoFunil(cardF("c", ["RD: BMAX", "Qualificado"]))).toBe("bmax");
        expect(C.tipoFunil(cardF("d", ["RD: Revenda", "RD: Indústria"]))).toBe("industria");
        expect(C.tipoFunil(cardF("e", []))).toBe("industria");
        expect(C.ehNaoIndustria(cardF("f", ["RD: Revenda"]))).toBe(true);
    });
    test("funil duplo: tira só a etiqueta de funil extra e mantém as de apoio", async () => {
        const d = deps({ pipefyFetch: jest.fn(async () => ({})) });
        const dup = cardF("Dup", ["RD: Indústria", "RD: Revenda", "Qualificado"]);
        const r = await C.limparFunilDuplo([dup, cardF("Ok", ["RD: Indústria", "Qualificado"])], d, { aplicar: true });
        expect(r).toMatchObject({ candidatos: 1, corrigidos: 1 });
        expect(d.pipefyFetch.mock.calls[0][1]).toEqual({ id: "Dup", l: ["1", "3"] });
    });
    test("RD: BMAX: representante da negociação do Portal; vazio ou 'Sem representante' preenche, representante real nunca troca", async () => {
        const papeis = new Map([["11222333000181", { rep: "Victor VLM" }]]);
        const d = deps({ papeis, pipefyFetch: async q => (/query\(\$id: ID!\) \{ card/.test(q) && /fields/.test(q) && !/opcoes|start_form_fields/.test(q) ? { card: { fields: [] } } : { pipe: { start_form_fields: [{ id: "representante", options: ["Victor VLM", "Chico"] }, { id: "revenda_loja", options: [] }] } }) });
        const vazio = cardF("Bmax1", ["RD: BMAX"], { cnpj: "11222333000181", representante: "" });
        const real = cardF("Bmax2", ["RD: BMAX"], { cnpj: "11222333000181", representante: "Chico" });
        const feitos = [];
        await C.verificarRepresentanteBmax([vazio, real, cardF("Ind", ["RD: Indústria"], { cnpj: "11222333000181", representante: "" })], d, { aplicar: true, feito: (c, t) => feitos.push(c.id), registrar: async () => {} });
        expect(d.updateCardField).toHaveBeenCalledTimes(1);
        expect(d.updateCardField).toHaveBeenCalledWith("Bmax1", "representante", "Victor VLM");
    });    test("venda dentro da janela mas anterior a 03/12: campo VAZIO é preenchido (janela do projeto); nada com valor é trocado", async () => {
        const d = deps();
        const hist = vend("Historico", { cnpj: "", perfil_pci: "PCI 5", valor_total: "1,00", data_de_cria_o_rd: "10/06/2026", data_de_fechamento: "22/06/2026", notas: "cnpj 11.222.333/0001-81", revenda_loja: "Sem revenda", representante: "Sem representante", classe_de_pre_o: "Classe 6", respons_vel: "Ana" });
        const r = await C.verificarVendidos([hist], d, { aplicar: true });
        expect(d.updateCardField).toHaveBeenCalledWith("Historico", "cnpj", "11222333000181");
        expect(d.updateCardField).toHaveBeenCalledTimes(1);
        expect(r.historicos).toBe(1); expect(r.corrigidos).toBe(1);
        
    });
    test("classe de preço vazia é alerta (nunca preenchida pelo auditor)", async () => {
        const d = deps();
        const v = vend("SemClasse", { cep: "13015000", cnpj: "11222333000181", perfil_pci: "PCI 5", valor_total: "9,00", data_de_fechamento: "04/12/2026", revenda_loja: "Sem revenda", representante: "Sem representante", respons_vel: "Ana" });
        const r = await C.verificarVendidos([v], d, { aplicar: true });
        expect(d.updateCardField).not.toHaveBeenCalled();
        expect(r.alertas[0].motivo).toMatch(/Classe de preço/);
    });
    test("CNPJ pelo texto do card (lead Felipe Cesario): um CNPJ válido grava; dois = dúvida; nenhum = nada; CNPJ já completo nunca é trocado", () => {
        const P = require("./pistasCard.service");
        const lead = { fase: "Em contato", etiquetas: ["RD: Indústria"], header: ["carlos@boxer"], form: [] };
        expect(C.cnpjPodeSerPorTexto(lead, "")).toBe(true);
        expect(C.cnpjPodeSerPorTexto(lead, "1234")).toBe(true);                    // incompleto
        expect(C.cnpjPodeSerPorTexto(lead, "11222333000181")).toBe(false);          // já tem
        expect(C.planejarCnpjPorTexto(P.extrairPistas(["CNPJ: 49854139000191"]))).toEqual({ acao: "gravar", cnpj: "49854139000191" });
        expect(C.planejarCnpjPorTexto(P.extrairPistas(["CNPJ: 49854139000191 e 28.925.264/0002-56"])).acao).toBe("duvida");
        expect(C.planejarCnpjPorTexto(P.extrairPistas(["CNPJ 12.345.678/0001-00 (inválido)", "sem nada"]))).toBeNull();
        expect(C.planejarCnpjPorTexto(P.extrairPistas(["sem cnpj nenhum"]))).toBeNull();
    });
    test("CNPJ pelo texto: nunca em card da Cristina nem em lead 'RD: Revenda' fora de Lead/Em contato", () => {
        expect(C.cnpjPodeSerPorTexto({ fase: "Lead", etiquetas: [], header: ["vendas.3@boxersoldas.com.br"], form: [] }, "")).toBe(false);
        expect(C.cnpjPodeSerPorTexto({ fase: "Negociação", etiquetas: ["RD: Revenda"], header: [], form: [] }, "")).toBe(false);
        expect(C.cnpjPodeSerPorTexto({ fase: "Lead", etiquetas: ["RD: Revenda"], header: [], form: [] }, "")).toBe(true);
    });
    test("comentário da NF ligada: um por card e por número de nota; só venda da janela; respeita o teto", async () => {
        const mkCard = (id, fase, extra = {}) => ({ id, title: "C" + id, created_at: "2026-11-30T10:00:00Z", current_phase: { name: fase }, fields: [{ field: { id: "data_de_fechamento" }, value: "10/12/2026" }], ...extra });
        const cards = [mkCard("1", "Venda Efetiva"), mkCard("2", "Venda Efetiva"), mkCard("3", "Lead")];
        const consultas = [];
        const sequelize = { query: jest.fn(async (sql, o) => {
            consultas.push(sql);
            if (/FROM bmax_venda_vinculo/.test(sql)) return [{ card_id: "1", nf_numeros: "100", nf_ids: ["10"] }, { card_id: "2", nf_numeros: "200", nf_ids: ["20"] }];
            if (/tipo = 'comentario_nf'/.test(sql)) return [{ k: "2|200" }];   // o card 2 já foi comentado com essa nota
            if (/FROM bmax_venda_nf/.test(sql)) return [{ numero: 100, data: "2026-12-09", total: 1234.5 }];
            return [];
        }) };
        const d = { createComment: jest.fn() };
        const registrar = jest.fn();
        const r = await C.comentarNfLigadas(cards, d, { aplicar: true, registrar, sequelize });
        expect(r).toMatchObject({ ligadas: 2, pendentes: 1, comentadas: 1 });
        expect(d.createComment).toHaveBeenCalledTimes(1);
        expect(d.createComment.mock.calls[0][0]).toBe("1");
        expect(d.createComment.mock.calls[0][1]).toMatch(/NF 100 \(emitida em 09\/12\/2026, R\$ 1\.234,50\)/);
        expect(registrar).toHaveBeenCalledWith({ id: "1", titulo: "C1" }, "comentario_nf", "nf", null, "100", expect.any(String));
        const sim = await C.comentarNfLigadas(cards, { createComment: jest.fn() }, { aplicar: false, registrar: jest.fn(), sequelize });
        expect(sim.comentadas).toBe(0);
    });
    test("Estado/Cidade em venda fechada: só venda da janela com campo vazio; CNPJ do próprio grupo (Tekweld) é pulado", async () => {
        const mk = (id, extra, fase = "Venda Efetiva") => ({ id, title: "V" + id, created_at: "2026-11-30T10:00:00Z", current_phase: { name: fase }, fields: Object.entries({ cep: "13015000", cnpj: "11222333000181", ...extra }).map(([k, value]) => ({ field: { id: k }, value })) });
        const cards = [mk("grupo", { cnpj: "13881630000164" }), mk("lead", {}, "Lead"), mk("completa", { estado: "São Paulo (SP)", cidade: "Campinas" }), mk("antiga", {}, "Venda Efetiva")];
        cards[3].created_at = "2025-01-01T00:00:00Z";
        const d = { pipefyFetch: jest.fn(async () => ({ pipe: { start_form_fields: [] } })) };
        const r = await C.completarEstadoCidadeVendas(cards, d, { aplicar: false });
        expect(r.candidatos).toBe(0);   // grupo, lead, completa e antiga (fora da janela) ficam de fora
        expect(d.pipefyFetch).not.toHaveBeenCalled();
    });
    describe("revisão única da venda (18/12/2026)", () => {
        const analise = (extra = {}) => ({ origem: { origem: "boxer" }, produto: { produto: "laser", confianca: "alta", fraca: false },
            resultado: { estado: "definido", confianca: "alta", codigo: 6, revenda: { nome: "Ultra Maquinas São Paulo 0002", km: 48.7 }, revendasNoRaio: [{ nome: "Ultra Maquinas São Paulo 0002", km: 48.7 }], representante: "Victor VLM", segmentoSugerido: "Laser", ...extra } });
        const opcoes = { revenda: ["Sem revenda", "Ultra Maquinas São Paulo 0002"], representante: ["Victor VLM", "Weberson"], segmento: ["Máquinas", "Laser", "Robo", "Não se aplica"] };
        test("Paulo Zortaka: 'Sem revenda' + PCI 5 → revenda do Motor e PCI 6 no mesmo pacote, representante certo fica", () => {
            const p = C.planejarRevisaoVenda({ base: { pci: "PCI 5", revenda: "Sem revenda", representante: "Victor VLM", segmento: "Laser" }, analise: analise(), acess: false, podeGravar: false, opcoes });
            expect(p.aplicar.map(x => x.campo + "=" + x.para)).toEqual(["revenda_loja=Ultra Maquinas São Paulo 0002", "perfil_pci=PCI 6"]);
            expect(p.propor).toEqual([]);
        });
        test("placeholders: representante 'Sem representante', segmento 'Não se aplica' e PCI 'Sem PCI' são corrigidos; valor real de PCI sem mudança de revenda só propõe", () => {
            const a = C.planejarRevisaoVenda({ base: { pci: "Sem PCI", revenda: "0", representante: "Sem representante", segmento: "Não se aplica" }, analise: analise({ revenda: null, revendasNoRaio: [] }), acess: false, podeGravar: false, opcoes });
            expect(a.aplicar.map(x => x.campo).sort()).toEqual(["perfil_pci", "representante", "segmento_de_produto"]);
            const b = C.planejarRevisaoVenda({ base: { pci: "PCI 5", revenda: "Ultra Maquinas São Paulo 0002", representante: "Victor VLM", segmento: "Laser" }, analise: analise(), acess: false, podeGravar: false, opcoes });
            expect(b.aplicar.map(x => x.campo)).toEqual(["perfil_pci"]); expect(b.propor).toEqual([]);   // revenda e representante já batem com o Motor: só o PCI estava fora, troca direto (21/12/2026)
            const b2 = C.planejarRevisaoVenda({ base: { pci: "PCI 5", revenda: "Ultra Maquinas São Paulo 0002", representante: "Weberson", segmento: "Laser" }, analise: analise(), acess: false, podeGravar: false, opcoes });
            expect(b2.aplicar).toEqual([]); expect(b2.propor.map(x => x.campo)).toContain("perfil_pci");   // representante diverge: o PCI não é trocado sem aprovação
            const dione = C.planejarRevisaoVenda({ base: { pci: "PCI 7", revenda: "Sem revenda", representante: "Sem representante", segmento: "Máquinas" }, analise: analise({ codigo: 10, pci: "PCI 10", revenda: null, revendasNoRaio: [], representante: null, segmentoSugerido: "Máquinas" }), acess: false, podeGravar: false, opcoes });
            expect(dione.aplicar.map(x => x.campo + "=" + x.para)).toEqual(["perfil_pci=PCI 10"]);
        });
        test("representante real diferente: troca só em venda desde 03/12, antes é proposta; acessório, 12A e confiança média não mexem", () => {
            require("./influenciadores")._definirCadastro(["Victor VLM", "Fulano Qualquer", "Weberson"]);   // cadastro de representantes do Portal carregado
            const base = { pci: "PCI 6", revenda: "Ultra Maquinas São Paulo 0002", representante: "Fulano Qualquer", segmento: "Laser" };
            expect(C.planejarRevisaoVenda({ base, analise: analise(), acess: false, podeGravar: true, opcoes }).aplicar.map(x => x.campo)).toEqual(["representante"]);
            expect(C.planejarRevisaoVenda({ base, analise: analise(), acess: false, podeGravar: false, opcoes }).propor.map(x => x.campo)).toEqual(["representante"]);
            expect(C.planejarRevisaoVenda({ base, analise: analise(), acess: true, podeGravar: true, opcoes })).toEqual({ aplicar: [], propor: [], avisos: [] });
            expect(C.planejarRevisaoVenda({ base: { ...base, pci: "PCI 12A", revenda: "Sem revenda" }, analise: analise(), acess: false, podeGravar: true, opcoes }).aplicar).toEqual([]);
            expect(C.planejarRevisaoVenda({ base: { ...base, revenda: "Sem revenda" }, analise: analise({ confianca: "media" }), acess: false, podeGravar: true, opcoes }).aplicar).toEqual([]);
            require("./influenciadores")._definirCadastro(null);
        });
        test("ehPlaceholder", () => { for (const v of ["", null, "0", "Sem revenda", "Sem representante", "Não se aplica", "não informado"]) expect(C.ehPlaceholder(v)).toBe(true); for (const v of ["PCI 6", "Victor VLM", "Laser"]) expect(C.ehPlaceholder(v)).toBe(false); });
    });
    describe("correção pela nota do ZEN (18/12/2026)", () => {
        const vivo = campos => ({ fields: Object.entries(campos).map(([k, value]) => ({ field: { id: k }, value })) });
        const opcoes = { maquina: ["Laser LQ1250", "Hardmig 325 Flex", "Alutig 320", "Outro"] };
        test("valor: até 1% e uma nota, confere ao vivo; mais de uma nota, valor mudado ou >1% não mexe", () => {
            const det = { esperado: 10341.59, valorCard: 10341, nota: 152986, diferenca: 0.59 };
            expect(C.planejarCorrecaoPelaNota({ checagem: "venda_valor_exato", det, vivo: vivo({ valor_total: "10.341,00" }) })).toMatchObject({ campo: "valor_total", para: "10.341,59" });
            expect(C.planejarCorrecaoPelaNota({ checagem: "venda_valor_exato", det, vivo: vivo({ valor_total: "10.500,00" }) })).toBeNull();
            expect(C.planejarCorrecaoPelaNota({ checagem: "venda_valor_exato", det: { ...det, nota: "1 + 2" }, vivo: vivo({ valor_total: "10.341,00" }) })).toBeNull();
            expect(C.planejarCorrecaoPelaNota({ checagem: "venda_valor_exato", det: { ...det, esperado: 12000 }, vivo: vivo({ valor_total: "10.341,00" }) })).toBeNull();
        });
        test("classe: troca pela da nota só se o card ainda está como o alerta viu", () => {
            const det = { classeCard: "Classe 6", classeNota: 1, origem: "LQ1250 R$ 39.712,24, SP" };
            expect(C.planejarCorrecaoPelaNota({ checagem: "classe_x_nota", det, vivo: vivo({ classe_de_pre_o: "Classe 6" }) })).toMatchObject({ campo: "classe_de_pre_o", para: "Classe 1" });
            expect(C.planejarCorrecaoPelaNota({ checagem: "classe_x_nota", det, vivo: vivo({ classe_de_pre_o: "Classe 3" }) })).toBeNull();
        });
        test("máquina: 'Outro' vira a opção do item da NF; item sem opção (tocha) não muda", () => {
            const det = { maquinaCard: '["Outro"]', nota: 136940, itens: ["Cabo de solda 50mm CCA", "ALUTIG320ACDC Tig 320A pulsado 380V Boxer"] };
            expect(C.planejarCorrecaoPelaNota({ checagem: "venda_produto_zen", det, vivo: vivo({ m_quina_de_interesse: '["Outro"]' }), opcoes })).toMatchObject({ campo: "m_quina_de_interesse", para: ["Alutig 320"] });
            expect(C.planejarCorrecaoPelaNota({ checagem: "venda_produto_zen", det: { ...det, itens: ["BX501W Tocha Mig-Mag Refrigerada 500Amp 5m Boxer"] }, vivo: vivo({ m_quina_de_interesse: '["Outro"]' }), opcoes })).toBeNull();
            expect(C.planejarCorrecaoPelaNota({ checagem: "venda_produto_zen", det: { ...det, maquinaCard: '["Laser LQ1250"]' }, vivo: vivo({ m_quina_de_interesse: '["Laser LQ1250"]' }), opcoes })).toMatchObject({ antes: "Laser LQ1250", para: ["Alutig 320"] });   // nota de valor igual vendeu outra máquina: troca (André, 18/12)
            const VR = require("./vendasRevenda.service");
            expect(VR.maquinaOutroEhCerta('["Outro"]', [{ descricao: "BX501W Tocha Mig-Mag" }], opcoes.maquina)).toBe(true);
            expect(VR.maquinaOutroEhCerta('["Outro"]', [{ descricao: "ALUTIG320ACDC Tig" }], opcoes.maquina)).toBe(false);
        });
    });
    test("modo simulação: não grava nada", async () => {
        const d = deps();
        await C.verificarVendidos([vend("Novo", { cnpj: "", perfil_pci: "PCI 5", valor_total: "1,00", data_de_fechamento: "03/12/2026", notas: "cnpj 11.222.333/0001-81" })], d, { aplicar: false });
        expect(d.updateCardField).not.toHaveBeenCalled();
    });
    test("valorDosProdutos só aceita uma linha 1x", () => {
        expect(C.valorDosProdutos("1x LQ 1550 — R$ 56.500,00")).toBe("56.500,00");
        expect(C.valorDosProdutos("2x LQ — R$ 10,00")).toBeNull();
        expect(C.valorDosProdutos("1x A — R$ 1,00\n1x B — R$ 2,00")).toBeNull();
    });
});

describe("planejarPci com confiança média quando o PCI atual é de outro produto (03/12/2026)", () => {
    const an = (conf, produto, cod = 6) => ({ origem: { origem: "boxer" }, produto: { produto }, resultado: { estado: "definido", confianca: conf, codigo: cod } });
    test("PCI de robô num lead de laser (confiança média): corrige", () => {
        expect(C.planejarPci({ pciCard: "PCI 1", analise: an("media", "laser") })).toEqual({ de: "PCI 1", para: "PCI 6", codigo: 6 });
    });
    test("confiança média com PCI do mesmo produto, ou PCI vazio: não mexe", () => {
        expect(C.planejarPci({ pciCard: "PCI 5", analise: an("media", "laser") })).toBeNull();
        expect(C.planejarPci({ pciCard: "", analise: an("media", "laser") })).toBeNull();
    });
    test("confiança baixa nunca corrige", () => {
        expect(C.planejarPci({ pciCard: "PCI 1", analise: an("baixa", "laser") })).toBeNull();
    });
});

describe("coerência de revenda e representante com o Motor (09/12/2026)", () => {
    const an = (extra = {}, origem = "boxer", conf = "alta") => ({ origem: { origem }, resultado: { estado: "definido", confianca: conf, revenda: { nome: "Suprimig", km: 12 }, revendasNoRaio: [{ nome: "Suprimig", km: 12 }], representante: "Caio P Mancini", ...extra } });
    const opcoes = { revenda: ["Sem revenda", "Suprimig"], representante: ["Sem representante", "Caio P Mancini"] };
    test("'Sem revenda' com revenda no raio e 'Sem representante' com cobertura: corrige os dois", () => {
        const r = C.planejarRevendaRep({ revenda: "Sem revenda", representante: "Sem representante", analise: an(), opcoes });
        expect(r.plano.map(x => [x.campo, x.para])).toEqual([["revenda_loja", "Suprimig"], ["representante", "Caio P Mancini"]]);
    });
    test("Sem revenda e sem revenda no raio / Sem representante e sem cobertura: coerente, nada a fazer", () => {
        const r = C.planejarRevendaRep({ revenda: "Sem revenda", representante: "Sem representante", analise: an({ revenda: null, revendasNoRaio: [], representante: null }), opcoes });
        expect(r).toEqual({ plano: [], avisos: [] });
    });
    test("revenda e representante reais diferentes do Motor: revenda só avisa; representante vira troca", () => {
        require("./influenciadores")._definirCadastro(["Fulano"]);   // representante BMax: a diferença com a cobertura é avisada
        const r = C.planejarRevendaRep({ revenda: "Outra", representante: "Fulano", analise: an(), opcoes });
        expect(r.plano).toEqual([expect.objectContaining({ campo: "representante", de: "Fulano", troca: true })]); expect(r.avisos).toHaveLength(1);   // 14/12/2026: o representante é corrigido (venda nova); a revenda segue só como aviso
        require("./influenciadores")._definirCadastro(["Outro BMax"]);   // representante de fora do BMax: mantido, sem aviso
        expect(C.planejarRevendaRep({ revenda: "Outra", representante: "Fulano", analise: an(), opcoes }).avisos).toHaveLength(1);
        require("./influenciadores")._definirCadastro(null);
    });
    test("confiança média, lead de revenda ou item acessório: não julga", () => {
        expect(C.planejarRevendaRep({ revenda: "Sem revenda", representante: "Sem representante", analise: an({}, "boxer", "media"), opcoes })).toEqual({ plano: [], avisos: [] });
        expect(C.planejarRevendaRep({ revenda: "Sem revenda", representante: "x", analise: an({}, "revenda"), opcoes }).plano).toEqual([]);
        expect(C.planejarRevendaRep({ revenda: "Sem revenda", representante: "x", analise: { ...an(), catalogo: { tipo: "acessorio" } }, opcoes }).plano).toEqual([]);
    });
});

describe("rodízio dos casos por rodada (09/12/2026)", () => {
    test("até o limite não gira; acima, avança `max` por janela de 6 h e dá a volta sem deixar ninguém para trás", () => {
        expect(C.rodizioInicio(10, 15, 0)).toBe(0);
        const seis = 6 * 3600 * 1000, n = 40, max = 15, vistos = new Set();
        for (let i = 0; i < 3; i++) { const ini = C.rodizioInicio(n, max, i * seis); C.girar([...Array(n).keys()], ini).slice(0, max).forEach(x => vistos.add(x)); }
        expect(vistos.size).toBe(n);
    });
});

describe("consumível/acessório em card aberto e aviso de venda (09/12/2026)", () => {
    const aberto = (pci, maq) => ({ id: "9", title: "Lead", created_at: new Date().toISOString(), current_phase: { name: "Negociação" }, fields: [["perfil_pci", pci], ["segmento_de_produto", "Máquinas"], ["m_quina_de_interesse", JSON.stringify([maq])], ["data_de_cria_o_rd", "01/12/2026"]].map(([id, value]) => ({ field: { id }, value })) });
    const mk = () => ({ pipefyFetch: async () => ({ card: { fields: [{ field: { id: "perfil_pci" }, value: "PCI 12A" }, { field: { id: "segmento_de_produto" }, value: "Máquinas" }] } }), updateCardField: jest.fn(), createComment: jest.fn() });
    test("consumível em PCI 12A volta para Sem PCI + Não se aplica", async () => {
        const d = mk();
        const r = await C.verificarAcessoriosAbertos([aberto("PCI 12A", "Consumíveis")], d, { aplicar: true });
        expect(r.corrigidos).toBe(1);
        expect(d.updateCardField).toHaveBeenCalledWith("9", "perfil_pci", "Sem PCI");
        expect(d.updateCardField).toHaveBeenCalledWith("9", "segmento_de_produto", "Não se aplica");
    });
    test("máquina de verdade em PCI 12A não é tocada", async () => {
        const d = mk();
        const r = await C.verificarAcessoriosAbertos([aberto("PCI 12A", "Hardmig 325 Flex")], d, { aplicar: true });
        expect(r.corrigidos).toBe(0); expect(d.updateCardField).not.toHaveBeenCalled();
    });
});

describe("planejarDuplicidadeCnpj (14/12/2026)", () => {
    const raw = (id, cnpj, fase, labels = ["RD: Indústria"], extra = {}) => ({ id, title: "T" + id, created_at: `2026-12-0${id}T10:00:00Z`, current_phase: { name: fase }, labels: labels.map(name => ({ name })),
        fields: [{ field: { id: "cnpj" }, value: cnpj }, { field: { id: "revenda_loja" }, value: extra.revenda || "" }, { field: { id: "perfil_pci" }, value: extra.pci || "" }] });
    test("dois cards abertos de venda com o mesmo CNPJ geram um alerta apontando o mais antigo", () => {
        const r = C.planejarDuplicidadeCnpj([raw("1", "57.494.031/0001-63", "Negociação", ["RD: Indústria"], { revenda: "Aldesoldas", pci: "PCI 12A" }), raw("2", "57494031000163", "Em contato")]);
        expect(r).toHaveLength(1); expect(r[0].card).toBe("1"); expect(r[0].tipo).toBe("cnpj_duplicado"); expect(r[0].motivo).toMatch(/2 cards abertos/);
    });
    test("lead de revenda, card fechado e CNPJ único ficam de fora", () => {
        expect(C.planejarDuplicidadeCnpj([raw("1", "57494031000163", "Lead", ["RD: Revenda"]), raw("2", "57494031000163", "Lead", ["RD: Revenda"])])).toEqual([]);
        expect(C.planejarDuplicidadeCnpj([raw("1", "57494031000163", "Venda Efetiva"), raw("2", "57494031000163", "Lead")])).toEqual([]);
        expect(C.planejarDuplicidadeCnpj([raw("1", "57494031000163", "Lead"), raw("2", "11111111000191", "Lead")])).toEqual([]);
    });
});

describe("planejarEspelhoCep (14/12/2026)", () => {
    const raw = (cep, emp) => ({ fields: [{ field: { id: "cep" }, value: cep }, { field: { id: "cep_da_empresa" }, value: emp }] });
    test("CEP preenchido e CEP da empresa vazio: copia com hífen", () => {
        expect(C.planejarEspelhoCep(raw("13874673", ""))).toMatchObject({ campo: "cep_da_empresa", para: "13874-673" });
    });
    test("campo número que perdeu o zero da frente (7 dígitos) volta com 8", () => {
        expect(C.planejarEspelhoCep(raw("9426900", ""))).toMatchObject({ campo: "cep_da_empresa", para: "09426-900" });
    });
    test("só o CEP da empresa preenchido: copia os dígitos para o CEP", () => {
        expect(C.planejarEspelhoCep(raw("", "09.426-900"))).toMatchObject({ campo: "cep", para: "09426900" });
    });
    test("os dois preenchidos, os dois vazios ou valor inválido: nada a fazer", () => {
        expect(C.planejarEspelhoCep(raw("13874673", "13874-673"))).toBeNull();
        expect(C.planejarEspelhoCep(raw("", ""))).toBeNull();
        expect(C.planejarEspelhoCep(raw("123", ""))).toBeNull();
    });
});

describe("Sem PCI pelo segmento e troca de representante (14/12/2026)", () => {
    const raw = (fase, pci, seg, criado = "2026-11-18T10:00:00Z") => ({ id: "9", created_at: criado, current_phase: { name: fase }, fields: [{ field: { id: "perfil_pci" }, value: pci }, { field: { id: "segmento_de_produto" }, value: seg }] });
    test("card aberto com segmento Não se aplica e PCI vazio vira Sem PCI", () => {
        expect(C.planejarSemPciPorSegmento(raw("Negociação", "", "Não se aplica"))).toMatchObject({ campo: "perfil_pci", para: "Sem PCI" });
    });
    test("PCI preenchido, outro segmento ou card fechado: nada a fazer", () => {
        expect(C.planejarSemPciPorSegmento(raw("Negociação", "PCI 5", "Não se aplica"))).toBeNull();
        expect(C.planejarSemPciPorSegmento(raw("Negociação", "", "Laser"))).toBeNull();
        expect(C.planejarSemPciPorSegmento(raw("Venda Efetiva", "", "Não se aplica"))).toBeNull();
    });
    test("representante diferente da cobertura vira item de troca (não é mais só aviso)", () => {
        require("./influenciadores")._definirCadastro(["Lucas do Vale", "Victor VLM"]);
        const an = { origem: { origem: "boxer" }, resultado: { estado: "definido", confianca: "alta", revenda: null, revendasNoRaio: [], representante: "Victor VLM" } };
        const pl = C.planejarRevendaRep({ revenda: "Sem revenda", representante: "Lucas do Vale", analise: an, opcoes: { representante: ["Victor VLM", "Patrick"], revenda: [] } });
        expect(pl.plano).toEqual([expect.objectContaining({ campo: "representante", de: "Lucas do Vale", para: "Victor VLM", troca: true })]);
    });
});

describe("segmentoPelaAnalise (14/12/2026)", () => {
    const an = seg => ({ resultado: { segmentoSugerido: seg } });
    test("devolve a opção do Pipefy que casa com o segmento do Motor", () => {
        expect(C.segmentoPelaAnalise(an("Máquinas"), ["Máquinas", "Laser", "Robo", "Não se aplica"])).toBe("Máquinas");
        expect(C.segmentoPelaAnalise(an("Robo"), ["Máquinas", "Laser", "Robo"])).toBe("Robo");
    });
    test("sem sugestão do Motor ou sem a opção no Pipefy: null", () => {
        expect(C.segmentoPelaAnalise(an(null), ["Máquinas"])).toBeNull();
        expect(C.segmentoPelaAnalise(an("Laser"), ["Máquinas"])).toBeNull();
        expect(C.segmentoPelaAnalise(null, ["Máquinas"])).toBeNull();
    });
});

describe("produtoProvavelPelaAnalise (17/12/2026)", () => {
    const Catalogo = require("./catalogoProdutos.service");
    const OPCOES = ["Máquinas", "Laser", "Robo", "Não se aplica"];
    const an = (seg, confianca, { fraca = false, catalogoModelo = null, tipoProduto = "x" } = {}) => ({
        resultado: { segmentoSugerido: seg },
        produto: seg ? { produto: tipoProduto, confianca, fraca } : null,
        catalogo: catalogoModelo ? { modelo: catalogoModelo } : null,
    });
    afterEach(() => jest.restoreAllMocks());

    test("confiança alta e modelo exato batendo no texto: devolve o modelo da Tabela de Preços", async () => {
        jest.spyOn(Catalogo, "encontrarModeloExato").mockImplementation(async t => (t === "ALUTIG350" ? "ALUTIG 350 AC/DC" : null));
        const r = await C.produtoProvavelPelaAnalise(an("Máquinas", "alta"), ["ALUTIG350"], OPCOES);
        expect(r).toBe("ALUTIG 350 AC/DC");
    });

    test("confiança alta sem modelo no texto, mas resolvido na Máquina de interesse (catálogo): devolve esse modelo", async () => {
        jest.spyOn(Catalogo, "encontrarModeloExato").mockResolvedValue(null);
        const r = await C.produtoProvavelPelaAnalise(an("Laser", "alta", { catalogoModelo: "Laser LQ1550" }), [], OPCOES);
        expect(r).toBe("Laser LQ1550");
    });

    test("confiança alta mas nenhum modelo exato identificável: cai pro segmento", async () => {
        jest.spyOn(Catalogo, "encontrarModeloExato").mockResolvedValue(null);
        const r = await C.produtoProvavelPelaAnalise(an("Robo", "alta"), ["XYZ"], OPCOES);
        expect(r).toBe("Robo");
    });

    test("confiança média ou fraca: nem tenta achar modelo exato, vai direto pro segmento", async () => {
        const spy = jest.spyOn(Catalogo, "encontrarModeloExato").mockResolvedValue("NÃO DEVERIA SER USADO");
        expect(await C.produtoProvavelPelaAnalise(an("Máquinas", "media"), ["ALUTIG350"], OPCOES)).toBe("Máquinas");
        expect(await C.produtoProvavelPelaAnalise(an("Máquinas", "alta", { fraca: true }), ["ALUTIG350"], OPCOES)).toBe("Máquinas");
        expect(spy).not.toHaveBeenCalled();
    });

    test("sem produto nenhum identificado pelo Motor: null", async () => {
        expect(await C.produtoProvavelPelaAnalise(an(null, null), [], OPCOES)).toBeNull();
        expect(await C.produtoProvavelPelaAnalise(null, [], OPCOES)).toBeNull();
    });

    test("segmento sugerido não bate com nenhuma opção do Pipefy: null (não força um valor fora da lista)", async () => {
        jest.spyOn(Catalogo, "encontrarModeloExato").mockResolvedValue(null);
        const r = await C.produtoProvavelPelaAnalise(an("Laser", "media"), [], ["Máquinas"]);
        expect(r).toBeNull();
    });

    describe("processo de solda sem modelo exato (17/12/2026, achado real card 1490303625)", () => {
        test("confiança alta, tipo máquina, sem modelo mas um único processo citado: segmento + processo", async () => {
            jest.spyOn(Catalogo, "encontrarModeloExato").mockResolvedValue(null);
            const r = await C.produtoProvavelPelaAnalise(an("Máquinas", "alta", { tipoProduto: "maquina" }), [], OPCOES, ["MIG"]);
            expect(r).toBe("Máquinas (MIG)");
        });
        test("mais de um processo citado (ambíguo): não adivinha, cai pro segmento puro", async () => {
            jest.spyOn(Catalogo, "encontrarModeloExato").mockResolvedValue(null);
            const r = await C.produtoProvavelPelaAnalise(an("Máquinas", "alta", { tipoProduto: "maquina" }), [], OPCOES, ["MIG", "TIG"]);
            expect(r).toBe("Máquinas");
        });
        test("tipo laser/robô não ganha o processo (subdivisão só existe pra máquina)", async () => {
            jest.spyOn(Catalogo, "encontrarModeloExato").mockResolvedValue(null);
            const r = await C.produtoProvavelPelaAnalise(an("Laser", "alta", { tipoProduto: "laser" }), [], OPCOES, ["MIG"]);
            expect(r).toBe("Laser");
        });
        test("modelo exato encontrado tem prioridade sobre o processo", async () => {
            jest.spyOn(Catalogo, "encontrarModeloExato").mockImplementation(async t => (t === "ALUTIG200" ? "ALUTIG 200 AC/DC" : null));
            const r = await C.produtoProvavelPelaAnalise(an("Máquinas", "alta", { tipoProduto: "maquina" }), ["ALUTIG200"], OPCOES, ["MIG"]);
            expect(r).toBe("ALUTIG 200 AC/DC");
        });
    });
});
describe("máquina pela NF em qualquer opção (18/12/2026)", () => {
    const vivo = campos => ({ fields: Object.entries(campos).map(([k, value]) => ({ field: { id: k }, value })) });
    const opcoes = { maquina: ["Laser LQ1550", "Migflex 160", "Consumíveis", "Banco de carga", "Outro"], segmento: ["Máquinas", "Laser", "Robo", "Não se aplica"] };
    test("ALBERFLEX: card 'Laser LQ1550', nota de óculos (acessório) -> Consumíveis + segmento Não se aplica", () => {
        const det = { maquinaCard: '["Laser LQ1550"]', nota: 149405, itens: ["Óculos de proteção para laser"], tipos: ["acessorio"] };
        expect(C.planejarCorrecaoPelaNota({ checagem: "venda_produto_zen", det, vivo: vivo({ m_quina_de_interesse: '["Laser LQ1550"]', segmento_de_produto: "Laser" }), opcoes }))
            .toMatchObject({ campo: "m_quina_de_interesse", para: ["Consumíveis"], extras: [{ campo: "segmento_de_produto", para: "Não se aplica" }] });
    });
    test("card que já bate com parte da nota não é trocado; Outro com item de máquina vira a opção", () => {
        const det = { maquinaCard: '["Migflex 160"]', nota: 1, itens: ["MIGFLEX160BV - Migflex 160", "Tocha"], tipos: [null, "acessorio"] };
        expect(C.planejarCorrecaoPelaNota({ checagem: "venda_produto_zen", det, vivo: vivo({ m_quina_de_interesse: '["Migflex 160"]' }), opcoes })).toBeNull();
        expect(C.planejarCorrecaoPelaNota({ checagem: "venda_produto_zen", det: { ...det, maquinaCard: '["Outro"]' }, vivo: vivo({ m_quina_de_interesse: '["Outro"]', segmento_de_produto: "Máquinas" }), opcoes }))
            .toMatchObject({ para: ["Migflex 160", "Consumíveis"] });
    });
    test("máquina do card sem nada em comum mas com item da nota sem opção na lista: não mexe", () => {
        const det = { maquinaCard: '["Laser LQ1550"]', nota: 2, itens: ["Equipamento X desconhecido", "Óculos"], tipos: [null, "acessorio"] };
        expect(C.planejarCorrecaoPelaNota({ checagem: "venda_produto_zen", det, vivo: vivo({ m_quina_de_interesse: '["Laser LQ1550"]' }), opcoes })).toBeNull();
    });
});

describe("Sem PCI => Sem revenda + Sem representante (21/12/2026)", () => {
    const Catalogo = require("./catalogoProdutos.service");
    afterEach(() => jest.restoreAllMocks());
    const opcs = { pipe: { start_form_fields: [{ id: "revenda_loja", options: ["Sem revenda", "Luitex Mogi Guaçu"] }, { id: "representante", options: ["Sem representante", "Victor VLM"] }, { id: "segmento_de_produto", options: ["Máquinas", "Não se aplica"] }, { id: "m_quina_de_interesse", options: ["Consumíveis", "Outro"] }] } };
    const card = campos => ({ id: "55", title: "CASON", updated_at: new Date().toISOString(), current_phase: { name: "Venda Efetiva" }, fields: Object.entries(campos).map(([id, value]) => ({ field: { id }, value })) });
    const base = { cep: "13803010", cnpj: "10995308000178", perfil_pci: "Sem PCI", valor_total: "6.652,00", data_de_fechamento: "10/12/2026", data_de_cria_o_rd: "05/12/2026", classe_de_pre_o: "Classe 6", respons_vel: "Carlos", m_quina_de_interesse: '["Consumíveis"]', segmento_de_produto: "Não se aplica", revenda_loja: "Luitex Mogi Guaçu", representante: "Victor VLM" };
    const dd = (vivo) => ({ papeis: new Map(), comentarios: async () => [], contextoMotor: async () => ({}), motor: {}, pipefyFetch: jest.fn(async q => (String(q).includes("start_form_fields") ? opcs : { card: { fields: Object.entries(vivo).map(([id, value]) => ({ field: { id }, value })), phases_history: [] } })), updateCardField: jest.fn(), createComment: jest.fn() });
    test("consumível com Sem PCI e revenda/representante preenchidos: vira Sem revenda + Sem representante, com comentário", async () => {
        jest.spyOn(Catalogo, "classificarMaquina").mockResolvedValue({ tipo: "consumivel", item: "Chave para troca de consumíveis linha M", fonte: "tabela_de_precos" });
        const d = dd(base);
        await C.verificarVendidos([card(base)], d, { aplicar: true });
        expect(d.updateCardField).toHaveBeenCalledWith("55", "revenda_loja", "Sem revenda");
        expect(d.updateCardField).toHaveBeenCalledWith("55", "representante", "Sem representante");
        expect(d.createComment).toHaveBeenCalledWith("55", expect.stringContaining('"Sem PCI"'));
    });
    test("PCI já foi trocado entre a leitura e a gravação (card vivo não está mais Sem PCI): não grava nada", async () => {
        jest.spyOn(Catalogo, "classificarMaquina").mockResolvedValue({ tipo: "consumivel", item: "x", fonte: "tabela_de_precos" });
        const d = dd({ ...base, perfil_pci: "PCI 10" });
        await C.verificarVendidos([card(base)], d, { aplicar: true });
        expect(d.updateCardField).not.toHaveBeenCalledWith("55", "revenda_loja", expect.anything());
        expect(d.updateCardField).not.toHaveBeenCalledWith("55", "representante", expect.anything());
    });
    test("simulação não grava", async () => {
        jest.spyOn(Catalogo, "classificarMaquina").mockResolvedValue({ tipo: "consumivel", item: "x", fonte: "tabela_de_precos" });
        const d = dd(base);
        await C.verificarVendidos([card(base)], d, { aplicar: false });
        expect(d.updateCardField).not.toHaveBeenCalled();
    });
});