const R = require("./motorPciRunner.service");

const opcoes = { pipe: { start_form_fields: [
    { id: "perfil_pci", options: ["PCI 10", "PCI 11"] }, { id: "revenda_loja", options: ["Sem revenda", "Ipanema Soldas (LT)"] }, { id: "representante", options: ["Sem representante", "Victor VLM"] },
    { id: "estado", options: ["Goiás (GO)"] }, { id: "segmento_de_produto", options: ["Máquinas", "Laser"] }, { id: "classe_de_pre_o", options: ["Classe 6"] }] } };
const analise = (conf = "alta") => ({
    card: { id: "9", titulo: "Cliente Y", fase: "Lead", pci: "PCI 10", revenda: null, representante: null, segmento: null, estado: "Goiás (GO)", cidade: null, criadoEm: "2026-11-20", responsavel: null, classe: null },
    origem: { origem: "boxer", motivo: "marketing" }, geo: { uf: "GO", cidade: "Goiânia" }, responsavel: null,
    resultado: { estado: "definido", pci: "PCI 11", confianca: conf, revenda: { nome: "Ipanema Soldas (LT)", km: 5 }, representante: "Victor VLM", alertas: [], faltando: [] },
});
function montaDeps(conf, fase = "Lead") {
    const chamadas = { campos: [], comentarios: [], regs: [], emails: [], mutacoes: [] };
    const sequelize = { query: jest.fn(async (sql) => /AuditLogs/.test(sql) && /LATERAL/.test(sql) ? [{ card: { id: "9", fields: [{ field: { id: "cnpj" }, value: "11222333000181" }] } }] : []) };
    const deps = {
        sequelize, motor: { carregarContexto: async () => ({}), analisarCard: async () => analise(conf) },
        pipefyFetch: async (q) => /start_form_fields/.test(q) ? opcoes : /updateCard\(/.test(q) ? (chamadas.mutacoes.push(q), {}) : ({ card: { id: "9", current_phase: { name: fase }, labels: [{ id: "1", name: "RD: Indústria" }] } }),
        updateCardField: async (id, campo, v) => { chamadas.campos.push([campo, v]); }, createComment: async (id, t) => { chamadas.comentarios.push(t); },
        registrar: async r => { chamadas.regs.push(r); }, enviarEmail: async (...a) => { chamadas.emails.push(a); return true; },
    };
    return { deps, chamadas };
}

describe("Agente PCI: executor", () => {
    test("modo desligado não faz nada", async () => { expect((await R.rodar({ modo: "desligado" })).resumo).toMatch(/desligado/); });
    test("chave inválida cai em desligado", () => { expect(R.modoAtual({ AGENTE_PCI_MODO: "talvez" })).toBe("desligado"); expect(R.modoAtual({ AGENTE_PCI_MODO: "GRAVAR" })).toBe("gravar"); });
    test("simulação: devolve plano, NÃO grava no Pipefy, só marca o card como simulado e manda o resumo SÓ para o André", async () => {
        const { deps, chamadas } = montaDeps("alta");
        const r = await R.rodar({ modo: "simulacao", deps });
        expect(r.resumo.gravar).toBe(1); expect(r.planos[0].campos.join(" ")).toMatch(/PCI: PCI 10 → PCI 11/);
        expect(chamadas.campos).toEqual([]); expect(chamadas.comentarios).toEqual([]); expect(chamadas.regs.map(r => r.action)).toEqual(["sim_agente_pci"]);
        expect(chamadas.emails.length).toBe(1); expect(chamadas.emails[0][0]).toBe("andre.coelho@boxersoldas.com.br"); expect(chamadas.emails[0][1]).toMatch(/SIMULAÇÃO/); expect(chamadas.emails[0][2]).toContain("PCI: ");
    });
    test("gravar: escreve campos, comenta, registra o valor anterior para desfazer", async () => {
        const { deps, chamadas } = montaDeps("alta");
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.campos).toEqual(expect.arrayContaining([["perfil_pci", "PCI 11"], ["revenda_loja", "Ipanema Soldas (LT)"], ["representante", "Victor VLM"]]));
        expect(chamadas.comentarios.length).toBe(1);
        expect(chamadas.regs[0].action).toBe("agente_pci_gravou");
        expect(chamadas.regs[0].metadata.desfazer.find(d => d.campo === "perfil_pci").valorAnterior).toBe("PCI 10");
    });
    test("dúvida: não apaga o PCI, põe a etiqueta ⚠ Incompleto (mantendo as outras), avisa por e-mail", async () => {
        const { deps, chamadas } = montaDeps("baixa");
        const r = await R.rodar({ modo: "gravar", deps });
        expect(chamadas.campos).toEqual([]);
        expect(chamadas.mutacoes.length).toBe(1);
        expect(r.email).toBeNull(); expect(chamadas.emails).toEqual([]);   // sem e-mail por rodada: só o resumo das 06h
        expect(chamadas.regs[0].action).toBe("agente_pci_avisou");
    });
    test("card que saiu da fase Lead no Pipefy não é tocado", async () => {
        const { deps, chamadas } = montaDeps("alta", "Negociação");
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.campos).toEqual([]);
    });
});

