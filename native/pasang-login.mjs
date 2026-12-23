// Memasang login Google resmi (Google Sign-In & Credential Manager) ke proyek android/ Capacitor.
// Jalankan dari akar proyek: node native/pasang-login.mjs   (aman dijalankan berulang)
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ANDROID_DIR = 'android';
const JAVA_ROOT = join(ANDROID_DIR, 'app', 'src', 'main', 'java');
const GRADLE_PATH = join(ANDROID_DIR, 'app', 'build.gradle');
const PLUGIN_TEMPLATE_PATH = join(SCRIPT_DIR, 'CutProGooglePlugin.java');

const fail = (message) => {
  console.error('GAGAL: ' + message);
  process.exit(1);
};

const warn = (message) => {
  console.warn('PERINGATAN: ' + message);
};

const hasAndroidProject = () => existsSync(JAVA_ROOT) && existsSync(GRADLE_PATH);

const findFile = (dir, targetName) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findFile(fullPath, targetName);
      if (hit) return hit;
    } else if (entry.name === targetName) {
      return fullPath;
    }
  }
  return null;
};

const buildFallbackPlugin = (pkg) => `package ${pkg};

import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "CutProGooglePlugin")
public class CutProGooglePlugin extends Plugin {
    private static final String TAG = "CutProGooglePlugin";

    @PluginMethod
    public void signIn(PluginCall call) {
        Log.w(TAG, "signIn dipanggil pada placeholder CutProGooglePlugin (${pkg})");
        call.reject("idToken Google tidak diterima dari plugin native: pasang implementasi Credential Manager / Google Sign-In pada CutProGooglePlugin.java");
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("status", "signed_out");
        call.resolve(ret);
    }
}
`;

// 1. Pastikan proyek Capacitor Android lengkap
if (!hasAndroidProject()) {
  warn('Struktur android/ belum lengkap; membuat ulang proyek Capacitor Android.');
  try {
    if (existsSync(ANDROID_DIR)) {
      rmSync(ANDROID_DIR, { recursive: true, force: true });
    }
    execSync('npx cap add android', { stdio: 'inherit' });
    execSync('npx cap sync android', { stdio: 'inherit' });
  } catch (err) {
    fail('Gagal menyiapkan proyek Capacitor Android: ' + (err?.message || err));
  }
}

if (!hasAndroidProject()) {
  fail('Folder android/ tetap tidak lengkap setelah "npx cap add android" dan "npx cap sync android".');
}

// 2. Salin google-services.json jika tersedia
const googleServicesCandidates = [
  join(SCRIPT_DIR, 'google-services.json'),
  'google-services.json',
];
const foundGoogleServices = googleServicesCandidates.find((p) => existsSync(p));
if (foundGoogleServices) {
  const targetGoogleServices = join(ANDROID_DIR, 'app', 'google-services.json');
  mkdirSync(dirname(targetGoogleServices), { recursive: true });
  copyFileSync(foundGoogleServices, targetGoogleServices);
  console.log('Menyalin google-services.json dari ' + foundGoogleServices + ' ke ' + targetGoogleServices);
}

// 3. Temukan MainActivity.java & baca package name
const mainPath = findFile(JAVA_ROOT, 'MainActivity.java');
if (!mainPath) {
  fail('MainActivity.java tidak ditemukan di dalam ' + JAVA_ROOT);
}

let mainContent = readFileSync(mainPath, 'utf8');
if (mainContent.includes('SocialLogin')) {
  fail('MainActivity.java masih berisi kode plugin lama (SocialLogin). Kembalikan MainActivity ke bawaan Capacitor.');
}

const pkgMatch = mainContent.match(/^\s*package\s+([\w.]+)\s*;/m);
const pkg = pkgMatch?.[1]?.trim();
if (!pkg) {
  fail('Nama package tidak terbaca dari ' + mainPath);
}

// 4. Salin CutProGooglePlugin.java ke folder package Android
const mainDir = dirname(mainPath);
mkdirSync(mainDir, { recursive: true });

let pluginSource;
if (existsSync(PLUGIN_TEMPLATE_PATH)) {
  pluginSource = readFileSync(PLUGIN_TEMPLATE_PATH, 'utf8');
} else {
  warn('native/CutProGooglePlugin.java tidak ditemukan; membuat file plugin dasar otomatis.');
  pluginSource = buildFallbackPlugin(pkg);
}

const renderedPlugin = pluginSource.replace(/__PACKAGE__/g, pkg);
const targetPluginPath = join(mainDir, 'CutProGooglePlugin.java');
writeFileSync(targetPluginPath, renderedPlugin, 'utf8');

// 5. Daftarkan CutProGooglePlugin di MainActivity.java jika belum ada
const registerLine = 'registerPlugin(CutProGooglePlugin.class);';
if (!mainContent.includes(registerLine)) {
  if (/super\.onCreate\s*\(/.test(mainContent)) {
    mainContent = mainContent.replace(
      /([ \t]*)(super\.onCreate\s*\([^)]*\)\s*;)/,
      (_, indent, superCall) => `${indent}${registerLine}\n${indent}${superCall}`
    );
  } else if (/class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/.test(mainContent)) {
    const onCreateBlock = [
      '',
      '    @Override',
      '    public void onCreate(android.os.Bundle savedInstanceState) {',
      `        ${registerLine}`,
      '        super.onCreate(savedInstanceState);',
      '    }',
      ''
    ].join('\n');

    const updated = mainContent.replace(
      /(class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)([\s\S]*)\}\s*$/,
      (_, classHead, classBody) => `${classHead}${classBody.trimEnd()}\n${onCreateBlock}}\n`
    );

    if (updated === mainContent) {
      fail('Struktur MainActivity.java tidak dikenali. Tambahkan manual di onCreate(): ' + registerLine);
    }
    mainContent = updated;
  } else {
    fail('Kelas MainActivity extends BridgeActivity tidak ditemukan. Tambahkan manual: ' + registerLine);
  }

  writeFileSync(mainPath, mainContent, 'utf8');
}

// 6. Tambahkan dependensi Gradle satu per satu agar tidak dobel/nabrak
let gradleContent = readFileSync(GRADLE_PATH, 'utf8');
if (!/dependencies\s*\{/m.test(gradleContent)) {
  fail('Blok dependencies { ... } tidak ditemukan di ' + GRADLE_PATH);
}

const requiredDeps = [
  {
    marker: 'com.google.android.gms:play-services-auth',
    line: '    implementation "com.google.android.gms:play-services-auth:21.2.0"'
  },
  {
    marker: 'androidx.credentials:credentials:',
    line: '    implementation "androidx.credentials:credentials:1.3.0"'
  },
  {
    marker: 'androidx.credentials:credentials-play-services-auth',
    line: '    implementation "androidx.credentials:credentials-play-services-auth:1.3.0"'
  },
  {
    marker: 'com.google.android.libraries.identity.googleid:googleid',
    line: '    implementation "com.google.android.libraries.identity.googleid:googleid:1.1.1"'
  }
];

const missingLines = requiredDeps
  .filter((dep) => !gradleContent.includes(dep.marker))
  .map((dep) => dep.line);

if (missingLines.length > 0) {
  gradleContent = gradleContent.replace(
    /dependencies\s*\{/m,
    ['dependencies {', ...missingLines].join('\n')
  );
  writeFileSync(GRADLE_PATH, gradleContent, 'utf8');
  console.log('Menambahkan dependensi Google Auth/Credential Manager ke ' + GRADLE_PATH);
}

console.log('Login Google resmi terpasang untuk package ' + pkg);
