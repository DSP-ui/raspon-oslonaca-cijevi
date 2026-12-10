// KONSTANTE PRORAČUNA
const MAX_DEFLECTION_MM = 10;           // Dopušteni progib (mm)
const MAX_STRESS_MPA = 22;              // Dopušteno naprezanje (MPa = N/mm2)
const DEFAULT_INSULATION_DENSITY = 145; // Zadana gustoća izolacije (kg/m3)
const ALUMINUM_DENSITY = 2700;          // Gustoća aluminijskog lima (kg/m3)
const WATER_DENSITY = 1000;             // Gustoća vode (kg/m3)
const GRAVITY = 9.80665;                // Gravitacijsko ubrzanje (m/s2)

// STROŽI MODEL: slobodno oslonjena cijev između dva oslonca (M = qL²/8, δ = 5qL⁴/384EI)
const K_STRESS = 8;
const K_DEFL = 384 / 5;

// SVOJSTVA MATERIJALA (automatski dodatak za koroziju i tablica E(T) u MPa)
const MATERIALS = {
    carbon: {
        name: "Ugljični čelik",
        density: 7850,
        corrosionAllowance: 1.5, // mm
        eTable: [
            [-75, 208000],
            [20, 203390],
            [50, 201000],
            [100, 198000],
            [150, 195000],
            [200, 191000],
            [250, 187000],
            [300, 183000],
            [350, 178000],
            [400, 173000],
            [450, 165000],
            [500, 155000]
        ]
    },
    stainless: {
        name: "Nehrđajući čelik (AISI)",
        density: 7950,
        corrosionAllowance: 0, // mm
        eTable: [
            [-75, 201000],
            [20, 195120],
            [50, 194000],
            [100, 192000],
            [150, 188000],
            [200, 184000],
            [250, 180000],
            [300, 176000],
            [350, 172000],
            [400, 168000],
            [450, 164000],
            [500, 160000]
        ]
    }
};

function interpolateE(table, tempC) {
    if (tempC <= table[0][0]) return table[0][1];
    if (tempC >= table[table.length - 1][0]) return table[table.length - 1][1];

    for (let i = 0; i < table.length - 1; i++) {
        const [t1, e1] = table[i];
        const [t2, e2] = table[i + 1];
        if (tempC >= t1 && tempC <= t2) {
            return e1 + ((tempC - t1) / (t2 - t1)) * (e2 - e1);
        }
    }
    return table[1][1];
}

function formatNumber(value, decimals = 2) {
    return Number(value.toFixed(decimals)).toString();
}