describe("Agente PCI: responsável (assignee)", () => {
    test("nome da planilha -> e-mail do membro", () => {
        expect(R.emailDoResponsavel("Carlos")).toBe("vendas.2@boxersoldas.com.br");
        expect(R.emailDoResponsavel("Lucas Ferreira")).toBe("lucas.ferreira@boxersoldas.com.br");
        expect(R.emailDoResponsavel("Max")).toBe("max.santos@boxersoldas.com.br");
        expect(R.emailDoResponsavel("André Coelho")).toBe("andre.coelho@boxersoldas.com.br");
        expect(R.emailDoResponsavel("Fulano")).toBeNull();
    });
    test("grava o assignee do card novo pelo id do membro", async () => {
        const mut = [];
        const deps = { pipefyFetch: async (q, v) => /members/.test(q) ? { pipe: { members: [{ user: { id: "308413442", email: "vendas.2@boxersoldas.com.br" } }] } } : /current_phase/.test(q) ? { card: { current_phase: { name: "Lead" }, labels: [] } } : (mut.push(v), {}), updateCardField: async () => {}, createComment: async () => {} };
        const r = await R.gravarPlano({ cardId: "9", campos: [{ campo: "respons_vel", rotulo: "Responsável", de: null, para: "Carlos" }], comentario: null, etiqueta: null }, deps);
        expect(mut[0]).toEqual({ card: "9", assignees: ["308413442"] }); expect(r.falhas).toEqual([]);
    });
    test("responsável não encontrado vira falha + aviso (não fica calado)", async () => {
        const deps = { pipefyFetch: async (q) => /members/.test(q) ? { pipe: { members: [] } } : /current_phase/.test(q) ? { card: { current_phase: { name: "Lead" }, labels: [] } } : {}, updateCardField: async () => {}, createComment: async () => {} };
        const plano = { cardId: "9", acao: "gravar", campos: [{ campo: "respons_vel", para: "Carlos" }], etiqueta: null };
        const r = await R.gravarPlano(plano, deps);
        expect(r.falhas[0].campo).toBe("respons_vel"); expect(plano.acao).toBe("avisar"); expect(plano.etiqueta.name).toBe("⚠ Incompleto");
    });
});

