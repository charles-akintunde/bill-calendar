export const MAX_IMPORT_BYTES = 2_000_000;

const REVOKE_AFTER_MS = 10_000;

export function downloadTextFile(doc, fileName, mimeType, text) {
  const win = doc.defaultView;
  const url = win.URL.createObjectURL(new win.Blob([text], { type: mimeType }));
  const link = doc.createElement('a');
  link.href = url;
  link.download = fileName;
  doc.body.append(link);
  link.click();
  link.remove();
  win.setTimeout(() => win.URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}
