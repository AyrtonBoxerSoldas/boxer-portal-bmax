const path = require("path");
const fs = require("fs");
const { ESTADOS } = require("../config/constants");

// Fonte única do responsável (vendedor técnico) por município: planilha IBGE de 17/11/2026 + divisão dos DDDs 14/19/35 de 30/11/2026.
const jsonPath = path.join(__dirname, "../data/ibge_area_vendedores_2026-11-30.json");
const xlsxPath = path.join(__dirname, "../data/Base IBGE_Area Vendedores Boxer.xlsx");

let cachedData = null;

function loadData() {
    if (cachedData) return cachedData;

    if (fs.existsSync(jsonPath)) {
        const raw = fs.readFileSync(jsonPath, "utf-8");
        cachedData = JSON.parse(raw).data.map(e => ({ municipio: e.municipio, estado: e.estado, responsavel: e.vendedorTecnico }));
        return cachedData;
    }

    const ExcelJS = require("exceljs");
    return null;
}

function normalizarMunicipio(nome) {
    return String(nome || "")
        .normalize("NFD").replace(/[̀-ͯ]/g, "")
        .trim().toUpperCase();
}

function resolveEstadoSigla(estado) {
    const valor = String(estado || "").trim();

    if (valor.length > 2) {
        const nomeEncontrado = Object.keys(ESTADOS).find(
            nome => nome.toUpperCase() === valor.toUpperCase()
        );
        if (nomeEncontrado) return ESTADOS[nomeEncontrado];
    }

    return valor.toUpperCase();
}

async function lerPlanilhaResponsavel(municipio, estado) {
    const estadoNormalizado = resolveEstadoSigla(estado);

    let data = loadData();

    const municipioNormalizado = normalizarMunicipio(municipio);

    if (data) {
        const entry = data.find(
            e => normalizarMunicipio(e.municipio) === municipioNormalizado && String(e.estado || "").trim().toUpperCase() === estadoNormalizado
        );
        return entry ? entry.responsavel : null;
    }

    const ExcelJS = require("exceljs");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(xlsxPath);
    const worksheet = workbook.getWorksheet("Base IBGE");

    let linha = 0;
    worksheet.getColumn(17).eachCell((cell, rowNumber) => {
        if (normalizarMunicipio(cell.value) === municipioNormalizado) {
            const estadoCell = String(worksheet.getCell(rowNumber, 2).value || "").trim().toUpperCase();
            if (estadoCell === estadoNormalizado) {
                linha = rowNumber;
            }
        }
    });

    if (!linha) return null;
    return worksheet.getCell(linha, 21).value || null;
}

module.exports = {
    lerPlanilhaResponsavel
};
