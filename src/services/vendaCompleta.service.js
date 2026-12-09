// Campos OBRIGATÓRIOS de toda venda que o Portal mostra (regra do André, 05/12/2026): PCI, CNPJ, revenda, representante, classe de preço e responsável.
// REGRA (André, 09/12/2026): "Sem PCI", "Sem revenda", "Sem representante" e "Sem Classe" são RESPOSTAS VÁLIDAS (campo preenchido); só CÉLULA VAZIA é lacuna.
// Se a resposta faz sentido pelas regras do Motor PCI quem confere é o Auditor (coerência), não esta lista. Classe de preço só é exigida quando há PCI real (com "Sem PCI" é opcional).
// Comissão/cashback só nasce de venda completa: campo faltando = retida e listada, nunca paga "por aproximação".
// A classe de preço é a escolha MANUAL do nível de preço do produto (quanto maior, mais comissão): ninguém a preenche por inferência.
const dig = s => String(s || "").replace(/\D/g, "");
const vazio = v => !String(v == null ? "" : v).trim() || /^[-.]$/.test(String(v).trim());

// d = { pci, cnpj, revenda, representante, classePreco, responsavel } (strings como vêm do card)
function lacunasObrigatorias(d) {
    const out = [];
    const pci = String(d.pci || "").trim();
    const semPci = /^sem\s*pci$/i.test(pci);
    if (vazio(pci)) out.push("PCI");
    if (dig(d.cnpj).length !== 14) out.push("CNPJ");
    if (vazio(d.revenda)) out.push("Revenda/Loja");
    if (vazio(d.representante)) out.push("Representante");
    const classe = String(d.classePreco || "").trim();
    if (!semPci && (vazio(classe) || !/\d/.test(classe))) out.push("Classe de preço");
    if (vazio(d.responsavel)) out.push("Responsável");
    return out;
}

module.exports = { lacunasObrigatorias };
