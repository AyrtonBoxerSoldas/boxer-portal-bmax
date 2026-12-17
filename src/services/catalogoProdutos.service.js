// Catálogo de produtos (Tabela de Preços Boxer, Supabase boxer-sistemas, public.produtos das tabelas 1 "Principal" e 2 "Automação") usado pelo Auditor para
// reconhecer, pelo NOME da "Máquina de interesse", se o item é EQUIPAMENTO (máquina/laser/robô) ou ACESSÓRIO/CONSUMÍVEL/FERRAMENTA (André, 09/12/2026).
// Acessório e consumível não têm PCI de máquina: a resposta certa é "Sem PCI" + segmento "Não se aplica".
// Reconhece por nome do modelo da tabela; sem a tabela (banco fora do ar) cai nas listas do escopoBmax. Na dúvida (nome casa com equipamento E acessório) devolve null.
const E = require("./escopoBmax.service");

const semAcento = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const STOP = new Set(["de", "da", "do", "das", "dos", "para", "com", "sem", "em", "e", "a", "o", "um", "uma", "boxer", "solda", "soldas", "maquina", "maquinas", "kit"]);
const stem = t => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t);
const tokens = s => semAcento(s).split(/[^a-z0-9]+/).filter(t => t && !STOP.has(t)).map(stem);
const compacto = s => semAcento(s).replace(/[^a-z0-9]+/g, "");

// Categorias do catálogo que são EQUIPAMENTO (as demais são acessório/consumível/ferramenta/peça). 31 "EQUIPAMENTOS ROBÔS" fica neutra (item da linha de robô).
const CATEGORIAS_EQUIPAMENTO = new Set([1, 2, 3, 4, 5, 27, 28, 29, 32, 33, 34, 35, 36]);
const CATEGORIAS_NEUTRAS = new Set([31]);   // 75 "Peças de produto" (itens de 2027) conta como acessório/peça
const tipoDaCategoria = (id, nome) => {
    if (CATEGORIAS_EQUIPAMENTO.has(Number(id))) return "equipamento";
    if (CATEGORIAS_NEUTRAS.has(Number(id))) return null;
    return /consum/i.test(nome || "") ? "consumivel" : "acessorio";
};

let _cache = null;
async function carregar({ forcar = false, leitor } = {}) {
    if (!forcar && _cache && Date.now() - _cache.em < 30 * 60 * 1000) return _cache.itens;
    let itens = [];
    try {
        const ler = leitor || require("../config/supabaseSistemas").sbSistemasService;
        const prods = [];
        for (let off = 0; off < 10000; off += 1000) {   // PostgREST devolve no máximo 1000 linhas por chamada
            const pg = await ler(`/produtos?tabela_id=in.(1,2)&ativo=eq.true&select=modelo,categoria_id&order=id&limit=1000&offset=${off}`);
            prods.push(...(pg || []));
            if (!pg || pg.length < 1000) break;
        }
        const cats = await ler("/categorias?tabela_id=in.(1,2)&select=id,nome&limit=500");
        const nomeCat = new Map((cats || []).map(c => [Number(c.id), c.nome]));
        itens = (prods || []).map(p => ({ modelo: p.modelo, tipo: tipoDaCategoria(p.categoria_id, nomeCat.get(Number(p.categoria_id))), tokens: new Set(tokens(p.modelo)), compacto: compacto(p.modelo) })).filter(i => i.tipo);
    } catch (e) { itens = []; }
    _cache = { em: Date.now(), itens };
    return itens;
}

// Um item ("Banco de carga") casa com um produto da tabela quando todas as suas palavras estão no modelo OU o texto compactado está contido no modelo compactado.
function casa(item, prod) {
    const t = tokens(item), c = compacto(item);
    if (!t.length) return false;
    if (t.length >= 2 && t.every(x => prod.tokens.has(x))) return true;
    return c.length >= 6 && prod.compacto.includes(c);
}

// "Banco de carga", "Hardmig 450 + tocha", '["Banco de carga"]'  ->  itens separados
const separar = txt => String(txt || "").replace(/[\[\]"]/g, "").split(/[,;+\n]|\s+e\s+/i).map(s => s.trim()).filter(Boolean);

// Tipo do item pela tabela; fallback nas listas do escopoBmax. -> { tipo: "equipamento"|"acessorio"|"consumivel"|null, fonte, item, modelo }
function tipoDoItem(item, itens) {
    if (E.tipoDoProduto(item) === "bmax") return { tipo: null, fonte: "familia_bmax", item };   // família BMax (inclui Troly, chiller, RTB...): quem decide é o Motor
    const achados = itens.filter(p => casa(item, p));
    const tipos = new Set(achados.map(a => a.tipo));
    if (tipos.size === 1) return { tipo: [...tipos][0], fonte: "tabela_de_precos", item, modelo: achados[0].modelo };
    if (tipos.size > 1) return { tipo: null, fonte: "ambiguo", item };                           // casa com equipamento E acessório: não adivinha
    const lista = E.tipoDoProduto(item);
    if (lista === "consumivel") return { tipo: "consumivel", fonte: "lista_do_escopo", item };
    if (lista === "nao_bmax") return { tipo: "acessorio", fonte: "lista_do_escopo", item };
    return { tipo: null, fonte: null, item };
}

// Classifica o campo inteiro: só devolve acessório/consumível quando TODOS os itens são (qualquer equipamento ou item desconhecido = não mexe).
async function classificarMaquina(texto, opts = {}) {
    const lista = separar(texto);
    if (!lista.length) return { tipo: null, fonte: null };
    const itens = opts.itens || await carregar();
    const rs = lista.map(i => tipoDoItem(i, itens));
    if (rs.every(r => r.tipo === "acessorio" || r.tipo === "consumivel")) {
        const r = rs[0];
        return { tipo: rs.some(x => x.tipo === "consumivel") ? "consumivel" : "acessorio", fonte: r.fonte, item: lista.join(", "), modelo: r.modelo || null };
    }
    if (rs.every(r => r.tipo === "equipamento")) {
        const modelos = new Set(rs.map(r => r.modelo).filter(Boolean));
        return { tipo: "equipamento", fonte: rs[0].fonte, item: lista.join(", "), modelo: modelos.size === 1 ? [...modelos][0] : null };
    }
    return { tipo: null, fonte: null, item: lista.join(", ") };
}

// MODELO EXATO (André, 17/12/2026, "produto provável"): acha, num texto livre (ex.: um código de modelo citado na Aplicação/Notas/conversa), um
// EQUIPAMENTO único da Tabela de Preços Boxer. Só considera itens tipo "equipamento" — peças de reposição/acessórios que citam o mesmo modelo no
// nome (ex.: "Placa de controle principal ALUTIG200ACDC", "Pedal controle remoto ALUTIG170 e 200ACDC") não contam, senão o modelo vira ambíguo à
// toa (achado real: card 1490090485, "ALUTIG 200 AC/DC", 17/12/2026). Bate em mais de uma máquina diferente = ambíguo, não adivinha (devolve null).
async function encontrarModeloExato(texto, opts = {}) {
    if (!texto) return null;
    const itens = opts.itens || await carregar();
    const achados = itens.filter(p => p.tipo === "equipamento" && casa(texto, p));
    if (!achados.length) return null;
    const modelos = new Set(achados.map(a => a.modelo));
    return modelos.size === 1 ? achados[0].modelo : null;
}

module.exports = { classificarMaquina, encontrarModeloExato, carregar, casa, tokens, separar, tipoDaCategoria, _limparCache: () => { _cache = null; } };
