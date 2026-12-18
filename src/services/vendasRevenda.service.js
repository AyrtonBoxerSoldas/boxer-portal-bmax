// VENDA DE REVENDA ("RD: Revenda" sem "RD: Indústria", fase Venda Efetiva) — André, 18/12/2026.
// Essas vendas não entram no Portal (sem comissão/classe), mas o card precisa estar completo: Interesse = Revenda, e, achando a nota do ZEN pelo CNPJ,
// Máquina de interesse, Produtos, Segmento e Valor total a partir dos ITENS da nota. Só campo VAZIO é preenchido (o texto genérico "PRIMEIRA COMPRA"
// do Produtos conta como vazio); valor já preenchido que não bate com a nota vira alerta, nunca é trocado. Funções puras, sem rede.
const V = require("./vendasZen.service");

const semAcento = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const comp = s => semAcento(s).replace(/[^a-z0-9]/g, "");
const NAO_SE_APLICA = new Set(["bancodecarga", "consumiveis", "reguainox"]);   // opções de Máquina de interesse que não são máquina de produção

const brl = n => Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const lerValor = v => { const s = String(v == null ? "" : v).replace(/[^\d,.-]/g, ""); if (!s) return null; const n = s.includes(",") ? Number(s.replace(/\./g, "").replace(",", ".")) : Number(s); return n > 0 ? n : null; };

// Opção da lista "Máquina de interesse" que corresponde ao item da nota: o texto do item começa com o nome da opção ("MIGFLEX160BV - ..." → "Migflex 160").
function opcaoDoItem(item, opcoes) {
    const t = comp(item.descricao);
    let melhor = null;
    for (const o of opcoes || []) {
        const k = comp(o);
        if (k.length < 5 || /^(outro|nao sabe|lasermodelonaoinformado)$/.test(k)) continue;
        if (t.startsWith(k) && (!melhor || k.length > comp(melhor).length)) melhor = o;
    }
    return melhor;
}
const segmentoDaOpcao = o => (NAO_SE_APLICA.has(comp(o)) ? "Não se aplica" : /^laser/i.test(o) ? "Laser" : /^rob/i.test(semAcento(o)) ? "Robo" : "Máquinas");
const CONSUMIVEL = /arame|mascara|luva|tocha|bocal|difusor|eletrodo|bico|cabo|regulador|fluxo|gas|oculos|avental|optiarc|optiflex|lente|vareta|disco|escova/;   // consumível/acessório: não é máquina de produção

// Valor que o card deve ter pela(s) nota(s): pedido sem frete quando a nota única cobre o pedido todo, senão o total da(s) nota(s)
function valorDasNotas(usadas) {
    if (usadas.length === 1) { const n = usadas[0]; return n.pedidoTotal != null && n.total >= n.pedidoTotal - 0.05 ? n.pedidoTotal : n.total; }
    return usadas.reduce((t, n) => t + n.total, 0);
}

const linhaProduto = i => `${Number(i.quantidade) || 1}x ${String(i.descricao || i.codigo).replace(/\s+/g, " ").trim()} — R$ ${brl(i.valor_produto != null ? i.valor_produto : (i.valor_total || 0))}`;

