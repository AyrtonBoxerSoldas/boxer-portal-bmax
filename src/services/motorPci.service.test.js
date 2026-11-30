const M = require("./motorPci.service");

// Casos resolvidos do prompt-base (seção 13): o motor tem que reproduzi-los.
const decide = (f, cfg) => M.decidirPci(f, cfg);

describe("decidirPci: os 16 PCIs do Motor (origem Boxer)", () => {
    test.each([
        ["robô sem revenda e sem rep", { produto: "robo", revProx: false, repAtivo: false }, 1],
        ["robô sem revenda, com rep", { produto: "robo", revProx: false, repAtivo: true }, 2],
        ["robô com revenda no raio (sem rep) = caso 11", { produto: "robo", revProx: true, repAtivo: false }, 3],
        ["robô com revenda no raio e rep", { produto: "robo", revProx: true, repAtivo: true }, 3],
        ["laser sem revenda e sem rep", { produto: "laser", revProx: false, repAtivo: false }, 4],
        ["laser sem revenda, com rep = caso 2", { produto: "laser", revProx: false, repAtivo: true }, 5],
        ["laser com revenda = caso 3 e 4", { produto: "laser", revProx: true, repAtivo: true }, 6],
        ["máquina > R$25k sem revenda e sem rep", { produto: "maquina", valor: 60000, revProx: false, repAtivo: false }, 7],
        ["máquina > R$25k sem revenda, com rep", { produto: "maquina", valor: 60000, revProx: false, repAtivo: true }, 8],
        ["máquina > R$25k com revenda = caso 5", { produto: "maquina", valor: 60000, revProx: true, repAtivo: true }, 9],
        ["máquina ≤ R$25k sem revenda e sem rep", { produto: "maquina", valor: 18000, revProx: false, repAtivo: false }, 10],
        ["máquina ≤ R$25k sem revenda, com rep = caso 7", { produto: "maquina", valor: 18000, revProx: false, repAtivo: true }, 11],
        ["máquina ≤ R$25k com revenda = caso 6 (PCI 12 provisório)", { produto: "maquina", valor: 18000, revProx: true, repAtivo: true }, 12],
    ])("%s", (_nome, parcial, esperado) => {
        const r = decide({ origem: "boxer", ...parcial });
        expect(r.estado).toBe("definido");
        expect(r.codigo).toBe(esperado);
        expect(r.pci).toBe(`PCI ${esperado}`);
        expect(r.pendenteDecisaoRevenda48h).toBe(esperado === 12);
    });
    test("exatamente R$ 25.000 conta como ≤ 25k (PCI 10/11/12)", () => {
        expect(decide({ origem: "boxer", produto: "maquina", valor: 25000, revProx: false, repAtivo: false }).codigo).toBe(10);
        expect(decide({ origem: "boxer", produto: "maquina", valor: 25000.01, revProx: false, repAtivo: false }).codigo).toBe(7);
    });
    test("o corte de valor é configurável", () => {
        expect(decide({ origem: "boxer", produto: "maquina", valor: 30000, revProx: false, repAtivo: false }, { nfCorte: 40000 }).codigo).toBe(10);
    });
});

describe("decidirPci: dúvida e fora de alcance", () => {
    test("máquina sem valor: dúvida, PCI vazio, diz o que falta", () => {
        const r = decide({ origem: "boxer", produto: "maquina", valor: null, revProx: false, repAtivo: false });
        expect(r).toMatchObject({ estado: "duvida", pci: null });
        expect(r.faltando.join(" ")).toMatch(/valor estimado/);
    });
    test("robô e laser nunca pedem valor", () => {
        expect(decide({ origem: "boxer", produto: "robo", valor: null, revProx: false, repAtivo: false }).estado).toBe("definido");
        expect(decide({ origem: "boxer", produto: "laser", valor: null, revProx: true, repAtivo: true }).estado).toBe("definido");
    });
    test("sem produto, sem localização ou sem informação de representante: dúvida com a lista", () => {
        const r = decide({ origem: "boxer", produto: null, revProx: null, repAtivo: null });
        expect(r.estado).toBe("duvida");
        expect(r.faltando.length).toBe(3);
    });
    test("lead de origem revenda: o agente não decide (o Portal define 13 a 16)", () => {
        expect(decide({ origem: "revenda", produto: "robo", revProx: true, repAtivo: true })).toMatchObject({ estado: "nao_se_aplica", pci: null });
    });
    test("origem desconhecida é dúvida", () => {
        expect(decide({ origem: null, produto: "robo", revProx: false, repAtivo: false }).faltando.join(" ")).toMatch(/origem/);
    });
});

