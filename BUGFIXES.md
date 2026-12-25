# Synchron X — Bug Report & Fixes (2026-12-25)

Live site checked: https://synchron-x.vercel.app/#/ (home, app detail,
install, about, search, back button) + full code audit of the uploaded zip.

## Sobcheye boro problem (code diye fix hobe na)

**ProxyBrowser-er kono published APK release nai.** Repo
`rjmiftahul2-coder/synchron-x` ache, kintu releases page khali. Tai version /
size / date "—" dekhay, download count + changelog nai, ar download button
khali GitHub releases page-e niye jay.
**Solution:** Repo-te **Releases → Draft a new release** → tag `v1.0.0` →
changelog likho → `.apk` file attach koro → "pre-release" unchecked rekhe
**Publish**. Site automatic real version, size, date, changelog, SHA-256 ar
download count dekhabe. Code change lagbe na.

## Live site-e pawa bug → fix

1. **Ekta app-i duibar** — Featured card ar All Apps card-e same ProxyBrowser.
   Fix: All Apps grid theke featured app baad; ekta app thakle All Apps
   section-i hide hoye jay. Search-e sob app-i khuje pawa jay.
2. **Home-e bojha jeto na je APK ekhono nai** — "Checking latest release…"
   lekha hothat gayeb hoye button "Get it on GitHub" hoye jeto.
   Fix: pill ekhon obostha onujayi "No release yet" / "Coming soon" /
   "Release info unavailable" bole; gayeb hoy na.
3. **Release check shesh howar agei download click kora jeto** — vul page-e
   chole jete parto. Fix: check shesh na howa porjonto button disabled.
4. **Install page dead-end** — kono app/download link chilo na, ar Step 1-e
   emon button-er naam chilo jeta settled UI-te thake na.
   Fix: "Get ProxyBrowser" + "Browse all apps" button add; Step 1-er lekha
   duita button label-er jonnoi thik kora.
5. **About page-er GitHub button** profile-er bodle repo-te jeto.
   Fix: ekhon `https://github.com/rjmiftahul2-coder` profile-e jay.
6. **Email button-e address dekhaito na.** Fix: button-e ekhon puro email
   address-tai lekha thake.
7. **About-e generic person icon.** Fix: "MJ" monogram.
8. **Na-jana claim** — "Small APK sizes" (size jana nai) ar "zero middlemen"
   (download GitHub diye hoy). Fix: lekha soft kore sotti kotha bola hoyeche.
9. **App detail-e feature list chilo na**, description tagline-i repeat korto.
   Fix: `apps.json`-e `features` list add (multi-account, cookie import,
   one-tap switching, proxy manager) — detail page-e bullet list dekhay.
10. **Footer majhkhane veshe thakto**, niche boro khali jayga.
    Fix: footer ekhon page-er ekdom niche stick kore.

## Code audit-e pawa bug → fix

11. **Repo na thakle (404)** button GitHub-er 404 page-e pathato.
    Fix: alada "repo ekhono create hoyni" note, button disabled.
12. **API fail korle retry chilo na.** Fix: detail page-e "Try again" button.
13. **Changelog-e raw markdown** (`##`, `**bold**`, link syntax) dekhaito.
    Fix: clean plain text-e convert hoy (tobu text hisebei boshe, HTML hisebe
    na — tai injection hobe na). Lomba changelog 3000 character-e kata hoy.
14. **Ekadhik APK thakle** alphabetical first-ta nito — split/config APK
    select hoye jete parto. Fix: universal APK age, split/config/arm/x86
    APK pore.
15. **Download link invalid holeo** version/count dekhaito.
    Fix: shudhu real `github.com` download link ache emon release-i count hoy.
16. **Button state bodlale purono `target="_blank"` theke jeto.**
    Fix: prottek state change-e clear hoy.
17. **Share korle preview chilo na.** Fix: Open Graph / Twitter meta tag add.
18. **`apps.json` browser cache-e atke thakte parto** — update deploy korleo
    purono data dekhaito. Fix: `vercel.json`-e `apps.json`/`index.html`-er
    jonno `Cache-Control: no-cache`.

## Ja thik chilo (bug na)

- Search: nonsense query-te empty state + Clear search kaj kore; "proxy"
  dile result ashe. Back button-e search query theke jay.
- Detail page-e top nav-e "Home" highlight — eta iccha korei, karon detail
  home section-er-i ongsho.
- Privacy line "We do not collect user data…" — original brief-e evabei
  chilo, tai rakha hoyeche.

## Ekta sotorkota

Live site-er kichu ongsho (jemon Install page-er 5 step) uploaded zip-er
file-er sathe mile na — mane live version-e pore edit hoyeche. Ei fixed zip
deploy korle live edit-gulo overwrite hoye jabe. Live edit-gulo rakhte chaile
oi version-er file pathao, ami merge kore dibo.

## Baki kaj (tomar)

1. `synchron-x` repo-te prothom APK release publish kora (upore bola moto).
2. ProxyBrowser-er screenshot `assets/`-e rekhe `apps.json`-er
   `screenshots` list-e path add kora (ekhon khali bole section hide thake).
3. Ei fixed zip-ta Vercel-e redeploy kora.