// v: { interesse, maquinas[] (opções já marcadas), produtos, segmento, valor (texto), fechadoEm "AAAA-MM-DD", criadoEm }
// nfs: notas do CNPJ já filtradas por V.paraConferir; itensDe(nota) -> itens da nota (síncrono, já lidos); opcoes: { maquina[], segmento[] }
// -> { campos: [{ campo, rotulo, para, origem }], alertas: [texto], nota }
function planejarVendaRevenda({ v, nfs, itensDe, opcoes }) {
    const campos = [], alertas = [], observacao = [];
    if (!String(v.interesse || "").trim()) campos.push({ campo: "interesse_compra_ou_revenda", rotulo: "Interesse", para: "Revenda", origem: 'venda do funil "RD: Revenda"' });
    const valor = lerValor(v.valor);
    const fechado = String(v.fechadoEm || v.criadoEm || "").slice(0, 10);
    const faltaMaq = !(v.maquinas || []).length, faltaSeg = !String(v.segmento || "").trim(), faltaVal = !valor;
    const produtosVazio = !String(v.produtos || "").trim() || /primeira\s+compra/i.test(String(v.produtos));
    if (!(faltaMaq || faltaSeg || faltaVal || produtosVazio)) return { campos, alertas, nota: null, observacao };
    if (!fechado) return { campos, alertas: [...alertas, "sem data de fechamento: não dá para achar a nota no ZEN"], nota: null, observacao };

    let usadas = [], estado = null;
    if (valor) {
        const r = V.avaliarVenda({ valor, fechadoEm: fechado, criadoEm: fechado }, nfs);
        estado = r.estado;
        if (r.estado === "ok" || r.estado === "ok_soma") usadas = r.usadas;
        else if (r.estado === "valor_diverge") alertas.push(`nenhuma nota do ZEN na janela de 30 dias fecha o valor do card (R$ ${brl(valor)}); a mais próxima é a NF ${r.nota} de R$ ${brl(r.notaTotal)} (${r.diff >= 0 ? "+" : "-"}R$ ${brl(Math.abs(r.diff))}). Nada foi preenchido a partir de nota; confira o valor e o pedido`);
        else alertas.push("nenhuma nota de venda do ZEN para este CNPJ em até 30 dias do fechamento");
    } else {
        const cand = (nfs || []).filter(n => !n.soComplemento && Math.abs(Math.round((new Date(n.data) - new Date(fechado)) / 86400000)) <= V.JANELA_DIAS);
        if (cand.length === 1) { usadas = cand; estado = "ok"; }
        else if (!cand.length) alertas.push("card sem Valor total e sem nota de venda do ZEN em até 30 dias do fechamento");
        else alertas.push(`card sem Valor total e ${cand.length} notas de venda na janela de 30 dias (${cand.map(n => `NF ${n.numero} R$ ${brl(n.total)}`).join("; ")}); defina qual é a venda`);
    }
    if (!usadas.length) return { campos, alertas, nota: null, observacao };

    const nota = usadas.map(n => n.numero).join(" + ");
    const itens = usadas.flatMap(n => itensDe(n) || []).filter(i => Number(i.quantidade) > 0 || Number(i.valor_produto) > 0);
    const origem = `nota fiscal ${nota} do ZEN (achada pelo CNPJ)`;
    if (faltaVal) campos.push({ campo: "valor_total", rotulo: "Valor total", para: brl(valorDasNotas(usadas)), origem });
    else if (valor && Math.abs(valorDasNotas(usadas) - valor) > 0.05) alertas.push(`o valor do card (R$ ${brl(valor)}) difere do pedido/nota ${nota} (R$ ${brl(valorDasNotas(usadas))}); o agente não troca valor preenchido`);
    if (produtosVazio && itens.length) campos.push({ campo: "produtos", rotulo: "Produtos", para: itens.map(linhaProduto).join("\n"), origem });

    let opts = [...new Set(itens.map(i => opcaoDoItem(i, opcoes.maquina)).filter(Boolean))];
    // Itens que não são consumível/acessório e não têm opção na lista (ex.: Mini Monstro, Flama 201): Máquina "Outro" + os nomes no comentário (André, 18/12/2026)
    const semOpcaoMaquina = itens.filter(i => !opcaoDoItem(i, opcoes.maquina) && !CONSUMIVEL.test(semAcento(i.descricao)));
    if (semOpcaoMaquina.length && (opcoes.maquina || []).includes("Outro")) { opts = [...opts, "Outro"]; observacao.push(`Máquinas da NF ${nota} sem opção na lista (marcado "Outro"): ${[...new Set(semOpcaoMaquina.map(i => String(i.descricao).replace(/\s+/g, " ").trim()))].join("; ")}.`); }
    else if (!opts.length && itens.length && itens.every(i => CONSUMIVEL.test(semAcento(i.descricao))) && (opcoes.maquina || []).includes("Consumíveis")) opts = ["Consumíveis"];
    if (faltaMaq && opts.length) campos.push({ campo: "m_quina_de_interesse", rotulo: "Máquina de interesse", para: opts, origem });
    if (faltaSeg && opts.length) {
        const segs = [...new Set(opts.map(segmentoDaOpcao))];
        const seg = segs.length === 1 ? segs[0] : segs.filter(s => s !== "Não se aplica").length === 1 ? segs.find(s => s !== "Não se aplica") : null;
        const ok = seg && (opcoes.segmento || []).find(o => semAcento(o) === semAcento(seg));
        if (ok) campos.push({ campo: "segmento_de_produto", rotulo: "Segmento de produto", para: ok, origem });
        else alertas.push(`itens da nota ${nota} de segmentos diferentes (${segs.join(", ")}): defina o Segmento`);
    }
    if ((faltaMaq || faltaSeg) && !opts.length) alertas.push(`nota ${nota}: nenhum item corresponde a uma opção de Máquina de interesse (${itens.slice(0, 4).map(i => i.descricao).join("; ")}); preencha Máquina e Segmento à mão`);
    return { campos, alertas, nota, observacao };
}

// Card com Máquina "Outro" e nenhum item da nota com opção na lista (tocha, máscara, cabo...): "Outro" é a resposta certa, não é divergência de produto (18/12/2026)
function maquinaOutroEhCerta(maquina, itens, opcoes) {
    let arr; try { arr = JSON.parse(maquina); } catch (e) { arr = [String(maquina || "")]; }
    if (!(Array.isArray(arr) && arr.length === 1 && comp(arr[0]) === "outro")) return false;
    return !(itens || []).some(i => opcaoDoItem(i, opcoes));
}

// Classifica os ITENS da nota em opções da lista "Máquina de interesse" (qualquer opção, não só "Outro") — André, 18/12/2026.
// descricoes: textos dos itens; tipos: (opcional) tipo de cada item pela tabela de preços Boxer ("acessorio"|"consumivel"|"equipamento"|null), na mesma ordem.
// Item -> opção cujo nome abre a descrição; senão consumível/acessório (tabela de preços ou palavra-chave) -> "Consumíveis"; senão fica em semOpcao.
// -> { opts: [opção...], semOpcao: [descrição...] }
function maquinasDaNf(descricoes, tipos, opcoesMaquina) {
    const opts = [], semOpcao = [];
    (descricoes || []).forEach((descricao, i) => {
        const o = opcaoDoItem({ descricao }, opcoesMaquina);
        const acess = (tipos && (tipos[i] === "acessorio" || tipos[i] === "consumivel")) || CONSUMIVEL.test(semAcento(descricao));
        const cons = (opcoesMaquina || []).find(x => comp(x) === "consumiveis");
        if (o) { if (!opts.includes(o)) opts.push(o); }
        else if (acess) { if (cons && !opts.includes(cons)) opts.push(cons); }   // consumível sem a opção "Consumíveis" na lista: ignora (não é divergência)
        else semOpcao.push(descricao);
    });
    return { opts, semOpcao };
}

module.exports = { maquinasDaNf, maquinaOutroEhCerta, planejarVendaRevenda, opcaoDoItem, segmentoDaOpcao, valorDasNotas, linhaProduto, lerValor };
