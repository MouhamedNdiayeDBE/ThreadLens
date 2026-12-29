import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const androidDir = path.join(root, 'android');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const capacitorConfig = fs.readFileSync(path.join(root, 'capacitor.config.ts'), 'utf8');
const appIdMatch = capacitorConfig.match(/appId\s*:\s*['"]([^'"]+)['"]/);
if (!appIdMatch) throw new Error('Impossible de lire appId dans capacitor.config.ts.');
const appId = appIdMatch[1];
const versionName = packageJson.version;
const versionCode = Number(process.env.THREADLENS_VERSION_CODE || 30);
const minSdk = Number(process.env.THREADLENS_MIN_SDK || 26);
const compileSdk = Number(process.env.THREADLENS_COMPILE_SDK || 37);
const targetSdk = Number(process.env.THREADLENS_TARGET_SDK || 37);
const isWindows = process.platform === 'win32';
if (!Number.isInteger(versionCode) || versionCode < 1) throw new Error('THREADLENS_VERSION_CODE doit être un entier positif.');
if (![minSdk, compileSdk, targetSdk].every(Number.isInteger) || minSdk < 23 || compileSdk < targetSdk || targetSdk < 36) throw new Error('Configuration SDK invalide : cible API 36 minimum requise.');

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: isWindows, env: process.env });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} a échoué.`);
}

if (!fs.existsSync(androidDir)) {
  run('npx', ['cap', 'add', 'android']);
}

const generatedMain = path.join(androidDir, 'app/src/main/java/com/scholasync/threadlens');
fs.mkdirSync(generatedMain, { recursive: true });
for (const file of ['MainActivity.java', 'IncomingSharePlugin.java']) {
  fs.copyFileSync(path.join(root, 'android-template/app/src/main/java/com/scholasync/threadlens', file), path.join(generatedMain, file));
}

const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
// AGP 7.3+ takes namespace/applicationId from Gradle; remove the legacy source-manifest package attribute.
manifest = manifest.replace(/\s+package="[^"]+"/g, '');
// Restrict merged app-level permissions to network access only. The file picker
// and content URI grant flow do not require broad storage permissions.
manifest = manifest.replace(/\s*<uses-permission[^>]*\/>/g, '');
manifest = manifest.replace(/(<manifest[^>]*>)/, (opening) => {
  const withTools = opening.includes('xmlns:tools=') ? opening : opening.replace(/>$/, ' xmlns:tools="http://schemas.android.com/tools">');
  return `${withTools}\n    <uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="com.android.vending.BILLING" />\n` + [
    'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'MANAGE_EXTERNAL_STORAGE',
    'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'READ_MEDIA_VISUAL_USER_SELECTED', 'ACCESS_MEDIA_LOCATION',
    'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION',
    'READ_CONTACTS', 'WRITE_CONTACTS', 'READ_CALL_LOG', 'WRITE_CALL_LOG', 'READ_SMS', 'SEND_SMS',
  ].map((permission) => `    <uses-permission android:name="android.permission.${permission}" tools:node="remove" />`).join('\n');
});
manifest = manifest.replace(/android:usesCleartextTraffic="[^"]*"/g, 'android:usesCleartextTraffic="false"');
if (!manifest.includes('android:usesCleartextTraffic=')) manifest = manifest.replace('<application ', '<application android:usesCleartextTraffic="false" ');
manifest = manifest.replace(/android:launchMode="[^"]*"/g, 'android:launchMode="singleTask"');
if (!manifest.includes('android:launchMode=')) manifest = manifest.replace('<activity ', '<activity android:launchMode="singleTask" ');
// Only the launcher activity needs to be exported for SEND/VIEW intents.
// Never flip FileProvider or any other internal component to exported=true.
manifest = manifest.replace(/(<activity\b[^>]*?)\s+android:exported="[^"]*"/g, '$1 android:exported="true"');
if (!/<activity\b[^>]*\bandroid:exported=/.test(manifest)) {
  manifest = manifest.replace(/<activity\b/, '<activity android:exported="true"');
}
manifest = manifest.replace(/android:label="[^"]*"/g, 'android:label="@string/app_name"');
if (!manifest.includes('android:label=')) manifest = manifest.replace('<application ', '<application android:label="@string/app_name" ');
manifest = manifest.replace(/android:allowBackup="[^"]*"/g, 'android:allowBackup="false"');
if (!manifest.includes('android:allowBackup=')) manifest = manifest.replace('<application ', '<application android:allowBackup="false" ');
manifest = manifest.replace(/android:fullBackupContent="[^"]*"/g, 'android:fullBackupContent="false"');
if (!manifest.includes('android:fullBackupContent=')) manifest = manifest.replace('<application ', '<application android:fullBackupContent="false" ');
manifest = manifest.replace(/android:dataExtractionRules="[^"]*"/g, 'android:dataExtractionRules="@xml/threadlens_data_extraction_rules"');
if (!manifest.includes('android:dataExtractionRules=')) manifest = manifest.replace('<application ', '<application android:dataExtractionRules="@xml/threadlens_data_extraction_rules" ');
manifest = manifest.replace(/android:icon="[^"]*"/g, 'android:icon="@mipmap/ic_launcher"');
if (!manifest.includes('android:icon=')) manifest = manifest.replace('<application ', '<application android:icon="@mipmap/ic_launcher" ');
manifest = manifest.replace(/android:roundIcon="[^"]*"/g, 'android:roundIcon="@mipmap/ic_launcher_round"');
if (!manifest.includes('android:roundIcon=')) manifest = manifest.replace('<application ', '<application android:roundIcon="@mipmap/ic_launcher_round" ');

const viewFilter = `            <intent-filter>\n                <action android:name="android.intent.action.VIEW" />\n                <category android:name="android.intent.category.DEFAULT" />\n                <category android:name="android.intent.category.BROWSABLE" />\n                <data android:scheme="http" />\n                <data android:scheme="https" />\n            </intent-filter>\n`;
const sendFilter = `            <intent-filter>\n                <action android:name="android.intent.action.SEND" />\n                <category android:name="android.intent.category.DEFAULT" />\n                <data android:mimeType="text/plain" />\n            </intent-filter>\n`;
if (!manifest.includes('android.intent.action.SEND')) manifest = manifest.replace('</activity>', `${sendFilter}        </activity>`);
if (!manifest.includes('android.intent.action.VIEW')) manifest = manifest.replace('</activity>', `${viewFilter}        </activity>`);
fs.writeFileSync(manifestPath, manifest);

const appBuildPath = path.join(androidDir, 'app/build.gradle');
let appBuild = fs.readFileSync(appBuildPath, 'utf8');
appBuild = appBuild
  // Capacitor 9's Groovy template uses `namespace = "..."`; accept older
  // method-call syntax too, then normalize to the supported assignment form.
  .replace(/namespace\s*(?:=\s*)?["'][^"']+["']/, `namespace = "${appId}"`)
  .replace(/applicationId\s*(?:=\s*)?["'][^"']+["']/, `applicationId "${appId}"`)
  .replace(/versionCode\s*(?:=\s*)?\d+/, `versionCode ${versionCode}`)
  .replace(/versionName\s*(?:=\s*)?["'][^"']+["']/, `versionName "${versionName}"`);
if (!/namespace\s*(?:=\s*)?["']/.test(appBuild) || !/applicationId\s*(?:=\s*)?["']/.test(appBuild) || !/versionCode\s+\d+/.test(appBuild) || !/versionName\s+["']/.test(appBuild)) {
  throw new Error('Le fichier android/app/build.gradle ne contient pas les propriétés Android attendues ; vérifier le template Capacitor généré.');
}
if (!appBuild.includes("threadlens-signing.gradle")) {
  appBuild += "\n\napply from: 'threadlens-signing.gradle'\n";
}
fs.writeFileSync(appBuildPath, appBuild);
fs.copyFileSync(path.join(root, 'android-template/app/threadlens-signing.gradle'), path.join(androidDir, 'app/threadlens-signing.gradle'));

const variablesPath = path.join(androidDir, 'variables.gradle');
if (fs.existsSync(variablesPath)) {
  let variables = fs.readFileSync(variablesPath, 'utf8');
  variables = variables
    .replace(/minSdkVersion\s*=\s*\d+/, `minSdkVersion = ${minSdk}`)
    .replace(/compileSdkVersion\s*=\s*\d+/, `compileSdkVersion = ${compileSdk}`)
    .replace(/targetSdkVersion\s*=\s*\d+/, `targetSdkVersion = ${targetSdk}`);
  fs.writeFileSync(variablesPath, variables);
}

const stringsPath = path.join(androidDir, 'app/src/main/res/values/strings.xml');
fs.mkdirSync(path.dirname(stringsPath), { recursive: true });
{
  fs.writeFileSync(stringsPath, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="app_name">ThreadLens</string>\n    <string name="title_activity_main">ThreadLens</string>\n    <string name="package_name">${appId}</string>\n    <string name="custom_url_scheme">${appId}</string>\n</resources>\n`);
}