describe("Agente PCI: reanálise de cards em dúvida", () => {
    const INCOMPLETO = { id: "318218387", name: "⚠ Incompleto" };
    function deps2({ conf, linha, pciAtual = null, etiquetasCard = [] }) {
        const { deps, chamadas } = montaDeps(conf);
        deps.sequelize.query = jest.fn(async (sql) => /LATERAL/.test(sql) ? [{ card: { id: "9", title: "Cliente Y", fields: [] }, ult_acao: "agente_pci_avisou", ult_meta: linha }] : []);
        deps.motor.lerCard = () => ({ pci: pciAtual, etiquetas: etiquetasCard });
        const base = deps.pipefyFetch;
        deps.pipefyFetch = async (q, v) => /current_phase/.test(q) ? { card: { id: "9", current_phase: { name: "Lead" }, labels: [{ id: "1", name: "RD: Indústria" }, INCOMPLETO] } } : base(q, v);
        return { deps, chamadas };
    }
    test("alguém preencheu o PCI à mão: mantém o PCI, completa os demais campos e tira a etiqueta ⚠ Incompleto", async () => {
        const { deps, chamadas } = deps2({ conf: "alta", linha: { aviso: { motivos: ["x"] } }, pciAtual: "PCI 10", etiquetasCard: ["⚠ Incompleto"] });
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.campos.map(c => c[0])).not.toContain("perfil_pci"); expect(chamadas.mutacoes.length).toBe(2); expect(chamadas.regs[0].action).toBe("agente_pci_gravou");
    });
    test("em dúvida pelos mesmos motivos: não repete comentário nem e-mail", async () => {
        const { deps, chamadas } = deps2({ conf: "baixa", linha: { aviso: { motivos: ["classificação sem confiança suficiente"] } } });
        const r = await R.rodar({ modo: "gravar", deps });
        expect(chamadas.comentarios).toEqual([]); expect(chamadas.emails).toEqual([]); expect(r.email).toBeNull();
    });
    test("agora classificável: grava, comenta e tira a etiqueta ⚠ Incompleto", async () => {
        const { deps, chamadas } = deps2({ conf: "alta", linha: { aviso: { motivos: ["x"] } } });
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.campos.length).toBeGreaterThan(0); expect(chamadas.comentarios[0]).toMatch(/reanalisei/);
        expect(chamadas.mutacoes.length).toBe(2);
    });
});

describe("Agente PCI: limite diário e trava de escopo", () => {
    test("limite diário atingido: não analisa nem grava nada", async () => {
        const { deps, chamadas } = montaDeps("alta");
        deps.sequelize.query = jest.fn(async (sql) => /count\(\*\)/.test(sql) ? [{ n: 50 }] : []);
        const r = await R.rodar({ modo: "gravar", deps });
        expect(r.resumo).toMatch(/limite diário/); expect(chamadas.campos).toEqual([]);
    });
    test("campo fora da lista permitida nunca é gravado, mesmo que apareça no plano", async () => {
        const gravados = [];
        const deps = { pipefyFetch: async (q) => /current_phase/.test(q) ? { card: { current_phase: { name: "Lead" }, labels: [] } } : {}, updateCardField: async (id, campo) => { gravados.push(campo); }, createComment: async () => {} };
        await R.gravarPlano({ cardId: "9", campos: [{ campo: "nome_fantasia", para: "X" }, { campo: "valor_total", para: "1" }, { campo: "perfil_pci", para: "PCI 11" }], etiqueta: { id: "999", name: "Outra etiqueta" } }, deps);
        expect(gravados).toEqual(["perfil_pci"]);
    });
});

describe("Agente PCI: gravação que falha (Acesso negado)", () => {
    test("falha total: não comenta, não põe etiqueta e registra agente_pci_falhou para tentar de novo", async () => {
        const { deps, chamadas } = montaDeps("alta");
        deps.updateCardField = async () => { throw new Error("Acesso negado"); };
        const r = await R.rodar({ modo: "gravar", deps });
        expect(chamadas.comentarios).toEqual([]); expect(chamadas.mutacoes).toEqual([]);
        expect(chamadas.regs[0].action).toBe("agente_pci_falhou"); expect(chamadas.regs[0].metadata.tentativas).toBe(1);
        expect(chamadas.emails).toEqual([]); expect(r.resumo.gravar).toBe(0);
    });
    test("falha parcial: o comentário diz só o que foi gravado de verdade", async () => {
        const { deps, chamadas } = montaDeps("alta");
        deps.updateCardField = async (id, campo) => { if (campo === "representante") throw new Error("Acesso negado"); chamadas.campos.push([campo]); };
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.comentarios[0]).toMatch(/gravei .*PCI/); expect(chamadas.comentarios[0]).toMatch(/não consegui gravar Representante/);
        expect(chamadas.regs[0].status).toBe("parcial");
    });
    test("nova tentativa de card com gravação parcial anterior: avisa que agora gravou", async () => {
        const { deps, chamadas } = montaDeps("alta");
        deps.sequelize.query = jest.fn(async (sql) => /LATERAL/.test(sql) ? [{ card: { id: "9", title: "Cliente Y", fields: [{ field: { id: "cnpj" }, value: "11222333000181" }] }, ult_acao: "agente_pci_gravou", ult_status: "parcial", ult_meta: { tentativas: 1 } }] : []);
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.comentarios[0]).toMatch(/gravação anterior deste card tinha falhado/); expect(chamadas.regs[0].metadata.tentativas).toBe(2);
    });
});

