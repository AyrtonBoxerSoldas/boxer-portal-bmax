// 12A VENDIDO PELA REVENDA = RD: BMAX NO PIPEFY, MAS CONTINUA VENDA INDÚSTRIA NO PORTAL (André, 09/12/2026).
// Quando a revenda vende o lead PCI 12A, o card troca "RD: Indústria" por "RD: BMAX" (responsabilidade da revenda) e leva a etiqueta
// "12A – Vendido (revenda)". Para o Portal NADA muda: o card segue visível, conta como venda Indústria (sem peso reduzido), gera comissão
// pela política de sempre e não vira Negociação Blindada. Para isso, TODA leitura de etiquetas do Portal passa por aqui: card com
// "RD: BMAX" + "12A – Vendido (revenda)" é lido como "RD: Indústria". Só pela etiqueta do 12A: lead BMAX comum (blindada) segue como é.

const ETIQUETA_INDUSTRIA = "RD: Indústria";
const ETIQUETA_BMAX = "RD: BMAX";
const ETIQUETA_12A_VENDIDO = "12A – Vendido (revenda)";

const ehVendido12a = nome => /^12a\s*[–—-]\s*vendido/i.test(String(nome || "").trim());

// Lista de NOMES de etiquetas como o Pipefy tem -> lista como o Portal deve enxergar
function etiquetasEfetivas(nomes) {
    const lista = Array.isArray(nomes) ? nomes : [];
    if (!lista.includes(ETIQUETA_BMAX) || !lista.some(ehVendido12a)) return lista;
    const sem = lista.filter(n => n !== ETIQUETA_BMAX);
    return sem.includes(ETIQUETA_INDUSTRIA) ? sem : [...sem, ETIQUETA_INDUSTRIA];
}

// Mesmo cálculo a partir de card.labels do Pipefy ([{ id, name }])
const etiquetasEfetivasDoCard = card => etiquetasEfetivas(((card && card.labels) || []).map(l => l.name));

// Etiquetas (ids) finais do card quando o 12A é vendido: tira "RD: Indústria", põe "RD: BMAX" e "12A – Vendido", preservando as demais.
// atuais = [{ id, name }] do card vivo; ids = { bmax, vendido, industria }. Retorna { ids, muda }.
function planoTrocaVendido(atuais, ids) {
    const atualIds = (atuais || []).map(l => String(l.id));
    const final = atualIds.filter(id => id !== String(ids.industria));
    for (const id of [ids.bmax, ids.vendido]) if (id && !final.includes(String(id))) final.push(String(id));
    const muda = final.length !== atualIds.length || final.some(id => !atualIds.includes(id));
    return { ids: final, muda };
}

module.exports = { ETIQUETA_INDUSTRIA, ETIQUETA_BMAX, ETIQUETA_12A_VENDIDO, ehVendido12a, etiquetasEfetivas, etiquetasEfetivasDoCard, planoTrocaVendido };