const iconSizes = { 'mipmap-mdpi': 48, 'mipmap-hdpi': 72, 'mipmap-xhdpi': 96, 'mipmap-xxhdpi': 144, 'mipmap-xxxhdpi': 192 };
const foregroundSizes = { 'mipmap-mdpi': 108, 'mipmap-hdpi': 162, 'mipmap-xhdpi': 216, 'mipmap-xxhdpi': 324, 'mipmap-xxxhdpi': 432 };
const sizeForDensity = (folder) => foregroundSizes[folder];
for (const [folder, size] of Object.entries(iconSizes)) {
  const dest = path.join(androidDir, 'app/src/main/res', folder);
  fs.mkdirSync(dest, { recursive: true });
  const source = path.join(root, 'native-assets/android-icons', `ic_launcher-${size}.png`);
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(dest, 'ic_launcher.png'));
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(dest, 'ic_launcher_round.png'));
  const foreground = path.join(root, 'native-assets/android-icons', `ic_launcher_foreground-${sizeForDensity(folder)}.png`);
  if (fs.existsSync(foreground)) fs.copyFileSync(foreground, path.join(dest, 'ic_launcher_foreground.png'));
}

const resDir = path.join(androidDir, 'app/src/main/res');
const xmlDir = path.join(resDir, 'xml');
fs.mkdirSync(xmlDir, { recursive: true });
fs.copyFileSync(path.join(root, 'android-template/app/src/main/res/xml/threadlens_data_extraction_rules.xml'), path.join(xmlDir, 'threadlens_data_extraction_rules.xml'));
const valuesDir = path.join(resDir, 'values');
fs.mkdirSync(valuesDir, { recursive: true });
fs.writeFileSync(path.join(valuesDir, 'threadlens-colors.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="threadlens_background">#17162F</color></resources>\n`);
const drawableDir = path.join(resDir, 'drawable');
fs.mkdirSync(drawableDir, { recursive: true });
const splashDir = path.join(resDir, 'drawable-nodpi');
fs.mkdirSync(splashDir, { recursive: true });
fs.copyFileSync(path.join(root, 'native-assets/android-icons/threadlens-splash.png'), path.join(splashDir, 'threadlens_splash.png'));
fs.writeFileSync(path.join(drawableDir, 'threadlens_launch_splash.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<layer-list xmlns:android="http://schemas.android.com/apk/res/android"><item android:drawable="@color/threadlens_background"/><item android:gravity="center" android:drawable="@drawable/threadlens_splash"/></layer-list>\n`);
const stylesPath = path.join(valuesDir, 'styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  styles = styles.replace(/@drawable\/splash/g, '@drawable/threadlens_launch_splash');
  if (styles.includes('name="AppTheme.NoActionBarLaunch"') && !styles.includes('windowSplashScreenBackground')) {
    styles = styles.replace(/(<style name="AppTheme\.NoActionBarLaunch"[^>]*>)/, '$1\n        <item name="windowSplashScreenBackground">@color/threadlens_background</item>\n        <item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher_foreground</item>\n        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>');
  }
  fs.writeFileSync(stylesPath, styles);
}

// Replace any generated Capacitor adaptive launcher XML with our approved icon.
const adaptiveDir = path.join(resDir, 'mipmap-anydpi-v26');
fs.mkdirSync(adaptiveDir, { recursive: true });
for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
  fs.writeFileSync(path.join(adaptiveDir, name), `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/threadlens_background"/><foreground android:drawable="@mipmap/ic_launcher_foreground"/></adaptive-icon>\n`);
}

console.log(`Android configuré : ${appId}, version ${versionName} (${versionCode}), minSdk ${minSdk}, compile/target API ${compileSdk}/${targetSdk}. Vérifier la disponibilité de ce package dans Play Console avant publication.`);