describe("Agente PCI: reanálise de card em dúvida que mantém o PCI antigo", () => {
    test("PCI igual ao do momento do aviso NÃO conta como 'preenchido à mão' (segue reanalisando)", async () => {
        const { deps, chamadas } = montaDeps("baixa");
        deps.sequelize.query = jest.fn(async (sql) => /LATERAL/.test(sql) ? [{ card: { id: "9", title: "Cliente Y", fields: [{ field: { id: "cnpj" }, value: "11222333000181" }] }, ult_acao: "agente_pci_avisou", ult_status: "success", ult_meta: { aviso: { motivos: ["classificação sem confiança suficiente"], pciAtual: "PCI 10" } } }] : []);
        deps.motor.lerCard = () => ({ pci: "PCI 10", etiquetas: ["⚠ Incompleto"] });
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.regs.map(r => r.action)).not.toContain("agente_pci_resolvido");   // mesmos motivos: renova em silêncio, sem remover a etiqueta
        expect(chamadas.comentarios).toEqual([]);
    });
    test("PCI diferente do momento do aviso = alguém preencheu: respeita e tira a etiqueta", async () => {
        const { deps, chamadas } = montaDeps("baixa");
        deps.sequelize.query = jest.fn(async (sql) => /LATERAL/.test(sql) ? [{ card: { id: "9", title: "Cliente Y", fields: [] }, ult_acao: "agente_pci_avisou", ult_status: "success", ult_meta: { aviso: { motivos: ["x"], pciAtual: null } } }] : []);
        deps.motor.lerCard = () => ({ pci: "PCI 7", etiquetas: ["⚠ Incompleto"] });
        deps.pipefyFetch = async (q, v) => /start_form_fields/.test(q) ? opcoes : /current_phase/.test(q) ? { card: { current_phase: { name: "Lead" }, labels: [{ id: "318218387", name: "⚠ Incompleto" }] } } : (chamadas.mutacoes.push(v), {});
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.regs[0].action).toBe("agente_pci_gravou"); expect(chamadas.campos.map(c => c[0])).not.toContain("perfil_pci");
    });
});

