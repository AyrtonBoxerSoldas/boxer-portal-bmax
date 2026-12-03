const { ufDeTexto, descobrirUf } = require("./ufDoLead.service");

describe("ufDeTexto", () => {
    test("aceita sigla, nome com/sem acento e 'Nome (UF)'", () => {
        for (const t of ["SP", "sp", "São Paulo", "sao paulo", "São Paulo (SP)", " Minas Gerais "]) expect(ufDeTexto(t)).toMatch(/^(SP|MG)$/);
        expect(ufDeTexto("sao paulo")).toBe("SP");
        expect(ufDeTexto("Minas Gerais")).toBe("MG");
    });
    test("lixo e vazio viram null", () => {
        expect(ufDeTexto("")).toBeNull();
        expect(ufDeTexto(null)).toBeNull();
        expect(ufDeTexto("XX")).toBeNull();
        expect(ufDeTexto("Atlantida")).toBeNull();
    });
});

describe("descobrirUf (Estado obrigatório e automático)", () => {
    const apis = (cep, cnpj) => ({ cepApi: jest.fn().mockResolvedValue(cep), cnpjApi: jest.fn().mockResolvedValue(cnpj) });
    test("sem Estado digitado: usa o do CEP; sem CEP, o do CNPJ", async () => {
        expect(await descobrirUf({ estado: "", cep: "13495000", cnpj: "1" }, apis("SP", "MG"))).toEqual({ uf: "SP", fonte: "cep" });
        expect(await descobrirUf({ estado: undefined, cep: "00000000", cnpj: "1" }, apis(null, "MG"))).toEqual({ uf: "MG", fonte: "cnpj" });
    });
    test("Estado digitado e válido que combina com o CEP: segue", async () => {
        expect(await descobrirUf({ estado: "São Paulo", cep: "13495000", cnpj: "1" }, apis("SP", null))).toEqual({ uf: "SP", fonte: "digitado" });
    });
    test("Estado digitado diferente do CEP: bloqueia com mensagem clara", async () => {
        await expect(descobrirUf({ estado: "MG", cep: "13495000", cnpj: "1" }, apis("SP", null))).rejects.toThrow(/CEP 13495000 é de SP.*MG/);
    });
    test("Estado digitado inválido: bloqueia", async () => {
        await expect(descobrirUf({ estado: "Atlantida", cep: "13495000", cnpj: "1" }, apis("SP", null))).rejects.toThrow(/Estado inválido/);
    });
    test("não achou em lugar nenhum: bloqueia (Estado é obrigatório)", async () => {
        await expect(descobrirUf({ estado: "", cep: "1", cnpj: "1" }, apis(null, null))).rejects.toThrow(/Estado é obrigatório/);
    });
    test("falha de rede nas consultas não derruba quem digitou o Estado", async () => {
        const falha = { cepApi: jest.fn().mockRejectedValue(new Error("rede")), cnpjApi: jest.fn().mockRejectedValue(new Error("rede")) };
        expect(await descobrirUf({ estado: "SP", cep: "1", cnpj: "1" }, falha)).toEqual({ uf: "SP", fonte: "digitado" });
        await expect(descobrirUf({ estado: "", cep: "1", cnpj: "1" }, falha)).rejects.toThrow(/Estado é obrigatório/);
    });
});