describe("revendasNoRaio: ordem do Motor", () => {
    const base = { lat: -23.5, lng: -47.4 };   // perto de Sorocaba/Votorantim
    const rev = (nome, classe, dLat, over = {}) => ({ nome, classe, ativo: true, lat: base.lat + dLat, lng: base.lng, ...over });
    test("≤3 km vence qualquer classe; depois Diamante > Ouro > Prata; empate pela mais próxima (casos 3 e 4)", () => {
        const l = M.revendasNoRaio(base, [rev("Ouro 12km", "Ouro", 0.108), rev("Diamante 40km", "Diamante", 0.36), rev("Prata 2km", "Prata", 0.018)]);
        expect(l.map(r => r.nome)).toEqual(["Prata 2km", "Diamante 40km", "Ouro 12km"]);
        const l2 = M.revendasNoRaio(base, [rev("Ouro 12km", "Ouro", 0.108), rev("Diamante 40km", "Diamante", 0.36)]);
        expect(l2[0].nome).toBe("Diamante 40km");
    });
    test("fora do raio, inativa, sem coordenadas ou sem classe do programa não contam", () => {
        const l = M.revendasNoRaio(base, [rev("Longe 60km", "Ouro", 0.54), rev("Inativa", "Ouro", 0.05, { ativo: false }), rev("Sem coord", "Ouro", 0.05, { lat: null }), rev("Não aplica", "Não Aplica", 0.05)]);
        expect(l).toEqual([]);
    });
    test("sem coordenadas do lead não calcula distância", () => {
        expect(M.revendasNoRaio(null, [rev("X", "Ouro", 0.05)])).toEqual([]);
    });
});

describe("classificar", () => {
    const revendas = [{ nome: "Revenda A", nome_rd: "01 Revenda A", classe: "Ouro", ativo: true, lat: -23.55, lng: -47.4 }];
    const geo = (over = {}) => ({ coords: { lat: -23.5, lng: -47.4 }, ibge: "3557006", repBmax: "Victor", ...over });
    test("laser com revenda e rep: PCI 6, revenda principal e nome do representante", () => {
        const r = M.classificar({ produto: { produto: "laser" }, valor: null, origem: "boxer", geo: geo(), revendas });
        expect(r).toMatchObject({ estado: "definido", pci: "PCI 6", representante: "Victor" });
        expect(r.revenda).toMatchObject({ nome: "01 Revenda A", classe: "Ouro" });
    });
    test("PCI 12 sugere classe 6 e avisa da decisão da revenda", () => {
        const r = M.classificar({ produto: { produto: "maquina" }, valor: 18000, origem: "boxer", geo: geo(), revendas });
        expect(r).toMatchObject({ pci: "PCI 12", classePrecoSugerida: 6, pendenteDecisaoRevenda48h: true });
    });
    test("revenda no raio sem representante na cobertura: PCI 3/6/9/12 continua e gera alerta (caso 11)", () => {
        const r = M.classificar({ produto: { produto: "robo" }, valor: null, origem: "boxer", geo: geo({ repBmax: null }), revendas });
        expect(r.pci).toBe("PCI 3");
        expect(r.alertas.join(" ")).toMatch(/sem representante/);
    });
    test("sem coordenadas: dúvida (não estima distância)", () => {
        const r = M.classificar({ produto: { produto: "laser" }, valor: null, origem: "boxer", geo: { coords: null, ibge: null }, revendas });
        expect(r.estado).toBe("duvida");
    });
    test("laser com Diamante no raio sinaliza apoio de demonstração", () => {
        const r = M.classificar({ produto: { produto: "laser" }, valor: null, origem: "boxer", geo: geo(), revendas: [{ ...revendas[0], classe: "Diamante" }] });
        expect(r.apoioDiamante).toEqual({ nome: "01 Revenda A" });
    });
});

describe("produtoDoCard e lerValor", () => {
    test("segmento manda; depois o texto da máquina; dica de título só como fraca", () => {
        expect(M.produtoDoCard({ segmento: "Laser" }).produto).toBe("laser");
        expect(M.produtoDoCard({ segmento: "Robo" }).produto).toBe("robo");
        expect(M.produtoDoCard({ maquina: "Hardmig 325" }).produto).toBe("maquina");
        expect(M.produtoDoCard({ maquina: "LQ 1250" }).produto).toBe("laser");
        const fraca = M.produtoDoCard({ titulo: "FCF AÇO FORTE METALÚRGICA – LASER" });
        expect(fraca).toMatchObject({ produto: "laser", fraca: true });
        expect(M.produtoDoCard({ titulo: "Serralheria do João" }).produto).toBeNull();
    });
    test("'Máquinas' de segmento sozinho vira máquina, mas o texto da máquina pode dizer laser", () => {
        expect(M.produtoDoCard({ segmento: "Máquinas", maquina: "Laser LQ1550" }).produto).toBe("laser");
        expect(M.produtoDoCard({ segmento: "Máquinas" }).produto).toBe("maquina");
    });
    test("lerValor entende o formato do Pipefy", () => {
        expect(M.lerValor("55.000,00")).toBe(55000);
        expect(M.lerValor("6.659,00")).toBe(6659);
        expect(M.lerValor("3.760,73")).toBe(3760.73);
        expect(M.lerValor("")).toBeNull();
        expect(M.lerValor(null)).toBeNull();
        expect(M.lerValor("0")).toBeNull();
    });
});