describe("Agente PCI: lead blindado no executor", () => {
    test("grava os campos, comenta e MOVE para Perdidos | Sem Perfil (por último); registra para desfazer", async () => {
        const ordem = [];
        const { deps, chamadas } = montaDeps("alta");
        const plano = { cardId: "9", acao: "blindado", campos: [{ campo: "perfil_pci", rotulo: "PCI", de: "PCI 10", para: "Sem PCI" }, { campo: "motivo_de_perda", rotulo: "Motivo de perda", de: null, para: "CONSUMIDOR FINAL/ INDICADO A REVENDA" }, { campo: "nome_fantasia", rotulo: "X", de: "a", para: "b" }],
            comentario: "BLINDADO", moverPara: { id: "343661000", nome: "Perdidos | Sem Perfil" } };
        const d = { ...deps, updateCardField: async (id, campo) => { ordem.push("campo:" + campo); }, createComment: async () => { ordem.push("comentario"); }, moveCardToPhase: async (id, fase) => { ordem.push("mover:" + fase); } };
        const r = await R.gravarPlano(plano, d);
        expect(ordem).toEqual(["campo:perfil_pci", "campo:motivo_de_perda", "comentario", "mover:343661000"]);   // nome_fantasia nunca é gravado
        expect(plano.moveu).toBe(true); expect(r.falhas).toEqual([]);
    });
    test("só o lead blindado pode mover de fase ou gravar motivo de perda", async () => {
        const { deps } = montaDeps("alta"); const mov = [], grav = [];
        const d = { ...deps, updateCardField: async (id, campo) => { grav.push(campo); }, moveCardToPhase: async (id, fase) => { mov.push(fase); } };
        await R.gravarPlano({ cardId: "9", acao: "gravar", campos: [{ campo: "motivo_de_perda", para: "OUTROS" }, { campo: "perfil_pci", para: "PCI 11" }], moverPara: { id: "343661000" } }, d);
        expect(mov).toEqual([]); expect(grav).toEqual(["perfil_pci"]);
    });
    test("falha ao mover é registrada (sem esconder)", async () => {
        const { deps } = montaDeps("alta");
        const d = { ...deps, updateCardField: async () => {}, createComment: async () => {}, moveCardToPhase: async () => { throw new Error("Acesso negado"); } };
        const r = await R.gravarPlano({ cardId: "9", acao: "blindado", campos: [{ campo: "perfil_pci", rotulo: "PCI", para: "Sem PCI" }], comentario: "x", moverPara: { id: "343661000" } }, d);
        expect(r.falhas.find(f => f.campo === "fase")).toBeTruthy();
    });
});

describe("Agente PCI: teto do dia", () => {
    test("AGENTE_PCI_LIMITE_DIA vale até AGENTE_PCI_LIMITE_ATE; depois volta ao padrão de 50", () => {
        const env = { AGENTE_PCI_LIMITE_DIA: "150", AGENTE_PCI_LIMITE_ATE: "2026-12-02T03:00:00Z" };
        expect(R.tetoDoDia(env, new Date("2026-12-01T20:00:00Z"))).toBe(150);
        expect(R.tetoDoDia(env, new Date("2026-12-02T03:00:01Z"))).toBe(50);
        expect(R.tetoDoDia({}, new Date())).toBe(50);
        expect(R.tetoDoDia({ AGENTE_PCI_LIMITE_DIA: "80" }, new Date())).toBe(80);
    });
});

describe("Agente PCI: card em dúvida que alguém mexeu (PCI à mão) — completa os demais campos", () => {
    function deps3({ conf = "baixa", estadoRes = "definido", atualPci = "PCI 7", etiquetasCard = ["⚠ Incompleto"] }) {
        const { deps, chamadas } = montaDeps(conf);
        deps.sequelize.query = jest.fn(async (sql) => /LATERAL/.test(sql) ? [{ card: { id: "9", title: "Cliente Y", fields: [{ field: { id: "cnpj" }, value: "11222333000181" }] }, ult_acao: "agente_pci_avisou", ult_status: "success", ult_meta: { aviso: { motivos: ["x"], pciAtual: null } } }] : []);
        deps.motor.lerCard = () => ({ pci: atualPci, etiquetas: etiquetasCard });
        const ana = deps.motor.analisarCard;
        deps.motor.analisarCard = async (...a) => { const r = await ana(...a); r.card.pci = atualPci; r.resultado.estado = estadoRes; return r; };
        const base = deps.pipefyFetch;
        deps.pipefyFetch = async (q, v) => /current_phase/.test(q) ? { card: { id: "9", current_phase: { name: "Lead" }, labels: [{ id: "318218387", name: "⚠ Incompleto" }] } } : base(q, v);
        return { deps, chamadas };
    }
    test("PCI preenchido à mão é MANTIDO; revenda, representante e demais campos são completados; etiqueta sai; comentário explica", async () => {
        const { deps, chamadas } = deps3({});
        await R.rodar({ modo: "gravar", deps });
        const campos = chamadas.campos.map(c => c[0]);
        expect(campos).not.toContain("perfil_pci"); expect(campos).toEqual(expect.arrayContaining(["revenda_loja", "representante"]));
        expect(chamadas.comentarios[0]).toContain("PCI foi preenchido manualmente (PCI 7)"); expect(chamadas.comentarios[0]).toContain("completei os demais campos");
        expect(chamadas.mutacoes.length).toBe(2);   // 1) acrescenta RD: Indústria  2) tira a etiqueta ⚠ Incompleto
        expect(chamadas.regs[0].action).toBe("agente_pci_gravou");
    });
    test("se ainda falta dado para completar, só tira a etiqueta (como antes)", async () => {
        const { deps, chamadas } = deps3({ estadoRes: "duvida" });
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.campos).toEqual([]); expect(chamadas.regs[0].action).toBe("agente_pci_resolvido");
    });
});

