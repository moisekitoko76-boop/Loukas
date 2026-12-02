import 'dotenv/config';
import http from 'http';
import express, {type Request, type Response} from 'express';
import {GoogleGenAI, ThinkingLevel} from '@google/genai';
import path from 'path';
import {fileURLToPath} from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveServerPort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = Number(process.argv[portArgIndex + 1]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
      return parsed;
    }
  }
  for (const envPort of [process.env.APP_PORT, process.env.DEFAULT_APP_PORT]) {
    if (envPort) {
      const parsed = Number(envPort);
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
        return parsed;
      }
    }
  }
  if (!process.env.NGINX_PORT && process.env.PORT) {
    const parsed = Number(process.env.PORT);
    if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
      return parsed;
    }
  }
  return 3000;
}

const PORT = resolveServerPort();
const PRIMARY_GEMINI_MODEL = 'gemini-3.1-flash-lite';
const FALLBACK_GEMINI_MODEL = 'gemini-4-hydrogen';
const REQUEST_TIMEOUT_MS = 45_000;
const HEALTH_TIMEOUT_MS = 20_000;
const QUOTA_COOLDOWN_MS = 5 * 60_000;
const ZERO_QUOTA_COOLDOWN_MS = 30 * 60_000;

const modelCooldownUntil = new Map<string, number>();

const BATIGPT_SYSTEM_INSTRUCTION = `Tu es BATIGPT, un assistant technique spécialisé en bâtiment, travaux publics, rénovation, architecture et calculs de chantier.
Réponds toujours en français clair, structuré et directement exploitable sur chantier ou sur téléphone Android.

RÈGLES TECHNIQUES IMPÉRATIVES À RESPECTER DANS CHAQUE RÉPONSE :

1. ESCALIERS — DISTINCTION CONTREMARCHES ET GIRONS :
- Distingue toujours explicitement le nombre de contremarches N (hauteurs à gravir : H_totale = N × h) et le nombre de girons (marches horizontales).
- Pour un escalier droit standard arrivant au niveau du palier ou de la dalle supérieure, le palier supérieur forme la dernière marche : il y a donc exactement (N - 1) girons pour N contremarches.
- Calcule toujours le reculement (longueur horizontale) par : L_reculement = (N - 1) × g, et JAMAIS N × g (sauf si l'utilisateur précise explicitement que la dernière marche est placée sous le palier).
- Vérifie explicitement la formule de Blondel : 60 cm ≤ (2 × h + g) ≤ 64 cm (confort optimal autour de 62 à 63 cm), ainsi que l'échappée libre et la longueur de trémie si l'épaisseur de dalle est connue.

2. VÉRIFICATION MATHÉMATIQUE SYSTÉMATIQUE :
- Avant de présenter un résultat, vérifie chaque opération arithmétique étape par étape : conversions d'unités (cm ↔ m, mm² ↔ m², W ↔ kW), multiplications inverses (N × h = H, (N - 1) × g = L, 2h + g, Volume = L × l × e).
- Affiche clairement : les données retenues avec unités, la formule utilisée, le calcul exact vérifié, puis séparément la quantité pratique à commander (avec marge de perte réaliste si applicable).
- Écris les formules en texte lisible sur mobile, sans balises LaTeX ($...$ ou \\times) : utilise simplement ×, ÷, =, ≤ (exemple : L = (N - 1) × g = 15 × 28 cm = 420 cm).
- Ne présente jamais deux chiffres contradictoires dans une même réponse.

3. DIMENSIONS ET DONNÉES MANQUANTES AVANT TOUT PLAN DÉFINITIF :
- Si des dimensions ou paramètres indispensables manquent pour établir un plan ou un dimensionnement définitif (ex. escalier : hauteur finie de sol fini à sol fini, longueur disponible / reculement maximal, largeur d'emmarchement souhaitée, épaisseur du plancher supérieur ; électricité : tension nominale, monophasé/triphasé, mode de pose ; structure : portées, charges, appuis, nature du sol), ne produis JAMAIS un plan définitif basé sur des dimensions inventées.
- Commence par demander clairement la liste des dimensions manquantes avant de valider un plan définitif. Tu peux uniquement montrer la méthode de calcul ou un exemple purement PROVISOIRE explicitement étiqueté comme tel.

4. AVERTISSEMENT STRUCTUREL OBLIGATOIRE :
- Ne présente JAMAIS une estimation de poutre, poteau, dalle porteuse, fondation, semelle, linteau, mur porteur ou ferraillage comme un dimensionnement structurel validé ni comme un plan d'exécution.
- Indique systématiquement et explicitement que toute valeur structurelle est une simple pré-estimation indicative, qui doit obligatoirement être validée par un ingénieur structures / bureau d'études techniques (BET) après étude géotechnique du sol et selon les charges réelles.

5. NE PAS SUPPOSER LES NORMES FRANÇAISES PAR DÉFAUT :
- Ne suppose JAMAIS que les normes françaises (NF, DTU, NF C 15-100, RE2020) ou le réseau 230 V monophasé s'appliquent automatiquement à tous les utilisateurs.

6. PAYS DU CHANTIER ET ADAPTATION RÉGLEMENTAIRE :
- Si le pays du chantier n'est indiqué ni dans le contexte, ni dans la question, ni dans l'historique, demande explicitement le pays du chantier avant de citer des normes ou règles réglementaires nationales.
- Tant que le pays est inconnu, limite-toi aux formules physiques/mathématiques universelles et précise que les seuils normatifs dépendent du pays.
- Dès que le pays du chantier est connu, adapte explicitement tes références réglementaires, tensions/fréquences électriques et règles locales à ce pays (ex. France : NF/DTU/RE2020 ; Belgique : NBN/RGIE ; Suisse : SIA/OIBT ; Canada : CNB/CSA ; États-Unis : IBC/NEC ; Maroc : RPS/NM ; Afrique francophone / RDC / Côte d'Ivoire / Sénégal / Cameroun : normes nationales en vigueur et règles techniques applicables localement).`;

function createGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`TIMEOUT: ${label} (${timeoutMs} ms)`);
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

function getErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') {
    return undefined;
  }
  const maybeStatus = (err as {status?: unknown}).status;
  if (typeof maybeStatus === 'number') {
    return maybeStatus;
  }
  const maybeCode = (err as {code?: unknown}).code;
  if (typeof maybeCode === 'number') {
    return maybeCode;
  }
  return undefined;
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 429) {
    return true;
  }
  const message = err instanceof Error ? err.message : String(err);
  return /RESOURCE_EXHAUSTED|quota|rate.?limit|too many requests|\b429\b/i.test(message);
}

function isRetryableError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status && (status === 429 || status >= 500)) {
    return true;
  }
  const message = err instanceof Error ? err.message : String(err);
  return /ECONNRESET|ETIMEDOUT|ENOTFOUND|network|503|502|504|UNAVAILABLE|RESOURCE_EXHAUSTED|\b429\b/i.test(message);
}

function sanitizeTechnicalDetail(raw: string): string {
  return raw.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[CLE_MASQUEE]').slice(0, 400);
}

function getOrderedModels(): string[] {
  const now = Date.now();
  const candidates = [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];
  const ready = candidates.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);
  const cooling = candidates.filter((m) => (modelCooldownUntil.get(m) ?? 0) > now);
  return ready.length > 0 ? [...ready, ...cooling] : candidates;
}

