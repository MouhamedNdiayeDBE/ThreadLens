import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { downloadTextFile } from '../storage/backup';

/** Android export: create a private cache file, then expose it through the native share sheet. */
export async function exportTextFile(filename: string, content: string, mime: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    downloadTextFile(filename, content, mime);
    return;
  }

  const saved = await Filesystem.writeFile({
    path: `exports/${filename}`,
    data: content,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  await Share.share({
    title: 'Sauvegarde ThreadLens',
    dialogTitle: 'Enregistrer ou partager le fichier',
    files: [saved.uri],
  });
}