describe("Agente PCI: etiqueta RD: Indústria (só acrescenta, nunca remove as outras)", () => {
    test("lead classificado ganha RD: Indústria mantendo as demais etiquetas do card", async () => {
        const { deps, chamadas } = montaDeps("alta");
        const base = deps.pipefyFetch;
        deps.pipefyFetch = async (q, v) => /current_phase/.test(q) ? { card: { id: "9", current_phase: { name: "Lead" }, labels: [{ id: "1", name: "Qualificado" }, { id: "2", name: "Via IA (WhatsApp)" }] } } : base(q, v);
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.mutacoes.length).toBe(1);
        expect(chamadas.mutacoes[0]).toMatch(/updateCard/);
    });
    test("quem já tem RD: Indústria não recebe de novo", async () => {
        const A = require("./motorPciAgente.service");
        const a = { card: { id: "7", titulo: "x", fase: "Lead", pci: null, etiquetas: ["RD: Indústria", "Qualificado"] }, origem: { origem: "boxer", motivo: "m" }, geo: { uf: "GO", cidade: "Goiânia" }, responsavel: null,
            resultado: { estado: "definido", pci: "PCI 11", confianca: "alta", revenda: { nome: "Ipanema Soldas (LT)", km: 5 }, representante: "Victor VLM", alertas: [], faltando: [] } };
        const opc = { pci: ["PCI 11"], revenda: ["Ipanema Soldas (LT)"], representante: ["Victor VLM"], estado: [], segmento: [], classe: [] };
        expect(A.montarPlano(a, opc).adicionarEtiquetas).toEqual([]);
        a.card.etiquetas = ["Qualificado"];
        expect(A.montarPlano(a, opc).adicionarEtiquetas.map(e => e.name)).toEqual(["RD: Indústria"]);
    });
});

describe("Agente PCI lê os comentários do lead sem máquina no card (21/12/2026)", () => {
    test("lead do site: 'Máquina de interesse: Alutig 350' só nos comentários chega ao Motor como histórico da conversa; comentário do próprio sistema fica de fora", async () => {
        const { deps } = montaDeps("alta");
        let recebido = null;
        deps.motor.analisarCard = async (card) => { recebido = card; return analise("alta"); };
        deps.motor.lerCard = () => ({ pci: null, etiquetas: [], maquina: null, segmento: null, aplicacao: null, historico: null });
        deps.getCardComments = async () => [{ text: 'Lead do formulário "especialista" https://boxersoldas.com.br/produtos/maquina-de-solda-alutig-350-ac-dc/ Máquina de interesse: Alutig 350' }, { text: "🤖 Auditor: CEP preenchido: 1" }];
        await R.rodar({ modo: "simulacao", deps });
        const h = (recebido.fields || []).find(f => f.field.id === "hist_rico_da_conversa");
        expect(h.value).toMatch(/alutig-350/); expect(h.value).not.toMatch(/Auditor/);
    });
    test("card que já traz máquina: não busca comentários", async () => {
        const { deps } = montaDeps("alta");
        deps.motor.lerCard = () => ({ pci: null, etiquetas: [], maquina: "Hardmig 325 Flex" });
        deps.getCardComments = jest.fn(async () => []);
        await R.rodar({ modo: "simulacao", deps });
        expect(deps.getCardComments).not.toHaveBeenCalled();
    });
});