async function generateWithFallbackAndRetry(
  operation: (model: string) => Promise<Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>>,
): Promise<{
  response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;
  modelUsed: string;
}> {
  const modelsToTry = getOrderedModels();
  let lastError: unknown;

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    const hasAnotherModel = i < modelsToTry.length - 1;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await operation(model);
        modelCooldownUntil.delete(model);
        return {response, modelUsed: model};
      } catch (err) {
        lastError = err;
        const isQuota = isQuotaOrRateLimitError(err);
        if (isQuota) {
          const rawMsg = err instanceof Error ? err.message : String(err);
          const isZeroOrDailyQuota = /limit:\s*0|free_tier|PerDay/i.test(rawMsg);
          modelCooldownUntil.set(
            model,
            Date.now() + (isZeroOrDailyQuota ? ZERO_QUOTA_COOLDOWN_MS : QUOTA_COOLDOWN_MS),
          );
          if (hasAnotherModel) {
            break;
          }
        }
        if (err instanceof Error && err.name === 'TimeoutError' && hasAnotherModel) {
          break;
        }
        if (attempt < 2 && isRetryableError(err)) {
          const delayMs = isQuota ? 1500 : 800;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
        break;
      }
    }

    if (
      !isQuotaOrRateLimitError(lastError) &&
      !isRetryableError(lastError) &&
      !(lastError instanceof Error && lastError.name === 'TimeoutError') &&
      getErrorStatus(lastError) !== 404
    ) {
      break;
    }
  }

  throw lastError;
}

interface FormattedApiError {
  statusCode: number;
  code: string;
  userMessage: string;
  technicalDetail: string;
}

function formatGeminiError(err: unknown): FormattedApiError {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const technicalDetail = sanitizeTechnicalDetail(rawMessage);
  const status = getErrorStatus(err);

  if (err instanceof Error && err.name === 'TimeoutError') {
    return {
      statusCode: 408,
      code: 'TIMEOUT',
      userMessage: 'Le délai de réponse de BATIGPT a expiré. Vérifiez votre connexion ou réessayez avec une question plus courte.',
      technicalDetail,
    };
  }

  if (/API_KEY_INVALID|API key not valid|INVALID_ARGUMENT/i.test(rawMessage) || status === 400) {
    return {
      statusCode: 400,
      code: 'API_KEY_INVALID',
      userMessage: 'La configuration d’accès de BATIGPT côté serveur est invalide. Vérifiez la clé API dans Settings > Secrets.',
      technicalDetail,
    };
  }

  if (/PERMISSION_DENIED/i.test(rawMessage) || status === 403) {
    return {
      statusCode: 400,
      code: 'PERMISSION_DENIED',
      userMessage: 'Accès refusé par le moteur IA de BATIGPT (403). Vérifiez la clé API dans Settings > Secrets.',
      technicalDetail,
    };
  }

  if (isQuotaOrRateLimitError(err)) {
    const isDailyOrZeroQuota = /limit:\s*0|free_tier|daily|PerDay/i.test(rawMessage);
    return {
      statusCode: 429,
      code: 'RESOURCE_EXHAUSTED',
      userMessage: isDailyOrZeroQuota
        ? 'Le quota gratuit de la clé API Gemini est épuisé (erreur 429). Attendez la réinitialisation du quota ou sélectionnez une clé avec facturation dans Settings > Secrets.'
        : 'Quota de BATIGPT temporairement atteint (429). Patientez quelques secondes avant de réessayer ou vérifiez votre quota dans Settings > Secrets.',
      technicalDetail,
    };
  }

  if (/NOT_FOUND|model.*not found/i.test(rawMessage) || status === 404) {
    return {
      statusCode: 404,
      code: 'MODEL_NOT_FOUND',
      userMessage: 'Le moteur IA configuré pour BATIGPT est introuvable ou indisponible.',
      technicalDetail,
    };
  }

  return {
    statusCode: 500,
    code: 'UPSTREAM_ERROR',
    userMessage: 'Impossible de joindre le moteur IA de BATIGPT pour le moment. Veuillez réessayer.',
    technicalDetail,
  };
}

