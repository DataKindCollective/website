import type { Db } from './db.ts';

const MAX = 5 * 1024 * 1024;
const CHUNK = 1024 * 1024; // each database row holds at most 2 MB
export interface Doc { id: number; user_id: number; kind: string; filename: string; mime: string; size: number; created_at: number }

const sniff = (b: Uint8Array) =>
  b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 ? 'application/pdf'
  : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png' : '';

/** Saves an upload, replacing any earlier one of the same kind. Returns an error message, or '' when saved. */
export async function saveDocument(db: Db, userId: number, kind: string, file: unknown): Promise<string> {
  if (!(file instanceof File) || !file.size) return 'Please choose a file.';
  if (file.size > MAX) return 'Please choose a file under 5 MB.';
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniff(bytes);
  if (!mime) return 'Please upload a PDF, JPG or PNG file.';
  db.tx(() => {
    deleteDocuments(db, userId, kind);
    const id = db.insert('documents', { user_id: userId, kind, filename: file.name.replace(/[^\w. -]/g, '_').slice(-100), mime, size: bytes.length, created_at: Date.now() });
    for (let i = 0; i * CHUNK < bytes.length; i++) db.run('INSERT INTO document_chunks VALUES (?,?,?)', id, i, bytes.slice(i * CHUNK, (i + 1) * CHUNK).buffer);
  });
  return '';
}
export const deleteDocuments = (db: Db, userId: number, kind: string) =>
  db.run('DELETE FROM documents WHERE user_id = ? AND kind = ?', userId, kind);
export const documentsOf = (db: Db, userId: number) => db.all<Doc>('SELECT * FROM documents WHERE user_id = ? ORDER BY id', userId);
export function readDocument(db: Db, id: number) {
  const doc = db.one<Doc>('SELECT * FROM documents WHERE id = ?', id);
  return doc && { doc, parts: db.all<{ bytes: ArrayBuffer }>('SELECT bytes FROM document_chunks WHERE document_id = ? ORDER BY seq', id).map((r) => r.bytes) };
}
