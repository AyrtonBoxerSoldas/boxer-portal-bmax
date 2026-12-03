// TESTE DE CONTRATO Portal x formulário do CRM (André, 03/12/2026).
// Usa um retrato real do formulário inicial do Pipefy (__fixtures__/crm_start_form.json) e confere que TODO campo obrigatório
// do Pipefy é preenchido pelo que a Nova Negociação envia, para cada perfil. Se o Pipefy passar a exigir um campo novo,
// renove o retrato (C:/tmp/bmax/fixture.js) e este teste mostra na hora o que o Portal ainda não manda.

const FORM = require("./__fixtures__/crm_start_form.json");

const mapaDoRetrato = () => {
    const campos = {};
    FORM.campos.forEach(f => { campos[String(f.label).trim()] = f.id; });
    campos["Título"] = "nome_fantasia"; campos["PCI"] = "perfil_pci";
    return { pipes: { "CRM BOXER SOLDAS": { id: "307242360", fases: { Lead: "1", "Em contato": "2", "Negociação": "3" }, campos } },
        contatosRD: { id: "x", campos: { Nome: "nome", "E-mail": "e_mails" } }, empresasRD: { id: "y", campos: { Nome: "nome", CNPJ: "cnpj" } },
        membros: { "andre.coelho@boxersoldas.com.br": "306727981" } };
};

const obrigatorios = FORM.campos.filter(f => f.required && f.type !== "statement").map(f => f.id);

async function enviar(dados) {
    jest.resetModules(); jest.unmock("./pipefyLeads.service");
    process.env.PIPEFY_MAPA_JSON = JSON.stringify(mapaDoRetrato());
    const createCard = jest.fn().mockResolvedValue({ id: "1" });
    const getStartFormFields = jest.fn().mockResolvedValue(FORM.campos.map(f => ({ id: f.id, label: f.label, type: f.type, options: f.options || [] })));
    jest.doMock("./pipefy.service", () => ({ createCard, getStartFormFields, allCardsInPipe: jest.fn(), getCard: jest.fn().mockResolvedValue(null), findContatoPorEmail: jest.fn().mockResolvedValue({ id: "x" }), createContato: jest.fn() }));
    const { createLeadPipefy } = require("./pipefyLeads.service");
    await createLeadPipefy(dados);
    return createCard.mock.calls[0][3].map(c => c.field_id);
}

const base = { nome: "Cliente Contrato", cnpj: "11222333000181", cep: "13015-000", cidade: "Campinas", estado: "SP", segmento: "Máquinas", maquinainteresse: "Hardmig 325 Flex", contato_nome: "Fulano", contato_telefone: "(19) 99999-8888", contato_email: "fulano@teste.com.br" };

describe("Contrato Portal x CRM: campos obrigatórios do Pipefy", () => {
    it("o retrato do formulário tem os obrigatórios conhecidos (se mudar, atualizar este teste)", () => {
        expect(obrigatorios).toEqual(expect.arrayContaining(["nome_fantasia", "cnpj", "cep", "estado", "cidade"]));
    });
    const cenarios = {
        "revenda vende sozinha (BOX>REV)": { ...base, role: "revenda", revenda: "Suprimig", representante: "Victor VLM", pci: "PCI 15", caminho: "BOX>REV", atendimento: "revenda", responsavel: "Revenda" },
        "revenda atende e a Boxer vende (BOX+REV>IND)": { ...base, role: "revenda", revenda: "Suprimig", representante: "Victor VLM", pci: "PCI 15", caminho: "BOX+REV>IND", atendimento: "revenda", responsavel: "Carlos" },
        "revenda pede vendedor Boxer": { ...base, role: "revenda", revenda: "Suprimig", representante: "Victor VLM", pci: "PCI 15", caminho: "BOX+REV>IND", atendimento: "boxer", responsavel: "Carlos" },
        "representante/admin": { ...base, role: "rep", revenda: "Suprimig", representante: "Victor VLM", pci: "PCI 5", caminho: "BOX+REV>IND", atendimento: "boxer", responsavel: "Carlos" },
    };
    for (const [nome, dados] of Object.entries(cenarios)) {
        it(`preenche todos os obrigatórios: ${nome}`, async () => {
            const enviados = await enviar(dados);
            const faltando = obrigatorios.filter(id => !enviados.includes(id));
            expect(faltando).toEqual([]);
        });
    }
});