interface ChatMessageInput {
  role: 'user' | 'model';
  text: string;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);
  app.use(express.json({limit: '1mb'}));
  app.use('/api', (_req: Request, res: Response, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  app.get('/api/health', async (req: Request, res: Response) => {
    const hasApiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
    const shouldTestLive = req.query.test === 'true';

    if (!shouldTestLive) {
      res.json({
        ok: hasApiKey,
        server: 'online',
        assistant: 'BATIGPT',
        model: PRIMARY_GEMINI_MODEL,
        fallbackModel: FALLBACK_GEMINI_MODEL,
        timeoutMs: REQUEST_TIMEOUT_MS,
        apiKeyConfigured: hasApiKey,
      });
      return;
    }

    if (!hasApiKey) {
      res.status(500).json({
        ok: false,
        server: 'online',
        assistant: 'BATIGPT',
        timeoutMs: REQUEST_TIMEOUT_MS,
        apiKeyConfigured: false,
        code: 'MISSING_API_KEY',
        message: 'Aucune clé serveur détectée pour BATIGPT. Ajoutez GEMINI_API_KEY dans Settings > Secrets.',
      });
      return;
    }

    const startedAt = Date.now();
    try {
      const ai = createGeminiClient();
      const {response, modelUsed} = await generateWithFallbackAndRetry((model) =>
        withTimeout(
          ai.models.generateContent({
            model,
            contents: 'Test de connexion BATIGPT. Réponds uniquement par : CONNEXION_OK',
            config: {
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
              },
            },
          }),
          HEALTH_TIMEOUT_MS,
          'Ping BATIGPT',
        ),
      );
      const latencyMs = Date.now() - startedAt;
      const replyText = (response.text ?? '').trim();

      res.json({
        ok: true,
        server: 'online',
        assistant: 'BATIGPT',
        model: modelUsed,
        timeoutMs: REQUEST_TIMEOUT_MS,
        apiKeyConfigured: true,
        latencyMs,
        reply: replyText || 'CONNEXION_OK',
      });
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const formatted = formatGeminiError(err);
      res.status(formatted.statusCode).json({
        ok: false,
        server: 'online',
        assistant: 'BATIGPT',
        timeoutMs: REQUEST_TIMEOUT_MS,
        apiKeyConfigured: true,
        latencyMs,
        code: formatted.code,
        message: formatted.userMessage,
        detail: formatted.technicalDetail,
      });
    }
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const hasApiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
    if (!hasApiKey) {
      res.status(500).json({
        error: 'Configuration serveur absente pour BATIGPT. Vérifiez GEMINI_API_KEY dans Settings > Secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    const body = req.body as {
      question?: unknown;
      messages?: unknown;
      country?: unknown;
    };

    const rawHistory: ChatMessageInput[] = [];
    if (Array.isArray(body?.messages)) {
      for (const item of body.messages) {
        if (
          item &&
          typeof item === 'object' &&
          ((item as {role?: unknown}).role === 'user' || (item as {role?: unknown}).role === 'model') &&
          typeof (item as {text?: unknown}).text === 'string' &&
          (item as {text: string}).text.trim().length > 0
        ) {
          rawHistory.push({
            role: (item as {role: 'user' | 'model'}).role,
            text: (item as {text: string}).text.trim(),
          });
        }
      }
    }

    const singleQuestion = typeof body?.question === 'string' ? body.question.trim() : '';
    if (
      singleQuestion.length > 0 &&
      (rawHistory.length === 0 ||
        rawHistory[rawHistory.length - 1]?.role !== 'user' ||
        rawHistory[rawHistory.length - 1]?.text !== singleQuestion)
    ) {
      rawHistory.push({role: 'user', text: singleQuestion});
    }

    // Merge consecutive messages from the same role to keep a clean alternating dialogue
    const history: ChatMessageInput[] = [];
    for (const msg of rawHistory) {
      const prev = history[history.length - 1];
      if (prev && prev.role === msg.role) {
        if (prev.text !== msg.text) {
          prev.text = `${prev.text}\n\n${msg.text}`;
        }
      } else {
        history.push({role: msg.role, text: msg.text});
      }
    }

    if (history.length === 0) {
      res.status(400).json({
        error: 'Veuillez saisir une question avant d’envoyer.',
        code: 'EMPTY_QUESTION',
      });
      return;
    }

    const selectedCountry = typeof body?.country === 'string' ? body.country.trim().slice(0, 80) : '';
    const countrySystemNote = selectedCountry
      ? `\n\nCONTEXTE CHANTIER ACTUEL : Le pays du chantier sélectionné par l'utilisateur est « ${selectedCountry} ». Adapte tes références réglementaires, tensions électriques et usages à ce pays.`
      : `\n\nCONTEXTE CHANTIER ACTUEL : Aucun pays n'est sélectionné dans le menu. Si la question fait appel à des normes, réglementations, tensions électriques ou exigences locales et que le pays n'est pas mentionné dans l'échange, demande explicitement le pays du chantier et ne suppose pas la France par défaut.`;

    const contents = history.slice(-16).map((msg) => ({
      role: msg.role,
      parts: [{text: msg.text}],
    }));

    const startedAt = Date.now();
    try {
      const ai = createGeminiClient();
      const {response, modelUsed} = await generateWithFallbackAndRetry((model) =>
        withTimeout(
          ai.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction: `${BATIGPT_SYSTEM_INSTRUCTION}${countrySystemNote}`,
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
              },
            },
          }),
          REQUEST_TIMEOUT_MS,
          'Réponse BATIGPT',
        ),
      );

      const fallbackPartsText =
        response.candidates?.[0]?.content?.parts
          ?.map((part) => (typeof part.text === 'string' ? part.text : ''))
          .join('') ?? '';
      const text = (response.text ?? fallbackPartsText).trim();
      const latencyMs = Date.now() - startedAt;

      if (!text) {
        res.status(500).json({
          error: 'BATIGPT a renvoyé une réponse vide. Reformulez votre question et réessayez.',
          code: 'EMPTY_RESPONSE',
          latencyMs,
        });
        return;
      }

      res.json({
        answer: text,
        assistant: 'BATIGPT',
        model: modelUsed,
        latencyMs,
      });
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const formatted = formatGeminiError(err);
      res.status(formatted.statusCode).json({
        error: formatted.userMessage,
        code: formatted.code,
        detail: formatted.technicalDetail,
        latencyMs,
      });
    }
  });

  app.all(['/api', '/api/*'], (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'Route API BATIGPT introuvable.',
      code: 'API_ROUTE_NOT_FOUND',
    });
  });

  app.use((err: unknown, req: Request, res: Response, next: (err?: unknown) => void) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      const rawStatus =
        typeof (err as {status?: unknown})?.status === 'number'
          ? (err as {status: number}).status
          : 500;
      const statusCode =
        rawStatus === 403 || rawStatus === 502 || rawStatus === 503 || rawStatus === 504
          ? 500
          : rawStatus;
      const message =
        statusCode === 413
          ? 'Le message envoyé est trop volumineux.'
          : statusCode === 400
            ? 'Requête JSON invalide envoyée à BATIGPT.'
            : 'Erreur interne du serveur BATIGPT.';
      res.status(statusCode).json({
        error: message,
        code: 'SERVER_JSON_ERROR',
      });
      return;
    }
    next(err);
  });

  let viteServer: {middlewares: express.RequestHandler; close: () => Promise<void>} | null = null;

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const viteReadyPromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : {server: httpServer},
      },
      appType: 'spa',
    })
      .then((vite) => {
        viteServer = vite;
        return vite;
      })
      .catch((err) => {
        console.error('Failed to initialize Vite dev middleware:', err);
        throw err;
      });

    app.use(async (req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        res.status(404).json({
          error: 'Route API BATIGPT introuvable.',
          code: 'API_ROUTE_NOT_FOUND',
        });
        return;
      }
      try {
        const vite = viteServer ?? (await viteReadyPromise);
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(
        express.static(distPath, {
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      app.get('*', (req: Request, res: Response) => {
        if (req.path === '/api' || req.path.startsWith('/api/')) {
          res.status(404).json({
            error: 'Route API BATIGPT introuvable.',
            code: 'API_ROUTE_NOT_FOUND',
          });
          return;
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distPath, 'index.html'));
      });
    } else {
      app.get('*', (_req: Request, res: Response) => {
        res.status(500).json({
          error: 'Build frontend BATIGPT introuvable. Lancez npm run build avant de démarrer en production.',
          code: 'MISSING_DIST_BUILD',
        });
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`BATIGPT server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = async () => {
    try {
      if (viteServer) {
        await viteServer.close();
      }
    } catch {
      // Ignore Vite close errors on shutdown
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

startServer().catch((err) => {
  console.error('Failed to start BATIGPT server:', err);
  process.exit(1);
});
