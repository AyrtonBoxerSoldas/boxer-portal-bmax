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

    test("prazo de 60 dias vencido, card devolvido ao vendedor técnico: comentário avisa quem é o responsável (17-21/12/2026)", async () => {
        const { d, c } = deps();
        await R.registrarVencido("5", d, { responsavelNome: "Carlos" });
        expect(c.comentarios[0]).toMatch(/prazo de 60 dias/);
        expect(c.comentarios[0]).toContain("Carlos");
    });

    test("prazo de 60 dias vencido, sem responsável encontrado: comentário não cita devolução", async () => {
        const { d, c } = deps();
        await R.registrarVencido("5", d);
        expect(c.comentarios[0]).not.toMatch(/Responsável devolvido/);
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

    describe("troca RD: Indústria -> RD: BMAX ao vender o 12A (PCI12A_TROCA_ETIQUETA)", () => {
        const pipe = [{ id: "318205346", name: "RD: Indústria" }, { id: "777", name: "RD: BMAX" }];
        const mk = (modoTroca, vivo) => {
            const { d, c } = deps(vivo);
            d.getPipeLabels = async () => pipe; d.modoTroca = modoTroca;
            return { d, c };
        };
        test("simulação (padrão): só soma a etiqueta de venda, não troca nada", async () => {
            const { d, c } = mk(undefined, [{ id: "318205346", name: "RD: Indústria" }, { id: "9", name: "Meta Ads" }]);
            await R.registrarVendido("5", d);
            expect(c.etiquetas).toHaveLength(1);   // só a etiqueta 12A – Vendido
            expect(c.etiquetas[0]).not.toContain("777");
        });
        test("ligado: tira RD: Indústria, põe RD: BMAX e 12A – Vendido, preserva as outras", async () => {
            const { d, c } = mk("ligado", [{ id: "318205346", name: "RD: Indústria" }, { id: "9", name: "Meta Ads" }]);
            const r = await R.registrarVendido("5", d);
            expect(r.ok).toBe(true);
            expect(c.etiquetas[c.etiquetas.length - 1]).toEqual(["9", "777", R.ETIQUETAS.vendido.id]);
        });
        test("ligado e já trocado: não grava de novo", async () => {
            const { d, c } = mk("ligado", [{ id: "9", name: "Meta Ads" }, { id: "777", name: "RD: BMAX" }, { id: R.ETIQUETAS.vendido.id, name: "12A – Vendido (revenda)" }]);
            const r = await R.trocarEtiquetaVendido(d, "C5");
            expect(r.trocou).toBe(false);
            expect(c.etiquetas).toHaveLength(0);
        });
        test("venda detectada fora do botão: soma a etiqueta de venda e troca, sem mexer no fechamento", async () => {
            const { d, c } = mk("ligado", [{ id: "318205346", name: "RD: Indústria" }]);
            await R.registrarVendidoDetectado("5", d);
            expect(c.campos).toEqual([]);
            expect(c.etiquetas[c.etiquetas.length - 1]).toEqual(["777", R.ETIQUETAS.vendido.id]);
        });
        test("sem a etiqueta RD: BMAX no pipe: falha avisada (ok=false), a venda não é desfeita", async () => {
            const { d } = mk("ligado", [{ id: "318205346" }]);
            d.getPipeLabels = async () => [{ id: "318205346", name: "RD: Indústria" }];
            const r = await R.registrarVendido("5", d);
            expect(r.ok).toBe(false); expect(r.falhas[0].passo).toBe("troca de etiqueta");
        });
    });
});
