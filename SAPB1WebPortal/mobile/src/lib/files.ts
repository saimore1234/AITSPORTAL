import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { API_URL } from '../config';
import { authHeaders, ApiError } from '../api/client';

/**
 * Downloads a PDF with the signed-in person's credentials into the app's private cache and opens the system share/open sheet.
 * On the web build it opens the file in a new tab through a blob.
 */
export async function openPdf(path: string, name: string): Promise<void> {
  if (Platform.OS === 'web') {
    const res = await fetch(API_URL + path, { headers: authHeaders() });
    if (!res.ok) throw new ApiError(res.status, 'The document could not be downloaded.');
    const url = URL.createObjectURL(await res.blob());
    window.open(url, '_blank');
    return;
  }
  const file = new File(Paths.cache, name.replace(/[^A-Za-z0-9._-]/g, '_'));
  try { if (file.exists) file.delete(); } catch { /* ignore */ }
  let saved: File;
  try { saved = await File.downloadFileAsync(API_URL + path, file, { headers: authHeaders() }); }
  catch { throw new ApiError(0, 'The document could not be downloaded. Check your connection and try again.', true); }
  if (!(await Sharing.isAvailableAsync())) throw new ApiError(0, 'This device cannot open documents from the app.');
  await Sharing.shareAsync(saved.uri, { mimeType: 'application/pdf', dialogTitle: name, UTI: 'com.adobe.pdf' });
}

/** Where an attachment's picture is served from, plus the header the server needs. Used with expo-image `source`. */
export const attachmentSource = (kind: 'staff' | 'customer', id: number, thumb = true) => ({
  uri: `${API_URL}${kind === 'customer' ? '/customer-portal/attachments' : '/service/attachments'}/${id}/${thumb ? 'thumb' : 'file'}`,
  headers: authHeaders(),
});

export type Picked = { uri: string; name: string; type: string };
/** Kept for the callers: the upload helpers in api/client.ts decide how each picked photo is sent on this platform. */
export function toFormFile(p: Picked): any { return p; }
