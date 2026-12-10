// CNPJ DA PRÓPRIA EMPRESA (André, 10/12/2026): card com o CNPJ da Tekweld/Boxer (matriz ou filial) é teste ou cadastro errado, não cliente.
// Ex.: card "Bianca Trevizan" (PCI 12, aparecia para a Ultra Máquinas) usava 13.881.630/0001-64 (Tekweld Importação e Comércio, Nova Odessa).
// Compara pela RAIZ (8 primeiros dígitos), então pega matriz e filiais. Lista configurável em CNPJS_PROPRIOS (raízes ou CNPJs, separados por vírgula).
const RAIZES_PADRAO = "13881630";

function raizesProprias() {
    return String(process.env.CNPJS_PROPRIOS || RAIZES_PADRAO).split(",")
        .map(s => s.replace(/\D/g, "").slice(0, 8)).filter(s => s.length === 8);
}

function ehCnpjProprio(cnpj) {
    const d = String(cnpj == null ? "" : cnpj).replace(/\D/g, "");
    if (d.length !== 14) return false;
    return raizesProprias().includes(d.slice(0, 8));
}

module.exports = { ehCnpjProprio, raizesProprias, RAIZES_PADRAO };
