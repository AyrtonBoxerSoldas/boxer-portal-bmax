const R = require("./pci12Rastreio.service");

function deps(labelsAtuais = [{ id: "1" }]) {
    const c = { campos: [], etiquetas: [], comentarios: [] };
    const d = {
        modo: "pipefy", resolverCardId: async id => "C" + id,
        pipefyFetch: async (q, v) => { if (/updateCard/.test(q)) { c.etiquetas.push(v.l); return {}; } return { card: { labels: labelsAtuais } }; },
        updateCardField: async (id, campo, valor) => { c.campos.push([campo, valor]); }, createComment: async (id, t) => { c.comentarios.push(t); },
    };
    return { d, c };
}

describe("Rastreio do 12a no Pipefy (etiquetas, campos e comentário para relatórios/ROI/MQL)", () => {
    test("revenda assumiu: etiqueta 'Revenda atende' SOMADA às existentes + data de assumir + data em que vencem os 60 dias", async () => {
        const { d, c } = deps([{ id: "318205346" }, { id: "9" }]);
        const r = await R.registrarAssumiu("5", new Date("2026-12-01T15:00:00Z"), d);
        expect(r.ok).toBe(true);
        expect(c.etiquetas[0]).toEqual(["318205346", "9", R.ETIQUETAS.atende.id]);   // nenhuma etiqueta antiga some
        expect(c.campos).toEqual([["revenda_assumiu_em_12a", "2026-12-01"], ["prazo_12a_vence_em", "2027-01-30"]]);
    });

    test("vendido: etiqueta de venda + data de fechamento (hoje, em Brasília)", async () => {
        const { d, c } = deps();
        await R.registrarVendido("5", d);
        expect(c.etiquetas[0]).toContain(R.ETIQUETAS.vendido.id);
        expect(c.campos[0][0]).toBe("data_de_fechamento"); expect(c.campos[0][1]).toBe(R.dataIso());
    });

    test("perdido: motivo do Portal vira opção do Pipefy, observação guarda o texto original e quem perdeu", async () => {
        const { d, c } = deps();
        await R.registrarPerdido("5", { motivo: "Preço acima do esperado", observacao: "achou mais barato", usuario: "mil", revenda: "Mil Máquinas" }, d);
        const por = Object.fromEntries(c.campos);
        expect(por.motivo_de_perda).toBe("PREÇO FORA DE MERCADO/NÃO APROVOU PREÇO");
        expect(por.observa_o_da_perda).toContain("Preço acima do esperado"); expect(por.observa_o_da_perda).toContain("achou mais barato"); expect(por.observa_o_da_perda).toContain("Mil Máquinas");
        expect(c.etiquetas[0]).toContain(R.ETIQUETAS.perdido.id);
    });

    test("todo motivo do Portal tem opção equivalente no Pipefy; motivo desconhecido cai em OUTROS", async () => {
        const { MOTIVOS_PERDA } = require("./negociacaoStatus.service");
        for (const m of MOTIVOS_PERDA) expect(R.MOTIVO_PIPEFY[m]).toBeTruthy();
        const { d, c } = deps(); await R.registrarPerdido("5", { motivo: "algo novo" }, d);
        expect(Object.fromEntries(c.campos).motivo_de_perda).toBe("OUTROS");
    });

    test("prazo de 60 dias vencido: etiqueta, fechamento, motivo SEM RETORNO, observação e COMENTÁRIO", async () => {
        const { d, c } = deps();
        await R.registrarVencido("5", d);
        const por = Object.fromEntries(c.campos);
        expect(por.motivo_de_perda).toBe("SEM RETORNO"); expect(por.observa_o_da_perda).toMatch(/60 dias/);
        expect(c.comentarios[0]).toMatch(/prazo de 60 dias/); expect(c.etiquetas[0]).toContain(R.ETIQUETAS.vencido.id);
    });

    test("falha em um passo NÃO impede os demais e é reportada (nunca derruba a ação principal)", async () => {
        const { d, c } = deps();
        d.updateCardField = async (id, campo) => { if (campo === "data_de_fechamento") throw new Error("Acesso negado"); c.campos.push([campo]); };
        const r = await R.registrarPerdido("5", { motivo: "Outro" }, d);
        expect(r.ok).toBe(false); expect(r.falhas[0].passo).toBe("fechamento"); expect(c.campos.map(x => x[0])).toContain("motivo_de_perda");
    });

    test("fora do Pipefy (CRM_PROVIDER diferente) não faz nada", async () => {
        const r = await R.registrarVendido("5"); expect(r.ok).toBe(false);
    });
});