function formatThousands(value) {
    return Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function clearWarnings() {
    const warningBox = document.getElementById("warningBox");
    warningBox.hidden = true;
    warningBox.textContent = "";

    document.querySelectorAll("input.is-invalid").forEach(function (el) {
        el.classList.remove("is-invalid");
    });
}

function showOutOfRangeWarning(message, inputEl) {
    const warningBox = document.getElementById("warningBox");
    warningBox.textContent = message;
    warningBox.hidden = false;

    if (inputEl) {
        inputEl.classList.add("is-invalid");
    }

    document.getElementById("resultSpanMm").textContent = "—";
    document.getElementById("resultSpanM").textContent = "(izvan raspona)";
    document.getElementById("drawSpan").textContent = "L = —";

    const badge = document.getElementById("governingBadge");
    badge.textContent = "—";
    badge.classList.remove("is-deflection");

    document.getElementById("criteriaDetail").textContent = "—";
    document.getElementById("resultWeight").textContent = "—";
    document.getElementById("resultModulus").textContent = "—";
}

function syncFluidDensityState() {
    const fluid = document.getElementById("fluid").value;
    const densityInput = document.getElementById("fluidDensity");

    if (fluid === "gas") {
        densityInput.value = 0;
        densityInput.disabled = true;
    } else if (fluid === "water") {
        densityInput.value = WATER_DENSITY;
        densityInput.disabled = true;
    } else {
        densityInput.disabled = false;
    }
}

function handleFluidChange() {
    syncFluidDensityState();

    if (document.getElementById("fluid").value === "custom") {
        const densityInput = document.getElementById("fluidDensity");
        densityInput.focus();
        densityInput.select();
    }

    calculate();
}

function syncInsulationDensityState() {
    const insulation = parseFloat(document.getElementById("insulation").value);
    const densityRow = document.getElementById("insulationDensityRow");
    const densityInput = document.getElementById("insulationDensity");

    if (!Number.isFinite(insulation) || insulation <= 0) {
        densityRow.hidden = true;
    } else {
        if (densityRow.hidden && !densityInput.value) {
            densityInput.value = DEFAULT_INSULATION_DENSITY;
        }
        densityRow.hidden = false;
    }
}

function syncCladdingThicknessState() {
    const cladding = document.getElementById("cladding").value;
    const thicknessRow = document.getElementById("claddingThicknessRow");
    const claddingInput = document.getElementById("claddingThickness");

    if (cladding === "none") {
        claddingInput.value = 0;
        thicknessRow.hidden = true;
    } else {
        if (thicknessRow.hidden && (!claddingInput.value || parseFloat(claddingInput.value) <= 0)) {
            claddingInput.value = 1;
        }
        thicknessRow.hidden = false;
    }
}

function handleCladdingChange() {
    syncCladdingThicknessState();

    if (document.getElementById("cladding").value === "aluminum") {
        const claddingInput = document.getElementById("claddingThickness");
        claddingInput.focus();
        claddingInput.select();
    }

    calculate();
}

function calculate() {
    clearWarnings();
    syncFluidDensityState();
    syncInsulationDensityState();
    syncCladdingThicknessState();

    const dInput = document.getElementById("outerDiameter");
    const tInput = document.getElementById("wallThickness");
    const tempInput = document.getElementById("temperature");
    const fluidDensityInput = document.getElementById("fluidDensity");
    const insInput = document.getElementById("insulation");
    const insDensityInput = document.getElementById("insulationDensity");
    const cladInput = document.getElementById("claddingThickness");

    const D = parseFloat(dInput.value);
    const t = parseFloat(tInput.value);
    const materialKey = document.getElementById("material").value;
    const tempC = parseFloat(tempInput.value);
    const fluid = document.getElementById("fluid").value;
    const fluidDensity = parseFloat(fluidDensityInput.value);
    const insulation = parseFloat(insInput.value);
    const insulationDensityRaw = parseFloat(insDensityInput.value);
    const insulationDensity = insulation > 0 ? insulationDensityRaw : DEFAULT_INSULATION_DENSITY;
    const cladding = document.getElementById("cladding").value;
    const claddingThickness = parseFloat(cladInput.value);

    const material = MATERIALS[materialKey];
    const ca = material.corrosionAllowance;

    // PROVJERA RASPONA UNOSA (ŽUTA OBAVIJEST ISPOD UNOSA)
    if (!Number.isFinite(D) || D < 0.1 || D > 5000) {
        showOutOfRangeWarning("Vanjski promjer cijevi (D) je izvan raspona (dopušteno od 0.1 do 5000 mm).", dInput);
        return;
    }

    if (!Number.isFinite(t) || t < 0.1 || t > 500 || 2 * t >= D) {
        showOutOfRangeWarning("Debljina stijenke (t) je izvan raspona (dopušteno od 0.1 do 500 mm, manje od polovice vanjskog promjera).", tInput);
        return;
    }

    if (t - ca <= 0) {
        showOutOfRangeWarning("Za " + material.name.toLowerCase() + " dodatak za koroziju iznosi " + ca + " mm, pa debljina stijenke (t) mora biti veća od " + ca + " mm.", tInput);
        return;
    }

    if (!Number.isFinite(tempC) || tempC < -75 || tempC > 500) {
        showOutOfRangeWarning("Temperatura (T) je izvan raspona (dopušteno od -75 °C do 500 °C).", tempInput);
        return;
    }

    if (!Number.isFinite(fluidDensity) || fluidDensity < 0 || fluidDensity > 30000) {
        showOutOfRangeWarning("Gustoća fluida je izvan raspona (dopušteno od 0 do 30 000 kg/m³).", fluidDensityInput);
        return;
    }

    if (!Number.isFinite(insulation) || insulation < 0 || insulation > 500) {
        showOutOfRangeWarning("Debljina izolacije je izvan raspona (dopušteno od 0 do 500 mm).", insInput);
        return;
    }

    if (insulation > 0 && (!Number.isFinite(insulationDensity) || insulationDensity < 0 || insulationDensity > 5000)) {
        showOutOfRangeWarning("Gustoća izolacije je izvan raspona (dopušteno od 0 do 5000 kg/m³).", insDensityInput);
        return;
    }

    if (cladding === "aluminum" && (!Number.isFinite(claddingThickness) || claddingThickness < 0 || claddingThickness > 50)) {
        showOutOfRangeWarning("Debljina lima je izvan raspona (dopušteno od 0 do 50 mm).", cladInput);
        return;
    }

    const E = interpolateE(material.eTable, tempC); // MPa (N/mm2)

    // 1. GEOMETRIJA PRESJEKA
    const dInnerNominal = D - 2 * t;
    const tEffective = t - ca;
    const dInnerEffective = D - 2 * tEffective;

    const I = (Math.PI / 64) * (Math.pow(D, 4) - Math.pow(dInnerEffective, 4));
    const W = (2 * I) / D;

    // 2. MASE PO METRU DULJINE (kg/m)
    const pipeAreaM2 = (Math.PI / 4) * (D * D - dInnerNominal * dInnerNominal) * 1e-6;
    const massPipe = pipeAreaM2 * material.density;

    const fluidAreaM2 = (Math.PI / 4) * (dInnerNominal * dInnerNominal) * 1e-6;
    const massFluid = fluidAreaM2 * fluidDensity;

    const dInsOuter = D + 2 * insulation;
    const insAreaM2 = (Math.PI / 4) * (dInsOuter * dInsOuter - D * D) * 1e-6;
    const massInsulation = insulation > 0 ? insAreaM2 * insulationDensity : 0;

    const hasCladding = cladding === "aluminum" && claddingThickness > 0;
    const dCladOuter = dInsOuter + 2 * claddingThickness;
    const cladAreaM2 = (Math.PI / 4) * (dCladOuter * dCladOuter - dInsOuter * dInsOuter) * 1e-6;
    const massCladding = hasCladding ? cladAreaM2 * ALUMINUM_DENSITY : 0;

    const totalMassPerMeter = massPipe + massFluid + massInsulation + massCladding; // kg/m
    const q = (totalMassPerMeter * GRAVITY) / 1000; // N/mm

    // 3. IZRAČUN RASPONA PO OBA KRITERIJA (mm)
    const spanStressMm = Math.sqrt((K_STRESS * MAX_STRESS_MPA * W) / q);
    const spanDeflMm = Math.pow((K_DEFL * E * I * MAX_DEFLECTION_MM) / q, 0.25);

    const isDeflectionGoverning = spanDeflMm < spanStressMm;
    const maxSpanMm = Math.min(spanStressMm, spanDeflMm);
    const maxSpanM = maxSpanMm / 1000;

    // 4. GLAVNI REZULTAT
    document.getElementById("resultSpanMm").textContent = Math.round(maxSpanMm) + " mm";
    document.getElementById("resultSpanM").textContent = "(" + formatNumber(maxSpanM, 2) + " m)";

    // 5. SPOREDNI TEHNIČKI DETALJI
    const badge = document.getElementById("governingBadge");
    if (isDeflectionGoverning) {
        badge.textContent = "Progib (" + MAX_DEFLECTION_MM + " mm)";
        badge.classList.add("is-deflection");
    } else {
        badge.textContent = "Naprezanje (" + MAX_STRESS_MPA + " MPa)";
        badge.classList.remove("is-deflection");
    }

    document.getElementById("criteriaDetail").textContent =
        "Progib: " + Math.round(spanDeflMm) + " mm · Naprezanje: " + Math.round(spanStressMm) + " mm";

    document.getElementById("resultWeight").textContent = formatNumber(totalMassPerMeter, 2) + " kg/m";
    document.getElementById("resultModulus").textContent = formatThousands(E) + " MPa";

    const materialNote = materialKey === "carbon" ? "ugljični čelik" : "nehrđajući čelik";
    const insulationSummary = insulation > 0
        ? formatNumber(insulationDensity) + " kg/m³ (" + formatNumber(insulation) + " mm)"
        : "Bez izolacije";
    const claddingSummary = hasCladding
        ? formatNumber(claddingThickness) + " mm (" + ALUMINUM_DENSITY + " kg/m³)"
        : "Bez zaštitnog lima";

    document.getElementById("paramsSummary").innerHTML =
        "<li><span>Maksimalni progib</span><strong>" + MAX_DEFLECTION_MM + " mm</strong></li>" +
        "<li><span>Maksimalno naprezanje</span><strong>" + MAX_STRESS_MPA + " MPa</strong></li>" +
        "<li><span>Dodatak za koroziju</span><strong>" + ca + " mm (" + materialNote + ")</strong></li>" +
        "<li><span>Gustoća fluida</span><strong>" + formatNumber(fluidDensity) + " kg/m³</strong></li>" +
        "<li><span>Gustoća izolacije</span><strong>" + insulationSummary + "</strong></li>" +
        "<li><span>Zaštitni lim izolacije</span><strong>" + claddingSummary + "</strong></li>";

    // 6. AŽURIRANJE CRTEŽA
    let fluidLabel;
    if (fluid === "gas") {
        fluidLabel = "Plin / zrak";
    } else if (fluid === "water") {
        fluidLabel = "Voda (1000 kg/m³)";
    } else {
        fluidLabel = "Fluid (" + formatNumber(fluidDensity) + " kg/m³)";
    }

    document.getElementById("drawPipeInfo").textContent =
        "Ø " + formatNumber(D) + " × " + formatNumber(t) + " mm · " +
        material.name + " · " + fluidLabel + " · T = " + formatNumber(tempC) + " °C";

    document.getElementById("drawSpan").textContent = "L = " + Math.round(maxSpanMm) + " mm";

    const insLayer = document.getElementById("insulationLayer");
    const cladLayer = document.getElementById("claddingLayer");
    const cladTop = document.getElementById("claddingTop");
    const cladBottom = document.getElementById("claddingBottom");
    const insText = document.getElementById("drawInsulationInfo");

    insLayer.style.display = insulation > 0 ? "inline" : "none";

    if (hasCladding) {
        cladLayer.style.display = "inline";
        if (insulation > 0) {
            cladTop.setAttribute("transform", "translate(0, 0)");
            cladBottom.setAttribute("transform", "translate(0, 0)");
        } else {
            cladTop.setAttribute("transform", "translate(0, 12)");
            cladBottom.setAttribute("transform", "translate(0, -12)");
        }
    } else {
        cladLayer.style.display = "none";
    }

    const insPart = insulation > 0
        ? "Izolacija: " + formatNumber(insulation) + " mm (" + formatNumber(insulationDensity) + " kg/m³)"
        : "Bez izolacije";
    const cladPart = hasCladding
        ? "Aluminijski lim: " + formatNumber(claddingThickness) + " mm (2700 kg/m³)"
        : "Bez zaštitnog lima";

    insText.textContent = insulation === 0 && !hasCladding
        ? "Cijev bez izolacije i zaštitnog lima"
        : insPart + " · " + cladPart;
}

document.getElementById("material").addEventListener("change", calculate);
document.getElementById("fluid").addEventListener("change", handleFluidChange);
document.getElementById("insulation").addEventListener("input", syncInsulationDensityState);
document.getElementById("cladding").addEventListener("change", handleCladdingChange);

document.querySelectorAll(".input-section input").forEach(function (inputEl) {
    inputEl.addEventListener("change", calculate);
});

document.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
        calculate();
    }
});

window.addEventListener("DOMContentLoaded", function () {
    syncFluidDensityState();
    syncInsulationDensityState();
    syncCladdingThicknessState();
    calculate();
});