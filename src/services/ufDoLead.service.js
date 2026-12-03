// ESTADO (UF) DO LEAD (André, 03/12/2026). O formulário inicial do CRM exige "Estado" e o Portal precisa dele para achar o vendedor da região,
// então a Nova Negociação NUNCA segue sem UF: usa o que a pessoa digitou (se for um estado válido), confere com o CEP e, na falta dos dois, descobre pelo CNPJ.
// Divergência entre o Estado digitado e o do CEP bloqueia o cadastro com mensagem clara (evita card no estado errado e vendedor errado).

const { ESTADOS } = require("../config/constants");

const SIGLAS = new Set(Object.values(ESTADOS));
const sa = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const POR_NOME = new Map(Object.entries(ESTADOS).map(([nome, uf]) => [sa(nome), uf]));

// "SP", "sp", "São Paulo", "sao paulo", "São Paulo (SP)" -> "SP"; qualquer outra coisa -> null
function ufDeTexto(txt) {
    const t = String(txt == null ? "" : txt).trim();
    if (!t) return null;
    const entreParenteses = /\(([A-Za-z]{2})\)\s*$/.exec(t);
    if (entreParenteses && SIGLAS.has(entreParenteses[1].toUpperCase())) return entreParenteses[1].toUpperCase();
    if (SIGLAS.has(t.toUpperCase())) return t.toUpperCase();
    return POR_NOME.get(sa(t)) || null;
}

// Consultas externas (BrasilAPI/ViaCEP e BrasilAPI/minhareceita/cnpja), as mesmas do Motor PCI. Substituíveis em teste.
function consultasPadrao() {
    const M = require("./motorPciDados.service");
    const ctx = { cache: { cep: new Map(), cnpj: new Map() } };
    return {
        cepApi: async cep => { const r = await M.consultarCep(String(cep).replace(/\D/g, ""), ctx); return r && r.existe ? ufDeTexto(r.uf) : null; },
        cnpjApi: async cnpj => { const r = await M.consultarCnpj(String(cnpj).replace(/\D/g, ""), ctx); return r ? ufDeTexto(r.uf) : null; },
    };
}

// Devolve { uf, fonte: "digitado"|"cep"|"cnpj" } ou lança Error com mensagem para a pessoa que está cadastrando.
async function descobrirUf({ estado, cep, cnpj }, apis = consultasPadrao()) {
    const digitado = ufDeTexto(estado);
    if (String(estado || "").trim() && !digitado) throw new Error(`Estado inválido ("${String(estado).trim()}"): informe a sigla (ex.: SP) ou o nome do estado.`);
    let doCep = null;
    try { doCep = await apis.cepApi(cep); } catch (e) { doCep = null; }
    if (digitado && doCep && digitado !== doCep) throw new Error(`O CEP ${cep} é de ${doCep}, mas o Estado informado é ${digitado}. Confira o CEP e o Estado.`);
    if (digitado) return { uf: digitado, fonte: "digitado" };
    if (doCep) return { uf: doCep, fonte: "cep" };
    let doCnpj = null;
    try { doCnpj = await apis.cnpjApi(cnpj); } catch (e) { doCnpj = null; }
    if (doCnpj) return { uf: doCnpj, fonte: "cnpj" };
    throw new Error("Não consegui identificar o Estado pelo CEP nem pelo CNPJ. Confira o CEP e tente de novo (o Estado é obrigatório).");
}

module.exports = { ufDeTexto, descobrirUf, SIGLAS };
