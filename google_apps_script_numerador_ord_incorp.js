/**
 * =========================================================================================
 * POLICÍA NACIONAL DEL PERÚ - REGIÓN POLICIAL HUÁNUCO
 * NUMERADOR AUTOMÁTICO EN GOOGLE DRIVE:
 *   - HOJA "ORD. INCORPORACIÓN" (tipo = INCORPORACION)
 *   - HOJA "ORD. REINCORPORACIÓN" (tipo = REINCORPORACION)
 * Spreadsheet: FOMULARIO DE REGISTRO DE DOC 2027
 * ID: 1e7fy6tDVxgOvRxvwcEs6ahLVYl2c1f_m5CK_FkQ9J9c
 * =========================================================================================
 *
 * CÓMO ACTUALIZAR SIN CAMBIAR LA URL:
 * 1. Abrir Apps Script en el Google Sheet "FOMULARIO DE REGISTRO DE DOC 2027"
 * 2. Reemplazar TODO el código de "NumeradorOrdIncorp" por este archivo y Guardar.
 * 3. Clic en "Implementar" -> "Administrar implementaciones" -> icono lápiz (✏️)
 *    -> Versión: "Nueva versión" -> "Implementar".
 *    (Mantiene exactamente la misma URL /exec ya conectada en el sistema).
 * =========================================================================================
 */

const ORD_INCORP_START_ROW = 4; // Filas 1-3 son encabezados

function _getOrdenSheetByTipo(tipoRaw) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const t = String(tipoRaw || "INCORPORACION").trim().toUpperCase();
  const esReinc = t.indexOf("REINC") !== -1;

  const candidates = esReinc
    ? ["ORD. REINCORPORACIÓN", "ORD. REINCORPORACION", "ORD.REINCORPORACION", "ORD.REINCORPORACIÓN"]
    : ["ORD. INCORPORACIÓN", "ORD. INCORPORACION", "ORD.INCORPORACION", "ORD.INCORPORACIÓN"];

  for (let i = 0; i < candidates.length; i++) {
    const s = ss.getSheetByName(candidates[i]);
    if (s) return s;
  }
  throw new Error('No se encontró la hoja para tipo "' + t + '" (' + candidates[0] + ')');
}

function _pad3(n) {
  const num = parseInt(n, 10) || 1;
  return String(num).padStart(3, "0");
}

function _formatFechaPeruCorta() {
  const meses = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SET", "OCT", "NOV", "DIC"];
  const tz = "America/Lima";
  const now = new Date();
  const dd = Utilities.formatDate(now, tz, "dd");
  const mm = parseInt(Utilities.formatDate(now, tz, "MM"), 10) - 1;
  const yyyy = Utilities.formatDate(now, tz, "yyyy");
  return dd + (meses[mm] || "ENE") + yyyy;
}

function _calcularSiguienteOrden(sheet) {
  const lastRow = sheet.getLastRow();
  let maxNum = 0;
  let nextRow = ORD_INCORP_START_ROW;

  if (lastRow >= ORD_INCORP_START_ROW) {
    const numRows = lastRow - ORD_INCORP_START_ROW + 1;
    const vals = sheet.getRange(ORD_INCORP_START_ROW, 1, numRows, 5).getValues();
    let lastOccupiedOffset = -1;

    for (let i = 0; i < vals.length; i++) {
      const colA = String(vals[i][0] || "").trim();
      const colC = String(vals[i][2] || "").trim();
      const colD = String(vals[i][3] || "").trim();
      const colE = String(vals[i][4] || "").trim();
      if (colA || colC || colD || colE) {
        lastOccupiedOffset = i;
        const m = colA.match(/\d+/);
        if (m) {
          const parsed = parseInt(m[0], 10);
          if (!isNaN(parsed) && parsed > maxNum) maxNum = parsed;
        }
      }
    }

    if (lastOccupiedOffset >= 0) {
      nextRow = ORD_INCORP_START_ROW + lastOccupiedOffset + 1;
      if (maxNum === 0) maxNum = lastOccupiedOffset + 1;
    }
  }

  const nextNum = maxNum + 1;
  return {
    nextRow: nextRow,
    nextNum: nextNum,
    nextPadded: _pad3(nextNum)
  };
}

function _extraerDestinoCorto(destinoRaw) {
  const clean = String(destinoRaw || "").trim().toUpperCase().replace(/\s+/g, " ");
  if (!clean) return "";
  const m = clean.match(/REGPOL\s+(?:HU[AÁ]NUCO|HCO)\s+(.+)$/i);
  if (m && m[1] && m[1].trim()) {
    return m[1].trim();
  }
  return clean;
}

function _jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * GET ?action=next&tipo=INCORPORACION | REINCORPORACION
 */
function doGet(e) {
  try {
    const tipo = (e && e.parameter && e.parameter.tipo) ? e.parameter.tipo : "INCORPORACION";
    const sheet = _getOrdenSheetByTipo(tipo);
    const info = _calcularSiguienteOrden(sheet);
    return _jsonOut({
      ok: true,
      tipo: String(tipo).toUpperCase(),
      sheetName: sheet.getName(),
      nextRow: info.nextRow,
      nextNum: info.nextNum,
      nextPadded: info.nextPadded
    });
  } catch (err) {
    return _jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/**
 * POST { action: "registrar", tipo: "INCORPORACION" | "REINCORPORACION", descripcion, destino, motivo, usuario_grado, usuario_nombres }
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const data = JSON.parse(rawBody);
    const tipo = String(data.tipo || "INCORPORACION").trim().toUpperCase();

    const sheet = _getOrdenSheetByTipo(tipo);
    const info = _calcularSiguienteOrden(sheet);

    const fechaStr = _formatFechaPeruCorta();
    const descripcion = String(data.descripcion || "").trim().toUpperCase();
    const destinoCorto = _extraerDestinoCorto(data.destino || "");
    const motivo = String(data.motivo || "").trim().toUpperCase();
    const usuarioGrado = String(data.usuario_grado || "").trim().toUpperCase();
    const usuarioNombres = String(data.usuario_nombres || "").trim().toUpperCase();

    const rowRange = sheet.getRange(info.nextRow, 1, 1, 7);
    sheet.getRange(info.nextRow, 1).setNumberFormat("@");
    rowRange.setValues([[
      info.nextPadded,
      fechaStr,
      descripcion,
      destinoCorto,
      motivo,
      usuarioGrado,
      usuarioNombres
    ]]);
    SpreadsheetApp.flush();

    return _jsonOut({
      ok: true,
      tipo: tipo,
      sheetName: sheet.getName(),
      row: info.nextRow,
      num: info.nextNum,
      numPadded: info.nextPadded,
      fecha: fechaStr,
      descripcion: descripcion,
      destino: destinoCorto,
      motivo: motivo
    });
  } catch (err) {
    return _jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}
