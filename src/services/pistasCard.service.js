// PISTAS DO CARD (André, 03/12/2026). O auditor precisa ler TUDO o que há no card (Notas, Aplicação, Histórico da conversa e comentários) para
// descobrir máquina, local do cliente (CEP/CNPJ) e quantidade, e com isso decidir com mais segurança. Funções puras, sem rede.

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

// { ceps: ["13015000"], cnpjs: ["11222333000181"], quantidade: 2|null, modelos: ["LQ1250"] } — tudo na ordem em que aparece, sem repetir.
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
    return { ceps, cnpjs, quantidade, modelos };
}

// ─── Cards VENDIDOS (Venda Efetiva / Entrega técnica) ─────────────────────────────────────────────────────────
// Card vendido não pode ficar sem PCI, CNPJ, valor total e (quando há revenda no caminho) revenda e representante: a comissão e o histórico da
// revenda dependem disso. O auditor NÃO grava em card vendido (mexer entra na comissão): só aponta o que falta e, quando acha nos textos, sugere.
// v: { pci, cnpj, valorTotal, revenda, representante, papelRevenda (Portal diz que veio de revenda), textos[] }  →  [{ campo, falta, sugestao? }]
function lacunasDoVendido(v) {
    const out = [];
    const pistas = extrairPistas(v.textos || []);
    if (!String(v.pci || "").trim()) out.push({ campo: "PCI", sugestao: v.sugestaoPci || null });
    const cnpj = String(v.cnpj || "").replace(/\D/g, "");
    if (cnpj.length !== 14) out.push({ campo: "CNPJ", sugestao: pistas.cnpjs.length === 1 ? `CNPJ achado nas notas/comentários: ${pistas.cnpjs[0]}` : pistas.cnpjs.length > 1 ? `${pistas.cnpjs.length} CNPJs aparecem nas notas/comentários; confirmar qual é o cliente` : null });
    if (!String(v.valorTotal || "").trim()) out.push({ campo: "Valor total", sugestao: v.sugestaoValor || null });
    const temRevenda = !!String(v.revenda || "").trim(), temRep = !!String(v.representante || "").trim();
    const exigeRevenda = /^PCI\s*1[3-6]\b/i.test(String(v.pci || "")) || !!v.papelRevenda || temRevenda || temRep;
    if (exigeRevenda) { if (!temRevenda) out.push({ campo: "Revenda/Loja" }); if (!temRep) out.push({ campo: "Representante" }); }
    return out;
}

module.exports = { extrairPistas, textoDosComentarios, cnpjValido, lacunasDoVendido };
