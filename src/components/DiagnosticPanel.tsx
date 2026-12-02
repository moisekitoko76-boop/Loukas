import React, {useState} from 'react';
import {AlertTriangle, CheckCircle2, Database, RefreshCw, ShieldCheck, Smartphone, Wifi} from 'lucide-react';
import {fetchApiJson} from '../lib/api';
import {
  FIREBASE_APPLET_INFO,
  testFirebaseConnection,
  type FirebaseConnectionStatus,
} from '../lib/firebase';
import type {HealthTestResult} from '../types/chat';

interface DiagnosticPanelProps {
  mode: 'diagnostic' | 'firebase';
}

const KOTLIN_FIREBASE_SNIPPET = `// Dans build.gradle.kts (Module :app) — AUCUNE clé API secrète ici
dependencies {
    implementation(platform("com.google.firebase:firebase-bom:33.12.0"))
    implementation("com.google.firebase:firebase-ai")
    implementation("com.google.firebase:firebase-appcheck-playintegrity")
    debugImplementation("com.google.firebase:firebase-appcheck-debug")
}

// Dans Application.onCreate() — Activer App Check AVANT tout appel BATIGPT
Firebase.initialize(context = this)
val appCheck = Firebase.appCheck
appCheck.installAppCheckProviderFactory(
    if (BuildConfig.DEBUG) DebugAppCheckProviderFactory.getInstance()
    else PlayIntegrityAppCheckProviderFactory.getInstance()
)

// Appel BATIGPT via Firebase AI Logic (modèle gratuit actif + délai étendu, sans clé API en dur)
val model = Firebase.ai(backend = GenerativeBackend.googleAI())
    .generativeModel(
        modelName = "gemini-3.1-flash-lite",
        requestOptions = RequestOptions(timeout = 60.seconds)
    )`;