describe("faixa de valor e responsável do card (regras de 30/11/2026)", () => {
    test("faixa de valor vira o valor-limite; 'Não se aplica' não informa valor", () => {
        expect(M.valorDaFaixa("Até R$ 25 mil")).toBe(25000);
        expect(M.valorDaFaixa("Acima de R$ 25 mil")).toBe(25000.01);
        expect(M.valorDaFaixa("Não se aplica (robô ou laser)")).toBeNull();
        expect(M.valorDaFaixa(null)).toBeNull();
        expect(M.decidirPci({ origem: "boxer", produto: "maquina", valor: M.valorDaFaixa("Até R$ 25 mil"), revProx: false, repAtivo: false }).codigo).toBe(10);
        expect(M.decidirPci({ origem: "boxer", produto: "maquina", valor: M.valorDaFaixa("Acima de R$ 25 mil"), revProx: false, repAtivo: false }).codigo).toBe(7);
        expect(M.decidirPci({ origem: "boxer", produto: "maquina", valor: M.valorDaFaixa("Não se aplica (robô ou laser)"), revProx: false, repAtivo: false }).estado).toBe("duvida");
    });
    const area = { vendedorTecnico: "Carlos", tecnicoAplicacao: "Ramon", comercial: "Interno - Cris" };
    test("PCI 1 a 11: Vendedor Técnico do município; PCI 12: André; sem área: sem responsável", () => {
        expect(M.responsavelDoCard({ codigo: 6, area })).toMatchObject({ nome: "Carlos" });
        expect(M.responsavelDoCard({ codigo: 12, area })).toMatchObject({ nome: "André Coelho" });
        expect(M.responsavelDoCard({ codigo: 9, area: null }).nome).toBeNull();
        expect(M.responsavelDoCard({ codigo: null, area }).nome).toBeNull();
    });
});

describe("origem do lead (decisão do André, 30/11/2026)", () => {
    const D = require("./motorPciDados.service");
    test("revenda: etiqueta RD: BMAX, criado por revenda/representante, ou criado pelo ADM em nome de revenda", () => {
        expect(D.origemDoCard({ etiquetas: ["RD: BMAX"] }).origem).toBe("revenda");
        expect(D.origemDoCard({ etiquetas: [], negociacaoPapel: "revenda", negociacaoRevenda: null }).origem).toBe("revenda");
        expect(D.origemDoCard({ etiquetas: [], negociacaoPapel: "representante" }).origem).toBe("revenda");
        expect(D.origemDoCard({ etiquetas: [], negociacaoPapel: "adm", negociacaoRevenda: "Luitex" }).origem).toBe("revenda");
    });
    test("Boxer: SDR-IA, anúncios, sem etiqueta e ADM sem revenda informada", () => {
        expect(D.origemDoCard({ etiquetas: ["Qualificado"] }).origem).toBe("boxer");
        expect(D.origemDoCard({ etiquetas: ["Meta Ads"] }).origem).toBe("boxer");
        expect(D.origemDoCard({ etiquetas: [] }).origem).toBe("boxer");
        for (const sem of [null, "", "Sem revenda", "-"]) expect(D.origemDoCard({ etiquetas: [], negociacaoPapel: "adm", negociacaoRevenda: sem }).origem).toBe("boxer");
    });
});

describe("planilha de áreas (17/11/2026)", () => {
    const D = require("./motorPciDados.service");
    test("tem os 5.571 municípios e os três responsáveis", () => {
        const votorantim = D.areaDoMunicipio("3557006");
        expect(votorantim).toMatchObject({ municipio: "Votorantim", estado: "SP", vendedorTecnico: "Max", tecnicoAplicacao: "Marcos" });
        expect(D.areaDoMunicipio("0000000")).toBeNull();
        expect(require("../data/ibge_area_vendedores_2026-11-17.json").count).toBe(5571);
    });
});
