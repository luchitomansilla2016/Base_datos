/**
 * =========================================================================================
 * POLICÍA NACIONAL DEL PERÚ - REGIÓN POLICIAL HUÁNUCO
 * NUMERADOR AUTOMÁTICO EN GOOGLE DRIVE: HOJA "ORD. INCORPORACIÓN"
 * Spreadsheet: FOMULARIO DE REGISTRO DE DOC 2027
 * ID: 1e7fy6tDVxgOvRxvwcEs6ahLVYl2c1f_m5CK_FkQ9J9c
 * =========================================================================================
 *
 * INSTRUCCIONES DE INSTALACIÓN (SOLO 1 VEZ):
 * 1. Abrir el Google Sheet "FOMULARIO DE REGISTRO DE DOC 2027"
 * 2. Ir al menú: Extensiones -> Apps Script
 * 3. Crear un archivo nuevo (+) llamado "NumeradorOrdIncorp" y pegar TODO este código.
 * 4. Clic en "Implementar" -> "Nueva implementación"
 *    - Tipo: "Aplicación web"
 *    - Ejecutar como: "Yo"
 *    - Quién tiene acceso: "Cualquier persona"
 * 5. Autorizar los permisos y copiar la URL generada (termina en /exec).
 * 6. Pegar esa URL en el sistema web (botón "🔗 Numerador Drive" junto a NRO. DE ORDEN).
 * =========================================================================================
 */

const ORD_INCORP_SHEET_NAME = "ORD. INCORPORACIÓN";
const ORD_INCORP_START_ROW = 4; // Filas 1-3 son encabezados

function _getOrdIncorpSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(ORD_INCORP_SHEET_NAME);
  if (!sheet) {
    // Fallback sin tilde por si cambia el nombre de la pestaña
    sheet = ss.getSheetByName("ORD. INCORPORACION") || ss.getSheetByName("ORD.INCORPORACION");
  }
  if (!sheet) {
    throw new Error('No se encontró la hoja "' + ORD_INCORP_SHEET_NAME + '"');
  }
  return sheet;
}

function _pad3(n) {
  const num = parseInt(n, 10) || 1;
  return String(num).padStart(3, "0");
}

function _calcularSiguienteOrdIncorp(sheet) {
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
 * GET ?action=next  -> Devuelve el siguiente número correlativo disponible (sin escribir fila)
 */
function doGet(e) {
  try {
    const sheet = _getOrdIncorpSheet();
    const info = _calcularSiguienteOrdIncorp(sheet);
    return _jsonOut({
      ok: true,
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
 * POST -> Reserva el correlativo con LockService, escribe la fila en ORD. INCORPORACIÓN
 *         y devuelve el número asignado (3 cifras) para colocarlo en la Orden de Incorporación.
 *
 * Columnas de ORD. INCORPORACIÓN:
 *   Col A (1): N° DE REGISTRO
 *   Col B (2): FECHA
 *   Col C (3): DESCRIPCION (GRADO Y APELLIDOS Y NOMBRES DEL EFECTIVO)
 *   Col D (4): DESTINO (SOLO LA PARTE DESPUES DE REGPOL HUANUCO)
 *   Col E (5): MOTIVO (MOTIVO DE LA ORDEN DE INCORPORACION)
 *   Col F (6): QUIEN FORMULA - GRADO
 *   Col G (7): QUIEN FORMULA - APELLIDOS Y NOMBRES
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const data = JSON.parse(rawBody);

    const sheet = _getOrdIncorpSheet();
    const info = _calcularSiguienteOrdIncorp(sheet);

    const fechaStr = Utilities.formatDate(new Date(), "America/Lima", "dd/MM/yyyy");
    const descripcion = String(data.descripcion || "").trim().toUpperCase();
    const destinoCorto = _extraerDestinoCorto(data.destino || "");
    const motivo = String(data.motivo || "").trim().toUpperCase();
    const usuarioGrado = String(data.usuario_grado || "").trim().toUpperCase();
    const usuarioNombres = String(data.usuario_nombres || "").trim().toUpperCase();

    // Escribir fila completa (A..G) respetando formato de 3 cifras como texto en Col A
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
