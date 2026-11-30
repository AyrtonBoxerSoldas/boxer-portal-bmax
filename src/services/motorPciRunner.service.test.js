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
    const sequelize = { query: jest.fn(async (sql) => /AuditLogs/.test(sql) && /NOT EXISTS/.test(sql) ? [{ card: { id: "9", fields: [{ field: { id: "cnpj" }, value: "11222333000181" }] } }] : []) };
    const deps = {
        sequelize, motor: { carregarContexto: async () => ({}), analisarCard: async () => analise(conf) },
        pipefyFetch: async (q) => /start_form_fields/.test(q) ? opcoes : /updateCard\(/.test(q) ? (chamadas.mutacoes.push(q), {}) : ({ card: { id: "9", current_phase: { name: fase }, labels: [{ id: "1", name: "RD: Indústria" }] } }),
        updateCardField: async (id, campo, v) => { chamadas.campos.push([campo, v]); }, createComment: async (id, t) => { chamadas.comentarios.push(t); },
        registrar: async r => { chamadas.regs.push(r); }, enviarEmail: async (...a) => { chamadas.emails.push(a); },
    };
    return { deps, chamadas };
}

describe("Agente PCI: executor", () => {
    test("modo desligado não faz nada", async () => { expect((await R.rodar({ modo: "desligado" })).resumo).toMatch(/desligado/); });
    test("chave inválida cai em desligado", () => { expect(R.modoAtual({ AGENTE_PCI_MODO: "talvez" })).toBe("desligado"); expect(R.modoAtual({ AGENTE_PCI_MODO: "GRAVAR" })).toBe("gravar"); });
    test("simulação: devolve plano e NÃO grava, NÃO registra, NÃO envia e-mail", async () => {
        const { deps, chamadas } = montaDeps("alta");
        const r = await R.rodar({ modo: "simulacao", deps });
        expect(r.resumo.gravar).toBe(1); expect(r.planos[0].campos.join(" ")).toMatch(/PCI: PCI 10 → PCI 11/);
        expect(chamadas.campos).toEqual([]); expect(chamadas.regs).toEqual([]); expect(chamadas.emails).toEqual([]);
    });
    test("gravar: escreve campos, comenta, registra o valor anterior para desfazer", async () => {
        const { deps, chamadas } = montaDeps("alta");
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.campos).toEqual(expect.arrayContaining([["perfil_pci", "PCI 11"], ["revenda_loja", "Ipanema Soldas (LT)"], ["representante", "Victor VLM"]]));
        expect(chamadas.comentarios.length).toBe(1);
        expect(chamadas.regs[0].action).toBe("agente_pci_gravou");
        expect(chamadas.regs[0].metadata.desfazer.find(d => d.campo === "perfil_pci").valorAnterior).toBe("PCI 10");
    });
    test("dúvida: limpa o PCI, põe a etiqueta ⚠ Incompleto (mantendo as outras), avisa por e-mail", async () => {
        const { deps, chamadas } = montaDeps("baixa");
        const r = await R.rodar({ modo: "gravar", deps });
        expect(chamadas.campos).toEqual([["perfil_pci", ""]]);
        expect(chamadas.mutacoes.length).toBe(1);
        expect(r.email).toBe("enviado"); expect(chamadas.emails[0][2]).toContain("open-cards/9");
        expect(chamadas.regs[0].action).toBe("agente_pci_avisou");
    });
    test("card que saiu da fase Lead no Pipefy não é tocado", async () => {
        const { deps, chamadas } = montaDeps("alta", "Negociação");
        await R.rodar({ modo: "gravar", deps });
        expect(chamadas.campos).toEqual([]);
    });
});
