// Diagnóstico somente leitura: por que o card "Freitas e Torres" não mostra
// contato no painel. Acha o card no Pipefy pelo CNPJ, lê o campo "Contato"
// conectado, busca o registro na tabela certa (tabelaContatoDoPipe) e também
// pergunta direto à API quais campos essa tabela realmente tem hoje —
// comparando com o que o código assume (campoTelefone hardcoded null pra
// "Contatos (RD)", ver pipefyConstants.js). Nenhuma gravação é feita.
// Uso: node scripts/diag-contato-freitas-torres-16-12-2026.js <cnpj>
require("dotenv").config({ quiet: true });
const { pipefyFetch, findCardsByFieldValue, getCard, getTableRecord } = require("../src/services/pipefy.service");
const { pipeConfig, nomeDoPipePorId, tabelaContatoDoPipe } = require("../src/config/pipefyConstants");

async function getTableFields(tableId) {
    const QUERY = `
        query($id: ID!) {
            table(id: $id) { id name table_fields { id label } }
        }`;
    const dados = await pipefyFetch(QUERY, { id: tableId });
    return dados.table;
}

(async () => {
    const cnpj = process.argv[2] || "21.341.719/0001-66";
    const nomePipe = "CRM BOXER SOLDAS";
    const configPipe = pipeConfig(nomePipe);
    const campoCnpjId = configPipe.campos["CNPJ"];

    console.log("Buscando card por CNPJ", cnpj, "no pipe", nomePipe, "(id", configPipe.id + ")");
    const achados = await findCardsByFieldValue(configPipe.id, campoCnpjId, cnpj);
    if (!achados.length) {
        console.log("Nenhum card achado com esse CNPJ nesse pipe.");
        process.exit(0);
    }

    for (const achado of achados) {
        console.log("\n=== CARD", achado.id, "|", achado.title, "| fase:", achado.current_phase?.name);
        const card = await getCard(achado.id);
        const nomePipeDoCard = nomeDoPipePorId(card.pipe?.id) || "BMAX";
        console.log("pipe do card:", card.pipe?.name, "(" + nomePipeDoCard + ")");

        const campoContatoId = pipeConfig(nomePipeDoCard).campos["Contato"];
        console.log("ID configurado pro campo 'Contato' nesse pipe:", campoContatoId);

        const campoContato = (card.fields || []).find(f => f.field.id === campoContatoId);
        console.log("campo 'Contato' no card (bruto):", JSON.stringify(campoContato));

        const idsContato = campoContato?.connectedRepoItems?.map(i => i.id) || [];
        console.log("IDs conectados no campo Contato:", idsContato);

        const tabelaContato = tabelaContatoDoPipe(nomePipeDoCard);
        console.log("tabelaContatoDoPipe() pra esse pipe:", JSON.stringify(tabelaContato));

        if (tabelaContato.id) {
            const defTabela = await getTableFields(tabelaContato.id);
            console.log("Campos REAIS da tabela", defTabela?.name, "(" + tabelaContato.id + "):", JSON.stringify(defTabela?.table_fields));
        }

        if (idsContato.length) {
            const registro = await getTableRecord(idsContato[0]);
            console.log("Registro de contato conectado (bruto):", JSON.stringify(registro));
        } else {
            console.log("Nenhum ID conectado no campo Contato — o card pode estar usando campos de texto diretos em vez de conector. Listando TODOS os campos do card:");
            console.log(JSON.stringify((card.fields || []).map(f => ({ id: f.field.id, nome: f.name, valor: f.value }))));
        }
    }
})().catch(e => { console.error("ERRO", e.message); process.exit(1); });
