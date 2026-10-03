/**
 * SPY PARTY — EXPORT MASTER POUR FIREBASE V0.1.1
 *
 * À ajouter temporairement dans le projet Apps Script Spy Party actuel.
 * Exécuter exportSpyPartyMasterForFirebase().
 *
 * Compatible avec :
 * - projet Apps Script lié directement au Google Sheet ;
 * - projet Apps Script autonome utilisant la propriété SPY_AUTH_SHEET_ID.
 *
 * Les valeurs sont exportées avec getDisplayValues() :
 * une heure affichée 22:40 reste donc "22:40".
 */
function exportSpyPartyMasterForFirebase() {
  let ss = null;

  // 1. Priorité au helper déjà présent dans Spy Party.
  try {
    if (typeof getSpySpreadsheet_ === 'function') {
      ss = getSpySpreadsheet_();
    }
  } catch (e) {
    ss = null;
  }

  // 2. Fallback : propriété utilisée par le moteur Spy Party.
  if (!ss) {
    const sheetId =
      PropertiesService
        .getScriptProperties()
        .getProperty('SPY_AUTH_SHEET_ID');

    if (sheetId) {
      ss = SpreadsheetApp.openById(sheetId);
    }
  }

  // 3. Dernier fallback : script attaché directement au Sheet.
  if (!ss) {
    try {
      ss = SpreadsheetApp.getActiveSpreadsheet();
    } catch (e) {
      ss = null;
    }
  }

  if (!ss) {
    throw new Error(
      'Impossible de trouver le Google Sheet Spy Party. ' +
      'Vérifiez la propriété SPY_AUTH_SHEET_ID.'
    );
  }

  const sheetNames = [
    'CONFIG',
    'AGENCIES',
    'AGENTS',
    'LOCATIONS',
    'MISSIONS',
    'INTEL',
    'INTEL_POOL'
  ];

  const payload = {
    exportedAt: new Date().toISOString(),
    spreadsheetId: ss.getId(),
    spreadsheetName: ss.getName(),
    sheets: {}
  };

  sheetNames.forEach(name => {
    const sheet = ss.getSheetByName(name);

    if (!sheet) {
      payload.sheets[name] = [];
      return;
    }

    const values =
      sheet
        .getDataRange()
        .getDisplayValues();

    if (!values.length) {
      payload.sheets[name] = [];
      return;
    }

    const headers =
      values[0]
        .map(value =>
          String(value).trim()
        );

    payload.sheets[name] =
      values
        .slice(1)
        .filter(row =>
          row.some(value =>
            String(value).trim() !== ''
          )
        )
        .map(row => {
          const obj = {};

          headers.forEach(
            (header, index) => {
              if (header) {
                obj[header] =
                  row[index];
              }
            }
          );

          return obj;
        });
  });

  const filename =
    'spy_party_firebase_export_' +
    Utilities.formatDate(
      new Date(),
      Session.getScriptTimeZone(),
      'yyyyMMdd_HHmmss'
    ) +
    '.json';

  const file =
    DriveApp.createFile(
      filename,
      JSON.stringify(
        payload,
        null,
        2
      ),
      MimeType.PLAIN_TEXT
    );

  Logger.log(
    'EXPORT FIREBASE : ' +
    file.getUrl()
  );

  return {
    filename: filename,
    fileId: file.getId(),
    url: file.getUrl(),
    spreadsheetName:
      ss.getName()
  };
}
