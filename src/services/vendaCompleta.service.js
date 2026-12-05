// Campos OBRIGATÓRIOS de toda venda que o Portal mostra (regra do André, 05/12/2026): PCI, CNPJ, revenda, representante, classe de preço e responsável.
// "Sem revenda" e "Sem representante" são respostas VÁLIDAS (existe venda sem revenda ou sem representante); "Sem PCI" e "Sem Classe" NÃO são.
// Comissão/cashback só nasce de venda completa: campo faltando = retida e listada, nunca paga "por aproximação".
// A classe de preço é a escolha MANUAL do nível de preço do produto (quanto maior, mais comissão): ninguém a preenche por inferência.
const dig = s => String(s || "").replace(/\D/g, "");
const vazio = v => !String(v == null ? "" : v).trim() || /^[-.]$/.test(String(v).trim());

// d = { pci, cnpj, revenda, representante, classePreco, responsavel } (strings como vêm do card)
function lacunasObrigatorias(d) {
    const out = [];
    const pci = String(d.pci || "").trim();
    if (vazio(pci) || /^sem\s*pci$/i.test(pci)) out.push("PCI");
    if (dig(d.cnpj).length !== 14) out.push("CNPJ");
    if (vazio(d.revenda)) out.push("Revenda/Loja");
    if (vazio(d.representante)) out.push("Representante");
    const classe = String(d.classePreco || "").trim();
    if (vazio(classe) || !/\d/.test(classe)) out.push("Classe de preço");
    if (vazio(d.responsavel)) out.push("Responsável");
    return out;
}

module.exports = { lacunasObrigatorias };
