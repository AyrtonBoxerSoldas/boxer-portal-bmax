// PISTAS DO CARD (André, 03/12/2026). O auditor precisa ler TUDO o que há no card (Notas, Aplicação, Histórico da conversa e comentários) para
// descobrir máquina, local do cliente (CEP/CNPJ) e quantidade, e com isso decidir com mais segurança. Funções puras, sem rede.

const { lacunasObrigatorias } = require("./vendaCompleta.service");
const semAcento = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function cnpjValido(c) {
    const d = String(c || "").replace(/\D/g, "");
    if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
    const dv = (base, pesos) => { const s = base.split("").reduce((a, n, i) => a + Number(n) * pesos[i], 0); const r = s % 11; return r < 2 ? 0 : 11 - r; };
    const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], p2 = [6, ...p1];
    return dv(d.slice(0, 12), p1) === Number(d[12]) && dv(d.slice(0, 13), p2) === Number(d[13]);
}

// Texto livre dos comentários, sem o que o próprio sistema escreveu (auditor e Portal), para não ler as próprias palavras como se fossem do cliente.
function textoDosComentarios(comentarios) {
    return (comentarios || [])
        .map(c => String(c.text || ""))
        .filter(t => t && !/^\s*🤖/.test(t) && !/^\s*\[Tarefa/i.test(t))
        .join("\n");
}

// Processo de solda citado em texto livre, sem modelo/código (ex.: "indicada linha MIG da Boxer") — usado pelo auditor como nível intermediário
// entre o segmento genérico ("Máquinas") e o modelo exato (André, 17/12/2026, achado real: card 1490303625, "Freitas e Torres").
const NOME_PROCESSO = { mig: "MIG", mag: "MAG", tig: "TIG", plasma: "Plasma", multiprocesso: "Multiprocesso" };
const RE_PROCESSO = /\bmig\b|\bmag\b|\btig\b|\bplasma\b|\bmultiprocesso\b|\bmulti-processo\b/g;

// { ceps: ["13015000"], cnpjs: ["11222333000181"], quantidade: 2|null, modelos: ["LQ1250"], processos: ["MIG"] } — tudo na ordem em que aparece, sem repetir.
function extrairPistas(textos) {
    const t = (Array.isArray(textos) ? textos : [textos]).filter(Boolean).join("\n");
    const uniq = a => [...new Set(a)];
    const ceps = uniq([
        ...[...t.matchAll(/\bcep\b\W{0,4}(\d{2})\.?(\d{3})-?(\d{3})\b/gi)].map(m => m[1] + m[2] + m[3]),
        ...[...t.matchAll(/(?<![\d.])(\d{5})-(\d{3})(?!\d)/g)].map(m => m[1] + m[2]),
    ]);
    const cnpjs = uniq([...t.matchAll(/(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g)].map(m => m[0].replace(/\D/g, "")).filter(cnpjValido));
    const q = /(?<![\d.])(\d{1,3})\s*(?:x\s*)?(m[aá]quinas?|equipamentos?|unidades?|rob[oô]s?|lasers?)\b/i.exec(t);
    const quantidade = q && Number(q[1]) > 0 ? Number(q[1]) : null;
    const modelos = uniq([...semAcento(t).matchAll(/\b(?:lq|rm)\s?-?\d{3,4}\b|\bhardmig\s?\d{3}\w*|\balutig\s?\d{3}\w*/g)].map(m => m[0].replace(/[\s-]/g, "").toUpperCase()));
    const processos = uniq([...semAcento(t).matchAll(RE_PROCESSO)].map(m => NOME_PROCESSO[m[0].replace(/-/g, "")]));
    return { ceps, cnpjs, quantidade, modelos, processos };
}

// ─── Cards VENDIDOS (Venda Efetiva / Entrega técnica) ───────────────────────────────────────────────────────────────────────────────────
// Regra do André (05/12/2026): toda venda que o Portal mostra precisa de PCI, CNPJ, revenda, representante ("Sem revenda"/"Sem representante" valem),
// classe de preço (escolha MANUAL do nível de preço: nunca inferida) e responsável, além do valor total. A comissão e o histórico dependem disso.
// v: { pci, cnpj, valorTotal, revenda, representante, classePreco, responsavel, textos[] }  →  [{ campo, sugestao? }]
function lacunasDoVendido(v) {
    const pistas = extrairPistas(v.textos || []);
    const sugestoes = {
        "PCI": v.sugestaoPci || null,
        "CNPJ": pistas.cnpjs.length === 1 ? `CNPJ achado nas notas/comentários: ${pistas.cnpjs[0]}` : pistas.cnpjs.length > 1 ? `${pistas.cnpjs.length} CNPJs aparecem nas notas/comentários; confirmar qual é o cliente` : null,
    };
    const out = lacunasObrigatorias({ pci: v.pci, cnpj: v.cnpj, revenda: v.revenda, representante: v.representante, classePreco: v.classePreco, responsavel: v.responsavel })
        .map(campo => (sugestoes[campo] ? { campo, sugestao: sugestoes[campo] } : { campo }));
    if (!String(v.valorTotal || "").trim()) out.splice(Math.min(out.length, out.filter(l => l.campo === "PCI" || l.campo === "CNPJ").length), 0, { campo: "Valor total", sugestao: v.sugestaoValor || null });
    return out;
}

module.exports = { extrairPistas, textoDosComentarios, cnpjValido, lacunasDoVendido };
