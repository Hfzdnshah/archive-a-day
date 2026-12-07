# Archive a Day
Satu video sehari dari gallery iPhone: preview, share, lepas tu delete dari gallery. Semua dari phone, tanpa PC.

## Setup (sekali, dari phone)
1. Daftar percuma di expo.dev. Settings → Access tokens → Create → salin token.
2. Repo ni → Settings → Secrets and variables → Actions → New secret: `EXPO_TOKEN` = token tadi.
3. Tab Actions → "Publish to Expo Go" → Run workflow (auto jalan setiap push ke main).
4. Pasang **Expo Go** (App Store), login akaun Expo yang sama → tab Projects → archive-a-day.
5. Bagi Photos akses **Full Access**.

Update app: edit kod di GitHub → push → Actions publish → tutup/buka Expo Go.

## Pilihan standalone (ikon sendiri, tanpa Expo Go)
Actions → "Build unsigned IPA" (manual) → muat turun IPA → sideload guna SideStore/AltStore. Setup pertama kali perlukan PC; Apple ID percuma tamat 7 hari.