export const DiagnosticPanel: React.FC<DiagnosticPanelProps> = ({mode}) => {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<HealthTestResult | null>(null);
  const [firebaseResult, setFirebaseResult] = useState<FirebaseConnectionStatus | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const runLiveTest = async () => {
    setTesting(true);
    setFetchError(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);

    try {
      const [geminiOutcome, firebaseOutcome] = await Promise.allSettled([
        (async () => {
          const {response, parsed} = await fetchApiJson<HealthTestResult>('/api/health?test=true', {
            method: 'GET',
            headers: {Accept: 'application/json'},
            signal: controller.signal,
          });
          if (!parsed.data) {
            throw new Error(parsed.parseError ?? `Réponse invalide du serveur (HTTP ${response.status}).`);
          }
          return parsed.data;
        })(),
        testFirebaseConnection(),
      ]);

      if (geminiOutcome.status === 'fulfilled') {
        setResult(geminiOutcome.value);
      } else {
        setResult(null);
        const err = geminiOutcome.reason;
        if (err instanceof DOMException && err.name === 'AbortError') {
          setFetchError('Le test côté navigateur a expiré après 30 secondes.');
        } else if (err instanceof Error) {
          setFetchError(err.message);
        } else {
          setFetchError('Impossible de joindre le serveur BATIGPT. Vérifiez votre connexion réseau.');
        }
      }

      if (firebaseOutcome.status === 'fulfilled') {
        setFirebaseResult(firebaseOutcome.value);
      }
    } finally {
      clearTimeout(timer);
      setTesting(false);
    }
  };

  if (mode === 'firebase') {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-8 px-4 py-6 sm:px-6 lg:py-8">
        <section className="space-y-3 border-b border-slate-200 pb-6">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Configuration Firebase &amp; Android pour BATIGPT
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-slate-600">
            Votre application web BATIGPT est connectée au projet Firebase{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
              {FIREBASE_APPLET_INFO.projectId}
            </code>
            . Voici également les vérifications à suivre sur console Firebase pour votre application Android, sans jamais
            écrire de clé API secrète dans le code.
          </p>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <article className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2.5 text-slate-900">
              <ShieldCheck className="h-5 w-5 text-blue-600 shrink-0" />
              <h2 className="text-base font-semibold">01. Firebase App Check</h2>
            </div>
            <p className="text-sm leading-relaxed text-slate-600">
              Si App Check est activé sur Firebase AI Logic sans jeton valide, la requête reste bloquée ou est rejetée.
            </p>
            <ul className="mt-3 space-y-2 text-sm text-slate-700 list-disc pl-4">
              <li>Ouvrez console.firebase.google.com sur votre téléphone.</li>
              <li>Menu Build → App Check → onglet API → vérifiez « Firebase AI Logic ».</li>
              <li>En test/debug : copiez le Debug Token affiché dans Logcat et ajoutez-le dans « Manage debug tokens ».</li>
              <li>En production : associez Play Integrity avec l’empreinte SHA-256 de votre APK.</li>
            </ul>
          </article>

          <article className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2.5 text-slate-900">
              <Wifi className="h-5 w-5 text-blue-600 shrink-0" />
              <h2 className="text-base font-semibold">02. Service IA, Quota 429 &amp; Réseau Android</h2>
            </div>
            <p className="text-sm leading-relaxed text-slate-600">
              Une erreur 429 ou un délai expiré provient souvent d’un modèle à quota dépassé, d’une API désactivée ou d’un timeout trop court en 4G.
            </p>
            <ul className="mt-3 space-y-2 text-sm text-slate-700 list-disc pl-4">
              <li>Activez « Firebase AI Logic » dans Firebase Console pour votre projet BATIGPT.</li>
              <li>Utilisez le modèle gratuit actif <code className="font-mono text-xs">gemini-3.1-flash-lite</code> si vous rencontrez un quota 429.</li>
              <li>Vérifiez que AndroidManifest.xml contient bien INTERNET et ACCESS_NETWORK_STATE.</li>
              <li>Augmentez RequestOptions(timeout = 60.seconds) pour éviter l’expiration sur réseau mobile.</li>
            </ul>
          </article>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-blue-600 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">
              03. Configuration Kotlin sécurisée (zéro clé API secrète dans l’APK)
            </h2>
          </div>
          <p className="mb-3 text-sm leading-relaxed text-slate-600">
            Avec Firebase AI Logic, aucune clé API Gemini secrète n’est stockée dans le code Android : l’accès passe par{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
              google-services.json
            </code>{' '}
            et App Check. Ne mettez jamais de chaîne « AIza... » ou de secret en dur dans Kotlin.
          </p>
          <pre className="overflow-x-auto rounded-xl bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
            <code>{KOTLIN_FIREBASE_SNIPPET}</code>
          </pre>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-8 px-4 py-6 sm:px-6 lg:py-8">
      <section className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Diagnostic de connexion BATIGPT
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-slate-600">
            Vérifie en direct la liaison entre BATIGPT, le serveur sécurisé Gemini, Firebase Firestore et le délai de
            réponse réel.
          </p>
        </div>

        <button
          type="button"
          onClick={runLiveTest}
          disabled={testing}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-4 w-4 ${testing ? 'animate-spin' : ''}`} />
          <span>{testing ? 'Test en cours...' : 'Tester la connexion BATIGPT'}</span>
        </button>
      </section>

      {fetchError && (
        <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 text-red-600 shrink-0" />
          <div>
            <p className="font-semibold">Échec du test réseau</p>
            <p className="mt-1 text-red-800">{fetchError}</p>
          </div>
        </div>
      )}

      {result && (
        <section
          className={`rounded-2xl border p-5 ${
            result.ok ? 'border-emerald-200 bg-emerald-50/70' : 'border-red-200 bg-red-50/70'
          }`}
        >
          <div className="flex items-start gap-3">
            {result.ok ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="mt-0.5 h-5 w-5 text-red-700 shrink-0" />
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-base font-semibold text-slate-900">
                {result.ok ? 'Connexion Gemini BATIGPT fonctionnelle' : 'Connexion Gemini impossible'}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
                <span>Assistant : {result.assistant || 'BATIGPT'}</span>
                {result.model && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Modèle : {result.model}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Timeout serveur : {Math.round(result.timeoutMs / 1000)} s</span>
                {typeof result.latencyMs === 'number' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Latence : {result.latencyMs} ms</span>
                  </>
                )}
              </div>
              {result.ok && result.reply && (
                <p className="text-sm text-emerald-900">
                  Réponse reçue de BATIGPT : <span className="font-mono font-medium">{result.reply}</span>
                </p>
              )}
              {!result.ok && (
                <div className="space-y-1 text-sm text-red-900">
                  <p>{result.message}</p>
                  {result.detail && <p className="font-mono text-xs text-red-800 break-all">{result.detail}</p>}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {firebaseResult && (
        <section
          className={`rounded-2xl border p-5 ${
            firebaseResult.ok ? 'border-emerald-200 bg-emerald-50/70' : 'border-red-200 bg-red-50/70'
          }`}
        >
          <div className="flex items-start gap-3">
            <Database
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                firebaseResult.ok ? 'text-emerald-700' : 'text-red-700'
              }`}
            />
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-base font-semibold text-slate-900">
                {firebaseResult.ok ? 'Connexion Firebase Firestore opérationnelle' : 'Problème Firebase Firestore'}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
                <span>Projet : {firebaseResult.projectId}</span>
                <span aria-hidden="true">·</span>
                <span>Latence : {firebaseResult.latencyMs} ms</span>
                <span aria-hidden="true">·</span>
                <span>Session : {firebaseResult.userSignedIn ? 'Connectée' : 'Mode local'}</span>
              </div>
              <p className={`text-sm ${firebaseResult.ok ? 'text-emerald-900' : 'text-red-900'}`}>
                {firebaseResult.message}
              </p>
              {firebaseResult.detail && (
                <p className="font-mono text-xs text-red-800 break-all">{firebaseResult.detail}</p>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Architecture sécurisée</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Tous les appels IA passent par la route serveur <code className="font-mono text-xs">/api/chat</code>.
            Aucune clé secrète n’est présente dans le navigateur ou le code Android.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Quotas gratuits &amp; reprise</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Le serveur utilise <code className="font-mono text-xs">gemini-3.1-flash-lite</code> avec délai étendu
            (60 s côté client) et bascule automatique si un quota 429 ou un ralentissement survient.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Réponses JSON protégées</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Le client vérifie systématiquement les réponses avant de lire le JSON pour éviter toute erreur{' '}
            <code className="font-mono text-xs">Unexpected token &apos;&lt;&apos;</code>.
          </p>
        </div>
      </section>
    </div>
  );
};
