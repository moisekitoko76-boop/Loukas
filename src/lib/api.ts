export type HtmlInterceptionKind = 'warmup' | 'auth_cookie_check' | 'spa_fallback' | 'unknown_html';

export interface SafeJsonResult<T> {
  data: T | null;
  rawText: string;
  isHtml: boolean;
  htmlKind?: HtmlInterceptionKind;
  parseError?: string;
}

function detectHtmlInterceptionKind(rawText: string, responseUrl: string): HtmlInterceptionKind {
  if (/Starting Server\.\.\.|warmup\.html/i.test(rawText)) {
    return 'warmup';
  }
  if (
    responseUrl.includes('/__cookie_check.html') ||
    responseUrl.includes('applet-auth-bridge') ||
    /AUTH_FLOW_TEST_COOKIE_NAME|Action required to load your app|__SECURE-aistudio_auth/i.test(rawText)
  ) {
    return 'auth_cookie_check';
  }
  if (/id=["']root["']|BATIGPT — Assistant Bâtiment|\/@vite\/client/i.test(rawText)) {
    return 'spa_fallback';
  }
  return 'unknown_html';
}

export async function safeParseJsonResponse<T>(response: Response): Promise<SafeJsonResult<T>> {
  const rawText = await response.text();
  const trimmed = rawText.trim();
  const contentType = response.headers.get('content-type') ?? '';
  const looksLikeHtml =
    trimmed.startsWith('<') ||
    /text\/html/i.test(contentType);

  if (!trimmed) {
    return {
      data: null,
      rawText,
      isHtml: looksLikeHtml,
      parseError: `Réponse vide du serveur (HTTP ${response.status}).`,
    };
  }

  if (looksLikeHtml) {
    const htmlKind = detectHtmlInterceptionKind(trimmed, response.url ?? '');
    let parseError: string;

    if (htmlKind === 'warmup') {
      parseError = `Le serveur BATIGPT est en cours de démarrage (HTTP ${response.status}). Patientez quelques secondes puis réessayez.`;
    } else if (htmlKind === 'auth_cookie_check') {
      parseError = `La session Preview a expiré ou les cookies de sécurité sont bloqués sur ce navigateur (HTTP ${response.status}). Touchez « Actualiser Preview » pour rétablir la connexion.`;
    } else if (htmlKind === 'spa_fallback') {
      parseError = `La requête API a reçu la page HTML de l’application au lieu du serveur JSON (HTTP ${response.status}). Vérifiez que le serveur BATIGPT est démarré et accessible.`;
    } else {
      parseError = `Le serveur a renvoyé une page HTML au lieu de données JSON (HTTP ${response.status}). Vérifiez que le serveur BATIGPT est démarré et accessible.`;
    }

    return {
      data: null,
      rawText,
      isHtml: true,
      htmlKind,
      parseError,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      data: parsed,
      rawText,
      isHtml: false,
    };
  } catch (err) {
    return {
      data: null,
      rawText,
      isHtml: false,
      parseError:
        err instanceof Error
          ? `Réponse JSON invalide (HTTP ${response.status}) : ${err.message}`
          : `Réponse serveur illisible (HTTP ${response.status}).`,
    };
  }
}

function waitWithSignal(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

export async function fetchApiJson<T>(
  url: string,
  init: RequestInit & {maxWarmupRetries?: number} = {},
): Promise<{response: Response; parsed: SafeJsonResult<T>}> {
  const {maxWarmupRetries = 3, ...fetchInit} = init;
  const retryDelays = [1500, 2500, 3500];

  for (let attempt = 0; attempt <= maxWarmupRetries; attempt++) {
    const response = await fetch(url, {
      ...fetchInit,
      credentials: 'include',
      cache: 'no-store',
      redirect: 'follow',
    });

    const parsed = await safeParseJsonResponse<T>(response);
    if (parsed.htmlKind === 'warmup' && attempt < maxWarmupRetries) {
      await waitWithSignal(retryDelays[attempt] ?? 3000, fetchInit.signal);
      continue;
    }

    return {response, parsed};
  }

  throw new Error('Le serveur BATIGPT est en cours de démarrage. Réessayez dans quelques secondes.');
}
