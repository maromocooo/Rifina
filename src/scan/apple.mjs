// @ts-check
/** @typedef {import('./index.mjs').ScanContext} ScanContext */
/** @typedef {import('./index.mjs').Hint} Hint */

/** Frameworks whose presence implies a user-facing or system-level capability. */
const NOTABLE_FRAMEWORKS = /** @type {Record<string, string>} */ ({
  MapKit: 'maps',
  CoreLocation: 'location',
  HealthKit: 'health data',
  WidgetKit: 'home-screen widgets',
  ActivityKit: 'Live Activities',
  AppIntents: 'App Intents / Siri / Shortcuts',
  UserNotifications: 'local or push notifications',
  StoreKit: 'in-app purchases',
  AVFoundation: 'camera / audio / video',
  PhotosUI: 'photo picker',
  Photos: 'photo library',
  WeatherKit: 'weather',
  CloudKit: 'iCloud sync',
  SwiftData: 'persistence (SwiftData)',
  CoreData: 'persistence (Core Data)',
  Charts: 'charts',
  AuthenticationServices: 'Sign in with Apple / passkeys',
  LocalAuthentication: 'Face ID / Touch ID',
  WatchConnectivity: 'Apple Watch companion',
  CoreBluetooth: 'Bluetooth',
  CoreNFC: 'NFC',
  Vision: 'on-device vision (OCR / barcodes)',
  VisionKit: 'document / data scanning',
  Speech: 'speech recognition',
  EventKit: 'calendar / reminders',
  Contacts: 'contacts',
  MessageUI: 'mail / message composer',
  GameKit: 'Game Center',
  ARKit: 'augmented reality',
  RealityKit: 'augmented reality',
  PassKit: 'Apple Pay / Wallet',
  BackgroundTasks: 'background refresh',
  TipKit: 'in-app tips',
  FirebaseMessaging: 'push notifications (Firebase)',
  FirebaseAuth: 'accounts (Firebase Auth)',
  GoogleMobileAds: 'ads (AdMob)',
  RevenueCat: 'subscriptions (RevenueCat)',
});

const USAGE_KEYS = /** @type {Record<string, string>} */ ({
  NSCameraUsageDescription: 'camera',
  NSPhotoLibraryUsageDescription: 'photo library',
  NSPhotoLibraryAddUsageDescription: 'saving photos',
  NSLocationWhenInUseUsageDescription: 'location (in use)',
  NSLocationAlwaysAndWhenInUseUsageDescription: 'location (always)',
  NSMicrophoneUsageDescription: 'microphone',
  NSSpeechRecognitionUsageDescription: 'speech recognition',
  NSHealthShareUsageDescription: 'reading health data',
  NSHealthUpdateUsageDescription: 'writing health data',
  NSMotionUsageDescription: 'motion & fitness',
  NSBluetoothAlwaysUsageDescription: 'Bluetooth',
  NSContactsUsageDescription: 'contacts',
  NSCalendarsUsageDescription: 'calendar',
  NSRemindersUsageDescription: 'reminders',
  NSFaceIDUsageDescription: 'Face ID',
  NSUserTrackingUsageDescription: 'ad tracking (ATT)',
  NFCReaderUsageDescription: 'NFC',
});

/**
 * App-level facts for Apple-platform projects: name, bundle id, device
 * families, accent/named colors, localizations and capability hints.
 * @param {ScanContext} ctx
 * @param {Record<string, number>} imports
 */
