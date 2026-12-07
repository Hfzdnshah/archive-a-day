import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, SafeAreaView, StyleSheet, Text, View, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import * as FS from 'expo-file-system/legacy';
import { VideoView, useVideoPlayer } from 'expo-video';

const KEY = 'aad-v1';
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDate = (ms) => new Date(ms).toLocaleDateString('ms-MY', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtSize = (b) => (b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : Math.round(b / 1e6) + ' MB');
const ORDERS = { old: 'Paling lama', new: 'Paling baru', long: 'Paling panjang' };

export default function App() {
  const [ready, setReady] = useState(false);
  const [perm, setPerm] = useState(null);
  const [all, setAll] = useState([]); // video assets in library
  const [st, setSt] = useState({ done: {}, skipped: {}, last: '', order: 'old' });
  const [info, setInfo] = useState(null);
  const [play, setPlay] = useState(null); // cached copy, readable by player and share sheet
  const [copyErr, setCopyErr] = useState('');
  const [busy, setBusy] = useState(false);

  const persist = useCallback((next) => {
    setSt(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const p = await MediaLibrary.requestPermissionsAsync();
    setPerm(p.granted);
    if (!p.granted) return setReady(true);
    let out = [], after;
    for (let i = 0; i < 40; i++) {
      const r = await MediaLibrary.getAssetsAsync({ mediaType: 'video', first: 200, after, sortBy: [[MediaLibrary.SortBy.creationTime, true]] });
      out = out.concat(r.assets);
      if (!r.hasNextPage) break;
      after = r.endCursor;
    }
    setAll(out);
    setReady(true);
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => { if (v) setSt(JSON.parse(v)); }).catch(() => {}).finally(load);
  }, [load]);

  const queue = useMemo(() => {
    const q = all.filter((a) => !st.done[a.id] && !st.skipped[a.id]);
    if (st.order === 'new') q.sort((a, b) => b.creationTime - a.creationTime);
    else if (st.order === 'long') q.sort((a, b) => b.duration - a.duration);
    else q.sort((a, b) => a.creationTime - b.creationTime);
    return q;
  }, [all, st]);

  const cur = queue[0];
  const pendingDelete = Object.entries(st.done).filter(([id, v]) => !v.deleted && all.some((a) => a.id === id));
  const posted = Object.keys(st.done).length;
  const freed = Object.values(st.done).filter((v) => v.deleted).reduce((s, v) => s + (v.size || 0), 0);
  const doneToday = st.last === today();

  useEffect(() => {
    let dead = false;
    setInfo(null); setPlay(null); setCopyErr('');
    if (!cur) return;
    const ext = ((cur.filename || '').split('.').pop() || 'mov').toLowerCase();
    const dest = FS.cacheDirectory + 'cur-' + String(cur.id).replace(/\W/g, '') + '.' + ext;
    (async () => {
      try {
        const i = await MediaLibrary.getAssetInfoAsync(cur, { shouldDownloadFromNetwork: true });
        if (dead) return;
        setInfo(i);
        await FS.copyAsync({ from: i.localUri, to: dest });
        if (!dead) setPlay(dest);
      } catch (e) { if (!dead) setCopyErr(String((e && e.message) || e)); }
    })();
    return () => { dead = true; FS.deleteAsync(dest, { idempotent: true }).catch(() => {}); };
  }, [cur && cur.id]);

  const share = async () => {
    if (!play) return Alert.alert('Video belum ada kat phone', 'Video ni dalam iCloud. Buka dalam Photos dulu supaya download.');
    try {
      await Sharing.shareAsync(play, { mimeType: 'video/quicktime', UTI: 'public.movie' });
    } catch (e) { return; }
    Alert.alert('Dah post?', 'Kalau dah, aku tandakan dan delete dari gallery.', [
      { text: 'Belum', style: 'cancel' },
      { text: 'Dah post', onPress: () => markPosted(cur, info) },
    ]);
  };

  const markPosted = async (asset, inf) => {
    let size = (inf && inf.fileSize) || 0;
    try { const fi = await FS.getInfoAsync(play); if (fi.exists && fi.size) size = fi.size; } catch (e) {}
    const next = { ...st, last: today(), done: { ...st.done, [asset.id]: { at: today(), size, name: asset.filename, deleted: false } } };
    persist(next);
    await removeFromGallery(asset.id, next);
  };

  const removeFromGallery = async (id, base) => {
    setBusy(true);
    try {
      const ok = await MediaLibrary.deleteAssetsAsync([id]); // iOS shows its own confirm dialog
      if (ok) {
        const b = base || st;
        persist({ ...b, done: { ...b.done, [id]: { ...b.done[id], deleted: true } } });
        setAll((a) => a.filter((x) => x.id !== id));
      }
    } catch (e) { /* user cancelled */ }
    setBusy(false);
  };

  const skip = () => persist({ ...st, skipped: { ...st.skipped, [cur.id]: true } });
  const unskip = (id) => { const sk = { ...st.skipped }; delete sk[id]; persist({ ...st, skipped: sk }); };
  const skippedList = all.filter((a) => st.skipped[a.id]);
  const setOrder = (o) => persist({ ...st, order: o });

  if (!ready) return <View style={s.center}><ActivityIndicator /></View>;
  if (!perm) return (
    <View style={s.center}>
      <Text style={s.h1}>Perlu akses Photos</Text>
      <Text style={s.mut}>Settings → archive-a-day → Photos → Full Access (bukan Limited), supaya semua video nampak dan boleh delete.</Text>
      <Pressable style={s.btn} onPress={load}><Text style={s.bt}>Cuba lagi</Text></Pressable>
    </View>
  );

  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      <FlatList
        data={queue.slice(1, 21)}
        keyExtractor={(a) => a.id}
        contentContainerStyle={{ padding: 16 }}
        ListHeaderComponent={
          <View>
            <Text style={s.h1}>An Archive a Day</Text>
            <View style={s.stats}>
              <Stat n={posted} l="Dah post" />
              <Stat n={queue.length} l="Baki" />
              <Stat n={fmtSize(freed)} l="Memori bebas" />
            </View>
            <View style={s.card}>
              <Text style={s.h2}>Video hari ni</Text>
              {!cur ? <Text style={s.mut}>{all.length ? 'Queue habis 🎉' : 'Tiada video dalam gallery.'}</Text> : (
                <View>
                  {play ? <Player key={play} uri={play} /> : <View style={[s.video, s.center]}>{copyErr ? <Text style={s.warn}>{copyErr}</Text> : <ActivityIndicator />}</View>}
                  <Text style={s.name}>{cur.filename}</Text>
                  <Text style={s.mut}>Dirakam {fmtDate(cur.creationTime)} · {Math.round(cur.duration)}s</Text>
                  {doneToday && <Text style={s.warn}>Hari ni dah post. Ini untuk esok.</Text>}
                  <Pressable style={[s.btn, busy && { opacity: 0.5 }]} disabled={busy} onPress={share}>
                    <Text style={s.bt}>{doneToday ? 'Post lagi hari ni' : 'Share / Post'}</Text>
                  </Pressable>
                  <Pressable style={s.btn2} onPress={skip}><Text style={s.bt2}>Skip video ni</Text></Pressable>
                </View>
              )}
            </View>
            {pendingDelete.length > 0 && (
              <View style={[s.card, { borderColor: '#ff6a3d' }]}>
                <Text style={s.h2}>Belum delete ({pendingDelete.length})</Text>
                {pendingDelete.map(([id, v]) => (
                  <View key={id} style={s.row}>
                    <Text style={[s.mut, { flex: 1 }]} numberOfLines={1}>{v.name || id}</Text>
                    <Pressable style={s.small} onPress={() => removeFromGallery(id)}><Text style={s.bt}>Delete</Text></Pressable>
                  </View>
                ))}
              </View>
            )}
            {skippedList.length > 0 && (
              <View style={s.card}>
                <Text style={s.h2}>Skipped ({skippedList.length})</Text>
                {skippedList.slice(0, 30).map((a) => (
                  <View key={a.id} style={s.row}>
                    <Text style={[s.mut, { flex: 1 }]} numberOfLines={1}>{a.filename}</Text>
                    <Pressable style={s.small} onPress={() => unskip(a.id)}><Text style={s.bt}>Letak balik</Text></Pressable>
                  </View>
                ))}
              </View>
            )}
            <View style={s.orders}>
              {Object.entries(ORDERS).map(([k, l]) => (
                <Pressable key={k} style={[s.chip, st.order === k && s.chipOn]} onPress={() => setOrder(k)}>
                  <Text style={[s.chipT, st.order === k && { color: '#fff' }]}>{l}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={s.h2}>Seterusnya</Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <View style={s.row}><Text style={s.mut}>{index + 2}</Text><Text style={s.item} numberOfLines={1}>{item.filename}</Text><Text style={s.mut}>{fmtDate(item.creationTime)}</Text></View>
        )}
        ListFooterComponent={<Text style={[s.mut, { marginTop: 14, fontSize: 12 }]}>Video yang di-delete masuk "Recently Deleted" dalam Photos 30 hari. Buka album tu → Select → Delete All, baru memori betul-betul bebas.</Text>}
      />
    </SafeAreaView>
  );
}

function Player({ uri }) {
  const [err, setErr] = useState('');
  const player = useVideoPlayer(uri, (p) => { p.muted = true; });
  useEffect(() => {
    const sub = player.addListener('statusChange', (e) => { if (e.status === 'error') setErr(String((e.error && e.error.message) || 'error')); });
    return () => sub.remove();
  }, [player]);
  return (
    <View>
      <VideoView player={player} style={s.video} nativeControls contentFit="contain" />
      {!!err && <Text style={s.warn}>Video error: {err}</Text>}
    </View>
  );
}

const Stat = ({ n, l }) => (<View style={s.stat}><Text style={s.statN}>{n}</Text><Text style={s.mut}>{l}</Text></View>);

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0f0f12' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0f0f12', padding: 24 },
  h1: { color: '#f1f0ec', fontSize: 24, fontWeight: '700', marginBottom: 12 },
  h2: { color: '#f1f0ec', fontSize: 15, fontWeight: '600', marginBottom: 8 },
  mut: { color: '#9a9aa3', fontSize: 13 },
  name: { color: '#f1f0ec', fontSize: 15, fontWeight: '600', marginTop: 10 },
  warn: { color: '#ff6a3d', fontSize: 13, marginTop: 6 },
  stats: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  stat: { flex: 1, backgroundColor: '#18181d', borderRadius: 12, padding: 10, alignItems: 'center' },
  statN: { color: '#f1f0ec', fontSize: 19, fontWeight: '700' },
  card: { backgroundColor: '#18181d', borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#2a2a31' },
  video: { width: '100%', height: 340, borderRadius: 10, backgroundColor: '#000' },
  btn: { backgroundColor: '#ff6a3d', borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 12 },
  bt: { color: '#fff', fontWeight: '700', fontSize: 15 },
  btn2: { borderRadius: 12, padding: 12, alignItems: 'center', marginTop: 8, borderWidth: 1, borderColor: '#2a2a31' },
  bt2: { color: '#f1f0ec', fontWeight: '600' },
  small: { backgroundColor: '#ff6a3d', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#2a2a31' },
  item: { flex: 1, color: '#f1f0ec', fontSize: 14 },
  orders: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  chip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: '#2a2a31' },
  chipOn: { backgroundColor: '#ff6a3d', borderColor: '#ff6a3d' },
  chipT: { color: '#9a9aa3', fontSize: 13 },
});
