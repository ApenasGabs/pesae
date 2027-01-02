import {
  HABITOS_SHEET_HEADERS,
  MEDICOES_SHEET_HEADERS,
  PERFIL_SHEET_HEADERS,
  PESAGENS_PETS_SHEET_HEADERS,
  PETS_SHEET_HEADERS,
  PREFERENCIAS_SHEET_HEADERS
} from '../shared/sheetsSchema';

export {
  HABITOS_SHEET_HEADERS,
  MEDICOES_SHEET_HEADERS,
  PERFIL_SHEET_HEADERS,
  PESAGENS_PETS_SHEET_HEADERS,
  PETS_SHEET_HEADERS,
  PREFERENCIAS_SHEET_HEADERS
};

export const APPS_SCRIPT_TEMPLATE_VERSION = '1.4.0';

export interface AppsScriptTemplateOptions {
  secretToken?: string;
}

/**
 * Gera o código Google Apps Script copiável para publicar como Web App pessoal.
 * Cria automaticamente as abas Medicoes, Perfil, Habitos, Preferencias, Pets e PesagensPets no primeiro uso.
 */
export const buildAppsScriptTemplate = (options: AppsScriptTemplateOptions = {}): string => {
  const tokenLiteral = JSON.stringify((options.secretToken ?? '').trim());
  const medicoesHeaders = JSON.stringify(MEDICOES_SHEET_HEADERS);
  const perfilHeaders = JSON.stringify(PERFIL_SHEET_HEADERS);
  const habitosHeaders = JSON.stringify(HABITOS_SHEET_HEADERS);
  const preferenciasHeaders = JSON.stringify(PREFERENCIAS_SHEET_HEADERS);
  const petsHeaders = JSON.stringify(PETS_SHEET_HEADERS);
  const pesagensPetsHeaders = JSON.stringify(PESAGENS_PETS_SHEET_HEADERS);

  return `// Pesaê — Sincronização Google Sheets (v${APPS_SCRIPT_TEMPLATE_VERSION})
const SECRET_TOKEN = ${tokenLiteral};
const SHEETS = {
  Medicoes: ${medicoesHeaders},
  Perfil: ${perfilHeaders},
  Habitos: ${habitosHeaders},
  Preferencias: ${preferenciasHeaders},
  Pets: ${petsHeaders},
  PesagensPets: ${pesagensPetsHeaders}
};

function doGet() {
  return jsonOut_({ ok: true, service: 'Pesaê Sync', version: '${APPS_SCRIPT_TEMPLATE_VERSION}' });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (SECRET_TOKEN && body.token !== SECRET_TOKEN) {
      return jsonOut_({ ok: false, error: 'Token inválido.' });
    }

    if (body.action === 'ping') {
      ensureSheets_();
      return jsonOut_({
        ok: true,
        message: 'Planilha conectada e abas verificadas.',
        sheetNames: Object.keys(SHEETS),
        templateVersion: '${APPS_SCRIPT_TEMPLATE_VERSION}'
      });
    }

    if (body.action === 'pull') {
      const sheets = ensureSheets_();
      return jsonOut_({
        ok: true,
        measurements: readRows_(sheets.Medicoes),
        profiles: readRows_(sheets.Perfil),
        preferences: readRows_(sheets.Preferencias),
        pets: readRows_(sheets.Pets),
        petMeasurements: readRows_(sheets.PesagensPets)
      });
    }

    if (body.action === 'push') {
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(10000)) {
        return jsonOut_({ ok: false, error: 'Planilha ocupada, tente novamente.' });
      }
      try {
        const sheets = ensureSheets_();
        const pushedProfiles = upsertRows_(sheets.Perfil, SHEETS.Perfil, body.profiles || [], ['id']);
        const pushedMeasurements = upsertRows_(sheets.Medicoes, SHEETS.Medicoes, body.measurements || [], ['id', 'user_id|timestamp']);
        const pushedPreferences = upsertRows_(sheets.Preferencias, SHEETS.Preferencias, body.preferences || [], ['key']);
        const deletedMeasurements = deleteRows_(sheets.Medicoes, SHEETS.Medicoes, body.deletedMeasurements || [], ['id', 'user_id|timestamp']);
        const pushedPets = upsertRows_(sheets.Pets, SHEETS.Pets, body.pets || [], ['id']);
        const pushedPetMeasurements = upsertRows_(sheets.PesagensPets, SHEETS.PesagensPets, body.petMeasurements || [], ['id', 'pet_id|timestamp']);
        const deletedPets = deleteRows_(sheets.Pets, SHEETS.Pets, body.deletedPets || [], ['id']);
        const deletedPetMeasurements = deleteRows_(sheets.PesagensPets, SHEETS.PesagensPets, body.deletedPetMeasurements || [], ['id', 'pet_id|timestamp']);
        SpreadsheetApp.flush();
        return jsonOut_({
          ok: true,
          pushedMeasurements,
          pushedProfiles,
          pushedPreferences,
          deletedMeasurements,
          pushedPets,
          pushedPetMeasurements,
          deletedPets,
          deletedPetMeasurements
        });
      } finally {
        lock.releaseLock();
      }
    }

    return jsonOut_({ ok: false, error: 'Ação desconhecida.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function ensureSheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const out = {};
  Object.keys(SHEETS).forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(SHEETS[name]);
      sheet.setFrozenRows(1);
    } else if (name === 'Perfil' || name === 'Pets' || name === 'PesagensPets') {
      const lastCol = Math.max(1, sheet.getLastColumn());
      const existingHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
        return String(h || '').trim();
      });
      const missing = SHEETS[name].filter(function (h) {
        return existingHeaders.indexOf(h) === -1;
      });
      if (missing.length > 0) {
        sheet.getRange(1, existingHeaders.length + 1, 1, missing.length).setValues([missing]);
      }
    }
    out[name] = sheet;
  });
  return out;
}

function readRows_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(String);
  return values.slice(1).map(function (row) {
    const obj = {};
    headers.forEach(function (h, idx) {
      const v = row[idx];
      obj[h] = v instanceof Date ? v.toISOString() : v;
    });
    return obj;
  });
}

function upsertRows_(sheet, headers, items, keySpecs) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  const values = sheet.getDataRange().getValues();
  const activeHeaders = values.length > 0 && values[0].length > 0
    ? values[0].map(function (h) { return String(h || '').trim(); }).filter(Boolean)
    : headers;
  const colIndex = {};
  activeHeaders.forEach(function (h, i) { colIndex[h] = i; });
  const existingKeys = {};

  for (let r = 1; r < values.length; r++) {
    keySpecs.forEach(function (spec) {
      const k = buildKey_(spec, function (f) { return values[r][colIndex[f]]; });
      if (k) existingKeys[spec + ':' + k] = r + 1;
    });
  }

  let count = 0;
  items.forEach(function (item) {
    const rowArr = activeHeaders.map(function (h) {
      return item[h] !== undefined && item[h] !== null ? item[h] : '';
    });
    let targetRow = 0;
    for (let s = 0; s < keySpecs.length; s++) {
      const k = buildKey_(keySpecs[s], function (f) { return item[f]; });
      if (k && existingKeys[keySpecs[s] + ':' + k]) {
        targetRow = existingKeys[keySpecs[s] + ':' + k];
        break;
      }
    }
    if (targetRow > 0) {
      sheet.getRange(targetRow, 1, 1, activeHeaders.length).setValues([rowArr]);
    } else {
      sheet.appendRow(rowArr);
      const newRow = sheet.getLastRow();
      keySpecs.forEach(function (spec) {
        const k = buildKey_(spec, function (f) { return item[f]; });
        if (k) existingKeys[spec + ':' + k] = newRow;
      });
    }
    count++;
  });
  return count;
}

function deleteRows_(sheet, headers, refs, keySpecs) {
  if (!Array.isArray(refs) || refs.length === 0) return 0;
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return 0;
  const activeHeaders = values[0].length > 0
    ? values[0].map(function (h) { return String(h || '').trim(); })
    : headers;
  const colIndex = {};
  activeHeaders.forEach(function (h, i) { if (h) colIndex[h] = i; });

  const targetKeys = {};
  refs.forEach(function (ref) {
    if (!ref || typeof ref !== 'object') return;
    keySpecs.forEach(function (spec) {
      const k = buildKey_(spec, function (f) { return ref[f]; });
      if (k) targetKeys[spec + ':' + k] = true;
    });
  });

  const rowsToDelete = [];
  for (let r = 1; r < values.length; r++) {
    let matched = false;
    for (let s = 0; s < keySpecs.length; s++) {
      const spec = keySpecs[s];
      const k = buildKey_(spec, function (f) { return values[r][colIndex[f]]; });
      if (k && targetKeys[spec + ':' + k]) {
        matched = true;
        break;
      }
    }
    if (matched) rowsToDelete.push(r + 1);
  }

  rowsToDelete.sort(function (a, b) { return b - a; });
  rowsToDelete.forEach(function (rowNum) {
    sheet.deleteRow(rowNum);
  });
  return rowsToDelete.length;
}

function buildKey_(spec, getter) {
  const parts = spec.split('|');
  const vals = parts.map(function (p) {
    const raw = getter(p);
    if (raw instanceof Date) return raw.toISOString();
    return raw !== undefined && raw !== null ? String(raw).trim() : '';
  });
  return vals.every(Boolean) ? vals.join('|') : '';
}

function jsonOut_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
};