export function appleProjectInfo(ctx, imports) {
  /** @type {import('./index.mjs').AppInfo} */
  const app = {};
  /** @type {Hint[]} */
  const hints = [];
  /** @type {Set<string>} */
  const capabilities = new Set();

  // project.pbxproj
  for (const f of ctx.files.filter((x) => x.name === 'project.pbxproj')) {
    const t = ctx.read(f);
    if (!t) continue;
    app.name ??= setting(t, 'INFOPLIST_KEY_CFBundleDisplayName') ?? undefined;
    app.bundleId ??= setting(t, 'PRODUCT_BUNDLE_IDENTIFIER') ?? undefined;
    const families = setting(t, 'TARGETED_DEVICE_FAMILY');
    if (families) {
      const fam = families.split(',').map((s) => s.trim());
      app.devices = [
        ...(fam.includes('1') ? ['iphone'] : []),
        ...(fam.includes('2') ? ['ipad'] : []),
        ...(fam.includes('4') ? ['watch'] : []),
        ...(fam.includes('7') ? ['vision'] : []),
      ];
    }
    const sdk = setting(t, 'SDKROOT');
    if (sdk === 'macosx') app.devices = [...new Set([...(app.devices ?? []), 'mac'])];
    if (sdk === 'xros') app.devices = [...new Set([...(app.devices ?? []), 'vision'])];
    for (const m of t.matchAll(/\bINFOPLIST_KEY_(NS\w+UsageDescription)\b/g)) {
      if (USAGE_KEYS[m[1]]) capabilities.add(USAGE_KEYS[m[1]]);
    }
    for (const m of t.matchAll(/productType = "com\.apple\.product-type\.([\w.-]+)"/g)) {
      const type = m[1];
      if (type === 'app-extension') capabilities.add('app extension target');
      if (type.startsWith('watchapp') || type === 'application.watchapp2') capabilities.add('Apple Watch app target');
    }
    if (!app.name) {
      const pn = setting(t, 'PRODUCT_NAME');
      if (pn && !pn.includes('$')) app.name = pn;
    }
  }

  // Info.plist
  for (const f of ctx.files.filter((x) => x.name === 'Info.plist' && !x.test)) {
    const t = ctx.read(f);
    if (!t) continue;
    const display = plistString(t, 'CFBundleDisplayName') ?? plistString(t, 'CFBundleName');
    if (display && !display.includes('$')) app.name ??= display;
    const bid = plistString(t, 'CFBundleIdentifier');
    if (bid && !bid.includes('$')) app.bundleId ??= bid;
    const region = plistString(t, 'CFBundleDevelopmentRegion');
    if (region && !region.includes('$')) app.locale ??= region;
    for (const key of Object.keys(USAGE_KEYS)) if (t.includes(`<key>${key}</key>`)) capabilities.add(USAGE_KEYS[key]);
    if (/<key>UIBackgroundModes<\/key>/.test(t)) capabilities.add('background modes');
    if (/<key>CFBundleURLTypes<\/key>/.test(t)) capabilities.add('custom URL scheme (deep links)');
  }

  // Entitlements
  for (const f of ctx.files.filter((x) => x.ext === '.entitlements')) {
    const t = ctx.read(f);
    if (!t) continue;
    if (t.includes('aps-environment')) capabilities.add('push notifications');
    if (t.includes('com.apple.developer.icloud')) capabilities.add('iCloud');
    if (t.includes('com.apple.developer.healthkit')) capabilities.add('HealthKit');
    if (t.includes('com.apple.security.application-groups')) capabilities.add('app groups (shared with extensions)');
    if (t.includes('com.apple.developer.associated-domains')) capabilities.add('universal links');
    if (t.includes('com.apple.developer.applesignin')) capabilities.add('Sign in with Apple');
  }

  // Frameworks actually imported
  /** @type {string[]} */
  const frameworks = [];
  for (const name of Object.keys(imports)) {
    if (NOTABLE_FRAMEWORKS[name]) frameworks.push(`${name} — ${NOTABLE_FRAMEWORKS[name]}`);
  }

  // Asset catalog colors
  /** @type {Record<string, string>} */
  const colors = {};
  for (const f of ctx.files.filter((x) => x.name === 'Contents.json' && /\.colorset\/Contents\.json$/.test(x.rel))) {
    const t = ctx.read(f);
    if (!t) continue;
    const name = /([^/]+)\.colorset\/Contents\.json$/.exec(f.rel)?.[1];
    const hex = colorsetHex(t);
    if (name && hex && Object.keys(colors).length < 24) colors[name] = hex;
  }
  if (Object.keys(colors).length) {
    app.colors = colors;
    if (colors.AccentColor) app.accent = colors.AccentColor;
  }

  // Localizations
  /** @type {Set<string>} */
  const locales = new Set();
  for (const f of ctx.files) {
    const m = /(?:^|\/)([A-Za-z-]+)\.lproj\//.exec(f.rel);
    if (m && m[1] !== 'Base') locales.add(m[1]);
    if (f.ext === '.xcstrings') {
      const t = ctx.read(f);
      const src = t ? /"sourceLanguage"\s*:\s*"([^"]+)"/.exec(t)?.[1] : null;
      if (src) {
        locales.add(src);
        app.locale ??= src;
      }
      if (t) for (const lm of t.matchAll(/"localizations"\s*:\s*\{\s*"([A-Za-z-]+)"/g)) locales.add(lm[1]);
    }
  }
  if (locales.size) app.locales = [...locales].sort();

  if (capabilities.size) hints.push({ kind: 'system', label: `Declared capabilities: ${[...capabilities].sort().join(', ')}` });
  if (frameworks.length) hints.push({ kind: 'system', label: `Frameworks in use: ${frameworks.join('; ')}` });

  return { app, hints };
}

function setting(/** @type {string} */ pbx, /** @type {string} */ key) {
  const m = new RegExp(`\\b${key} = ("(?:[^"\\\\]|\\\\.)*"|[^;\\n]+);`).exec(pbx);
  if (!m) return null;
  const v = m[1].trim();
  return v.startsWith('"') ? v.slice(1, -1).replace(/\\"/g, '"') : v;
}

function plistString(/** @type {string} */ plist, /** @type {string} */ key) {
  const m = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist);
  return m ? decodeXml(m[1].trim()) : null;
}

function decodeXml(/** @type {string} */ s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

/**
 * First color of an Xcode colorset as #rrggbb. Components may be floats
 * ("0.784"), 0-255 integers ("200") or hex ("0xC8").
 * @param {string} json
 */
export function colorsetHex(json) {
  try {
    const data = JSON.parse(json);
    const entries = Array.isArray(data.colors) ? data.colors : [];
    const light = entries.find((/** @type {any} */ e) => !e.appearances) ?? entries[0];
    const comp = light?.color?.components;
    if (!comp) return null;
    const ch = (/** @type {unknown} */ v) => {
      const s = String(v).trim();
      let n;
      if (/^0x/i.test(s)) n = parseInt(s, 16);
      else if (s.includes('.')) n = Math.round(parseFloat(s) * 255);
      else n = parseInt(s, 10);
      if (!Number.isFinite(n)) return null;
      return Math.max(0, Math.min(255, n));
    };
    const r = ch(comp.red);
    const g = ch(comp.green);
    const b = ch(comp.blue);
    if (r == null || g == null || b == null) return null;
    return '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}
