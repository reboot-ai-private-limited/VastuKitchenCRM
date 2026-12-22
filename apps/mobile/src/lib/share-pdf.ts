import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { ensureAccessToken } from '@/lib/api/client';
import { API_URL } from '@/lib/config';

/**
 * Downloads a PDF from the API with the person's login and opens the phone's share sheet
 * (WhatsApp, print, save). `path` is an API path such as `/gate-passes/<id>/pdf`.
 */
export async function shareApiPdf(path: string, filename: string): Promise<void> {
  const token = await ensureAccessToken();
  if (!API_URL || !token) throw new Error('Sign in again to share this.');
  const headers = { 'X-Client': 'mobile', Authorization: `Bearer ${token}` };
  const safe = filename.replace(/[^A-Za-z0-9._-]/g, '_');

  if (Platform.OS === 'web') {
    // The browser build has no share sheet: open the file in a new tab.
    const res = await fetch(`${API_URL}${path}`, { headers });
    if (!res.ok) throw new Error('Could not get the PDF.');
    window.open(URL.createObjectURL(await res.blob()), '_blank');
    return;
  }

  const dir = new Directory(Paths.cache, 'shared-pdfs');
  dir.create({ idempotent: true, intermediates: true });
  const target = new File(dir, safe);
  if (target.exists) target.delete();
  const file = await File.downloadFileAsync(`${API_URL}${path}`, target, { headers });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone.');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: safe });
}
