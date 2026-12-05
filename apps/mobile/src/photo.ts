import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

/** Galeriden seçer veya kamerayla çeker; küçültülmüş JPEG (base64) döner. Vazgeçilirse null. */
export async function takePhoto(source: 'library' | 'camera'): Promise<string | null> {
  if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new Error('Kamera izni verilmedi.');
  }
  const open = source === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const picked = await open({ mediaTypes: ['images'], exif: false });
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return null;
  // Yeniden kodlama boyutu küçültür; sunucu meta veriyi ayrıca temizler.
  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width > 1280) context.resize({ width: 1280 });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  return saved.base64 ?? null;
}
