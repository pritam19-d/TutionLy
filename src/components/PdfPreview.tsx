import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Text, ToastAndroid, View } from 'react-native';
import { NativePdf, NativeSystem } from '../native';
import { useTheme } from '../state/AppContext';
import { Button } from './ui';

/** Shows rendered PDF pages (PdfRenderer → PNG) with Save (SAF) and Share actions. */
export function PdfPreview({ path, fileName }: { path: string; fileName: string }) {
  const t = useTheme();
  const [pages, setPages] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    NativePdf.preview(path).then(p => live && setPages(p)).catch(e => Alert.alert('Preview failed', e?.message));
    return () => {
      live = false;
    };
  }, [path]);
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        <Button style={{ flex: 1 }} title="💾  Save PDF" onPress={async () => {
          try {
            const uri = await NativeSystem.saveDocument(fileName, 'application/pdf', null, path);
            if (uri) ToastAndroid.show('PDF saved', ToastAndroid.SHORT);
          } catch (e: any) { Alert.alert('Save failed', e?.message); }
        }} />
        <Button style={{ flex: 1 }} variant="secondary" title="↗  Share" onPress={() => NativeSystem.shareFile(path, 'application/pdf', 'Share PDF').catch(e => Alert.alert('Share failed', e?.message))} />
      </View>
      {!pages ? (
        <ActivityIndicator color={t.primary} style={{ marginTop: 30 }} />
      ) : (
        pages.map((uri, i) => (
          <View key={uri} style={{ marginBottom: 12, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: t.border }}>
            <Image source={{ uri }} style={{ width: '100%', aspectRatio: 595 / 842, backgroundColor: '#fff' }} resizeMode="contain" accessibilityLabel={`PDF page ${i + 1}`} />
          </View>
        ))
      )}
      {pages && pages.length > 1 ? <Text style={{ color: t.muted, fontSize: 10, textAlign: 'center' }}>{pages.length} pages</Text> : null}
    </View>
  );
}
