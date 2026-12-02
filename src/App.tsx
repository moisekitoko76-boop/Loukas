import React, {useEffect, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {AlertCircle, ArrowUp, Cloud, LogIn, RotateCcw} from 'lucide-react';
import {AccountView} from './components/AccountView';
import {DiagnosticPanel} from './components/DiagnosticPanel';
import {MarkdownText} from './components/MarkdownText';
import {SponsorsView} from './components/SponsorsView';
import {fetchApiJson} from './lib/api';
import {
  clearUserMessagesInFirestore,
  createSponsorInFirestore,
  deleteSponsorInFirestore,
  saveChatMessageToFirestore,
  signInWithGoogle,
  signOutFromFirebase,
  subscribeToAuthState,
  subscribeToSponsors,
  subscribeToUserMessages,
  toggleSponsorActiveInFirestore,
  type CreateSponsorInput,
} from './lib/firebase';
import type {ChatMessage, SponsorItem} from './types/chat';

type AppView = 'chat' | 'sponsors' | 'account' | 'diagnostic' | 'firebase';

const STORAGE_KEY = 'batigpt_messages_v1';
const LEGACY_USAGE_STORAGE_KEY = 'batigpt_usage_v1';
const COUNTRY_STORAGE_KEY = 'batigpt_country_v1';
const BATIGPT_LOGO_URL = '/assets/aistudio/BATIGPT___Votre_assistant_IA_1a12c3f5.png';
const CLIENT_TIMEOUT_MS = 95_000;
const ADMIN_OWNER_EMAIL = 'moisekitoko76@gmail.com';

const COUNTRY_OPTIONS = [
  {value: '', label: 'Pays non précisé (BATIGPT demandera)'},
  {value: 'Algérie', label: 'Algérie'},
  {value: 'Belgique', label: 'Belgique'},
  {value: 'Bénin', label: 'Bénin'},
  {value: 'Burkina Faso', label: 'Burkina Faso'},
  {value: 'Cameroun', label: 'Cameroun'},
  {value: 'Canada', label: 'Canada'},
  {value: 'Côte d’Ivoire', label: 'Côte d’Ivoire'},
  {value: 'États-Unis', label: 'États-Unis'},
  {value: 'France', label: 'France'},
  {value: 'Gabon', label: 'Gabon'},
  {value: 'Guinée', label: 'Guinée'},
  {value: 'Haïti', label: 'Haïti'},
  {value: 'Luxembourg', label: 'Luxembourg'},
  {value: 'Madagascar', label: 'Madagascar'},
  {value: 'Mali', label: 'Mali'},
  {value: 'Maroc', label: 'Maroc'},
  {value: 'Niger', label: 'Niger'},
  {value: 'RD Congo', label: 'RD Congo'},
  {value: 'République du Congo', label: 'République du Congo'},
  {value: 'Sénégal', label: 'Sénégal'},
  {value: 'Suisse', label: 'Suisse'},
  {value: 'Togo', label: 'Togo'},
  {value: 'Tunisie', label: 'Tunisie'},
  {value: 'Autre pays (préciser dans la question)', label: 'Autre pays (à préciser)'},
];

const QUICK_PROMPTS = [
  'Calculer un escalier droit pour 2,80 m de hauteur (distinguer contremarches et girons)',
  'Combien de sacs de ciment de 35 kg pour une dalle de 15 m² sur 12 cm ?',
  'Quelle section de câble choisir pour un four de 3500 W sur 18 mètres ?',
  'Différence entre parpaing creux B40 et brique monomur pour une maison ?',
  'Comment calculer la pente d’une évacuation PVC en 100 mm ?',
];

function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
}

function loadLocalMessages(): ChatMessage[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as ChatMessage[];
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read error
  }
  return [];
}

function formatFirebaseNotice(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/Quota exceeded/i.test(raw)) {
    return 'Quota gratuit Firebase Firestore atteint pour aujourd’hui (réinitialisation demain). Vos échanges restent sauvegardés localement.';
  }
  if (/popup-closed-by-user/i.test(raw)) {
    return 'Connexion Google annulée.';
  }
  if (/popup-blocked/i.test(raw)) {
    return 'La fenêtre de connexion Google a été bloquée par le navigateur. Autorisez les fenêtres contextuelles pour vous connecter.';
  }
  if (/unauthorized-domain/i.test(raw)) {
    return 'Ce domaine web n’est pas encore autorisé dans Firebase Authentication (Authorized domains). BATIGPT reste utilisable gratuitement en mode local.';
  }
  if (/Missing or insufficient permissions/i.test(raw)) {
    return 'Action refusée par les règles de sécurité Firebase. Vérifiez que votre compte Google est connecté et vérifié.';
  }
  return 'Synchronisation Firebase temporairement indisponible. Vos données restent conservées localement.';
}

export default function App() {
  const [view, setView] = useState<AppView>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadLocalMessages());
  const [input, setInput] = useState('');
  const [country, setCountry] = useState<string>(() => {
    try {
      return localStorage.getItem(COUNTRY_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [needsSessionRefresh, setNeedsSessionRefresh] = useState(false);
  const [serverBanner, setServerBanner] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [sponsorBusy, setSponsorBusy] = useState(false);
  const [firebaseNotice, setFirebaseNotice] = useState<string | null>(null);
  const [sponsors, setSponsors] = useState<SponsorItem[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingLocalMessagesRef = useRef<Map<string, ChatMessage>>(new Map());

  const isAdminUser = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_OWNER_EMAIL,
  );
  const activeSponsors = sponsors.filter((s) => s.active);

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_USAGE_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchApiJson<{ok?: boolean; server?: string}>('/api/health', {method: 'GET'})
      .then(({parsed}) => {
        if (!active) {
          return;
        }
        if (!parsed.data) {
          if (parsed.htmlKind === 'auth_cookie_check') {
            setNeedsSessionRefresh(true);
            setServerBanner(
              parsed.parseError ??
                'Session Preview expirée. Touchez « Actualiser Preview » pour rétablir la liaison.',
            );
          } else if (parsed.parseError) {
            setServerBanner(parsed.parseError);
          }
        } else {
          setServerBanner(null);
        }
      })
      .catch(() => {
        if (active) {
          setServerBanner(
            'Liaison serveur BATIGPT momentanément indisponible. Vérifiez votre connexion ou actualisez Preview.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToAuthState((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setMessages(loadLocalMessages());
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady) {
      return;
    }
    const unsubscribeSponsors = subscribeToSponsors(
      isAdminUser,
      (items) => {
        setSponsors(items);
      },
      () => {
        // Keep sponsors optional without interrupting chat if Firestore is temporarily unreachable
      },
    );
    return () => unsubscribeSponsors();
  }, [authReady, isAdminUser]);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      return;
    }

    const unsubscribeMessages = subscribeToUserMessages(
      user.uid,
      (cloudMessages) => {
        setFirebaseNotice(null);
        const cloudIds = new Set(cloudMessages.map((m) => m.id));
        for (const id of cloudIds) {
          pendingLocalMessagesRef.current.delete(id);
        }
        setMessages((prev) => {
          if (cloudMessages.length === 0 && prev.length > 0) {
            return prev;
          }
          const pendingExtras = Array.from(pendingLocalMessagesRef.current.values()).filter(
            (m) => !cloudIds.has(m.id),
          );
          const errorExtras = prev.filter(
            (m) => m.error && !cloudIds.has(m.id) && !pendingLocalMessagesRef.current.has(m.id),
          );
          if (pendingExtras.length === 0 && errorExtras.length === 0) {
            return cloudMessages;
          }
          return [...cloudMessages, ...pendingExtras, ...errorExtras];
        });
      },
      (err) => {
        setFirebaseNotice(formatFirebaseNotice(err));
      },
    );

    return () => {
      unsubscribeMessages();
    };
  }, [authReady, user]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-30)));
    } catch {
      // Ignore storage quota errors
    }
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(COUNTRY_STORAGE_KEY, country);
    } catch {
      // Ignore storage quota errors
    }
  }, [country]);

  useEffect(() => {
    if (view === 'chat') {
      bottomRef.current?.scrollIntoView({behavior: 'smooth'});
    }
  }, [messages, isLoading, view]);

  const persistMessageIfAuthenticated = async (msg: ChatMessage) => {
    if (!user || !user.emailVerified) {
      return;
    }
    pendingLocalMessagesRef.current.set(msg.id, msg);
    try {
      await saveChatMessageToFirestore(user.uid, msg);
      pendingLocalMessagesRef.current.delete(msg.id);
    } catch (err) {
      setFirebaseNotice(formatFirebaseNotice(err));
    }
  };

  const handleSignIn = async () => {
    if (authBusy) {
      return;
    }
    setAuthBusy(true);
    setFirebaseNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setFirebaseNotice(formatFirebaseNotice(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (authBusy) {
      return;
    }
    setAuthBusy(true);
    setFirebaseNotice(null);
    try {
      await signOutFromFirebase();
    } catch (err) {
      setFirebaseNotice(formatFirebaseNotice(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCreateSponsor = async (sponsorInput: CreateSponsorInput) => {
    setSponsorBusy(true);
    setFirebaseNotice(null);
    try {
      await createSponsorInFirestore(sponsorInput);
    } catch (err) {
      setFirebaseNotice(formatFirebaseNotice(err));
      throw err;
    } finally {
      setSponsorBusy(false);
    }
  };

  const handleToggleSponsorActive = async (sponsorId: string, active: boolean) => {
    setSponsorBusy(true);
    setFirebaseNotice(null);
    try {
      await toggleSponsorActiveInFirestore(sponsorId, active);
    } catch (err) {
      setFirebaseNotice(formatFirebaseNotice(err));
    } finally {
      setSponsorBusy(false);
    }
  };

  const handleDeleteSponsor = async (sponsorId: string) => {
    setSponsorBusy(true);
    setFirebaseNotice(null);
    try {
      await deleteSponsorInFirestore(sponsorId);
    } catch (err) {
      setFirebaseNotice(formatFirebaseNotice(err));
    } finally {
      setSponsorBusy(false);
    }
  };

  const sendQuestion = async (rawQuestion: string, isRetry = false) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || isLoading) {
      return;
    }

    setLastFailedQuestion(null);
    setNeedsSessionRefresh(false);
    setServerBanner(null);

    const cleanedMessages = isRetry
      ? messages.filter((m, idx) => !(idx === messages.length - 1 && m.error))
      : messages;

    const alreadyHasSameTrailingUserMsg =
      isRetry &&
      cleanedMessages.length > 0 &&
      cleanedMessages[cleanedMessages.length - 1]?.role === 'user' &&
      cleanedMessages[cleanedMessages.length - 1]?.text === trimmed;

    const userMessage: ChatMessage = {
      id: createId(),
      role: 'user',
      text: trimmed,
      timestamp: formatTime(new Date()),
    };

    const nextHistory = alreadyHasSameTrailingUserMsg
      ? cleanedMessages.filter((m) => !m.error)
      : [...cleanedMessages.filter((m) => !m.error), userMessage];

    if (alreadyHasSameTrailingUserMsg) {
      setMessages(cleanedMessages);
    } else {
      pendingLocalMessagesRef.current.set(userMessage.id, userMessage);
      setMessages([...cleanedMessages, userMessage]);
      void persistMessageIfAuthenticated(userMessage);
    }

    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    setIsLoading(true);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

    try {
      const {response, parsed} = await fetchApiJson<{
        answer?: string;
        assistant?: string;
        latencyMs?: number;
        error?: string;
        code?: string;
      }>('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          question: trimmed,
          country: country.trim() || undefined,
          messages: nextHistory.map((m) => ({role: m.role, text: m.text})),
        }),
        signal: controller.signal,
      });

      if (!parsed.data) {
        if (parsed.htmlKind === 'auth_cookie_check') {
          setNeedsSessionRefresh(true);
        }
        throw new Error(parsed.parseError ?? `Réponse invalide du serveur (${response.status}).`);
      }

      const data = parsed.data;

      if (!response.ok || !data.answer) {
        throw new Error(data.error || `Erreur serveur (${response.status})`);
      }

      const assistantMessage: ChatMessage = {
        id: createId(),
        role: 'model',
        text: data.answer,
        timestamp: formatTime(new Date()),
        assistant: data.assistant ?? 'BATIGPT',
        latencyMs: data.latencyMs,
      };
      pendingLocalMessagesRef.current.set(assistantMessage.id, assistantMessage);
      setMessages((prev) => [...prev, assistantMessage]);
      void persistMessageIfAuthenticated(assistantMessage);
    } catch (err) {
      let errorText: string;
      if (err instanceof DOMException && err.name === 'AbortError') {
        errorText =
          'Connexion impossible – Le délai de réponse a expiré (60 s). Vérifiez votre réseau et réessayez.';
      } else if (err instanceof TypeError) {
        setNeedsSessionRefresh(true);
        errorText =
          'Erreur réseau ou session Preview expirée : impossible de joindre le serveur BATIGPT. Vérifiez votre connexion ou actualisez la page Preview.';
      } else if (err instanceof Error) {
        errorText = err.message;
      } else {
        errorText = 'Connexion impossible avec BATIGPT.';
      }

      setLastFailedQuestion(trimmed);
      const errorMessage: ChatMessage = {
        id: createId(),
        role: 'model',
        text: errorText,
        timestamp: formatTime(new Date()),
        assistant: 'BATIGPT',
        error: true,
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      clearTimeout(timer);
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const handleNewChat = () => {
    pendingLocalMessagesRef.current.clear();
    setMessages([]);
    setLastFailedQuestion(null);
    setView('chat');
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
    if (user && user.emailVerified) {
      void clearUserMessagesInFirestore(user.uid).catch((err) => {
        setFirebaseNotice(formatFirebaseNotice(err));
      });
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
  };

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
          <button
            type="button"
            onClick={() => setView('chat')}
            aria-label="Accueil BATIGPT"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            <img
              src={BATIGPT_LOGO_URL}
              alt="Logo BATIGPT"
              width={36}
              height={36}
              className="h-9 w-9 rounded-xl object-cover ring-1 ring-slate-200 shrink-0"
            />
            <span>BATIGPT</span>
          </button>

          <nav className="flex items-center gap-4 overflow-x-auto text-sm font-medium sm:gap-6">
            <button
              type="button"
              onClick={() => setView('chat')}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'chat'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Discussion
            </button>
            <button
              type="button"
              onClick={() => setView('sponsors')}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'sponsors'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Sponsors
            </button>
            <button
              type="button"
              onClick={() => setView('account')}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'account'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Mon compte
            </button>
            <button
              type="button"
              onClick={() => setView('diagnostic')}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'diagnostic'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Diagnostic
            </button>
            <button
              type="button"
              onClick={() => setView('firebase')}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'firebase'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Guide Firebase
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {authReady && !user && (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                <span className="hidden md:inline">Se connecter</span>
              </button>
            )}

            {authReady && user && (
              <button
                type="button"
                onClick={() => setView('account')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Cloud className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span className="hidden md:inline max-w-[120px] truncate">Compte</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleNewChat}
              className="hidden min-h-[40px] items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 sm:inline-flex whitespace-nowrap shrink-0"
            >
              Nouvelle question
            </button>
          </div>
        </div>
      </header>

      {firebaseNotice && view === 'chat' && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <span>{firebaseNotice}</span>
            <button
              type="button"
              onClick={() => setFirebaseNotice(null)}
              className="font-semibold underline hover:no-underline shrink-0"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {serverBanner && view === 'chat' && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-900">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <span>{serverBanner}</span>
            <div className="flex items-center gap-3 shrink-0">
              {needsSessionRefresh && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="rounded-lg bg-red-700 px-2.5 py-1 font-semibold text-white hover:bg-red-800"
                >
                  Actualiser Preview
                </button>
              )}
              <button
                type="button"
                onClick={() => setServerBanner(null)}
                className="font-semibold underline hover:no-underline"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {view === 'sponsors' ? (
        <main className="flex-1">
          <SponsorsView
            sponsors={sponsors}
            isAdminUser={isAdminUser}
            busy={sponsorBusy}
            notice={firebaseNotice}
            onCreateSponsor={handleCreateSponsor}
            onToggleSponsorActive={handleToggleSponsorActive}
            onDeleteSponsor={handleDeleteSponsor}
            onGoToChat={() => setView('chat')}
          />
        </main>
      ) : view === 'account' ? (
        <main className="flex-1">
          <AccountView
            authReady={authReady}
            user={user}
            isAdminUser={isAdminUser}
            busy={authBusy}
            notice={firebaseNotice}
            onSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
            onGoToSponsors={() => setView('sponsors')}
            onGoToChat={() => setView('chat')}
          />
        </main>
      ) : view === 'diagnostic' || view === 'firebase' ? (
        <main className="flex-1">
          <DiagnosticPanel mode={view} />
        </main>
      ) : (
        <div className="mx-auto flex w-full max-w-7xl flex-1 lg:grid lg:grid-cols-[290px_1fr]">
          <aside className="hidden border-r border-slate-200 bg-white p-6 lg:block">
            <div className="space-y-6">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Exemples chantier</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Touchez une question pour interroger directement BATIGPT via le serveur sécurisé.
                </p>
              </div>

              <div className="space-y-2">
                {QUICK_PROMPTS.map((prompt, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => void sendQuestion(prompt)}
                    disabled={isLoading}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left text-xs leading-relaxed text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-slate-900 disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              <div className="space-y-2 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>BATIGPT</span>
                  <span className="font-semibold text-emerald-700">100 % gratuit</span>
                </div>
                {activeSponsors.length > 0 && (
                  <p className="text-xs leading-relaxed text-slate-500">
                    Soutenu par : {activeSponsors.map((s) => s.name).join(', ')}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setView('sponsors')}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  Espace Sponsors &amp; Partenaires
                </button>
              </div>

              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Effacer la discussion</span>
                </button>
              )}
            </div>
          </aside>

          <main className="flex flex-1 flex-col">
            <div className="flex-1 px-4 py-5 sm:px-8 sm:py-8">
              <div className="mx-auto w-full max-w-3xl space-y-5">
                {messages.length === 0 ? (
                  <section className="space-y-6 py-4 sm:py-10">
                    <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
                      <img
                        src={BATIGPT_LOGO_URL}
                        alt="BATIGPT — Votre assistant IA dans le bâtiment"
                        width={176}
                        height={176}
                        className="h-36 w-36 rounded-2xl object-cover shadow-md ring-1 ring-slate-200 sm:h-44 sm:w-44 shrink-0"
                      />
                      <div className="space-y-2.5">
                        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                          Posez votre question à BATIGPT
                        </h1>
                        <p className="max-w-xl text-[15px] leading-relaxed text-slate-600">
                          Calculs de béton, escaliers, électricité, plomberie ou conseils techniques : accès 100 %
                          gratuit et illimité pour tous les chantiers.
                        </p>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 lg:hidden">
                      {QUICK_PROMPTS.map((prompt, index) => (
                        <button
                          key={index}
                          type="button"
                          onClick={() => void sendQuestion(prompt)}
                          disabled={isLoading}
                          className="min-h-[52px] rounded-2xl border border-slate-200 bg-white p-4 text-left text-sm leading-snug text-slate-800 transition-colors active:bg-slate-100 disabled:opacity-50"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </section>
                ) : (
                  <div className="space-y-5">
                    {messages.map((msg) => (
                      <article
                        key={msg.id}
                        className={`rounded-2xl p-4 sm:p-5 ${
                          msg.role === 'user'
                            ? 'ml-auto max-w-[88%] bg-slate-900 text-white sm:max-w-[78%]'
                            : msg.error
                              ? 'border border-red-200 bg-red-50 text-red-900'
                              : 'border border-slate-200 bg-white text-slate-900'
                        }`}
                      >
                        {msg.role === 'model' && !msg.error && (
                          <div className="mb-2 text-xs font-semibold tracking-wide text-blue-700">
                            {msg.assistant || 'BATIGPT'}
                          </div>
                        )}

                        {msg.role === 'user' ? (
                          <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{msg.text}</p>
                        ) : msg.error ? (
                          <div className="space-y-3">
                            <div className="flex items-start gap-2.5">
                              <AlertCircle className="mt-0.5 h-5 w-5 text-red-600 shrink-0" />
                              <p className="text-sm leading-relaxed">{msg.text}</p>
                            </div>
                            {(lastFailedQuestion || needsSessionRefresh) && (
                              <div className="flex flex-wrap items-center gap-2">
                                {lastFailedQuestion && (
                                  <button
                                    type="button"
                                    onClick={() => void sendQuestion(lastFailedQuestion, true)}
                                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-800"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>Réessayer l’envoi</span>
                                  </button>
                                )}
                                {needsSessionRefresh && (
                                  <button
                                    type="button"
                                    onClick={() => window.location.reload()}
                                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-red-900 transition-colors hover:bg-red-100"
                                  >
                                    <span>Actualiser Preview</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <MarkdownText content={msg.text} />
                        )}

                        <div
                          className={`mt-2.5 flex flex-wrap items-center gap-2 text-xs tabular-nums ${
                            msg.role === 'user' ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          <span>{msg.role === 'user' ? 'Vous' : msg.assistant || 'BATIGPT'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{msg.timestamp}</span>
                          {typeof msg.latencyMs === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{(msg.latencyMs / 1000).toFixed(1)} s</span>
                            </>
                          )}
                        </div>
                      </article>
                    ))}

                    {isLoading && (
                      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                        <p className="text-sm font-medium text-slate-700">
                          BATIGPT analyse votre question et prépare la réponse...
                        </p>
                      </div>
                    )}
                  </div>
                )}
                <div ref={bottomRef} />
              </div>
            </div>

            <div className="sticky bottom-0 z-20 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur-md sm:px-6">
              <div className="mx-auto max-w-3xl space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
                  <span>BATIGPT · Accès gratuit illimité</span>
                  <div className="flex items-center gap-3">
                    <label htmlFor="batigpt-country" className="sr-only">
                      Pays du chantier
                    </label>
                    <select
                      id="batigpt-country"
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      disabled={isLoading}
                      className="min-h-[32px] max-w-[210px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none"
                    >
                      {COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value || 'unspecified'} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setView('sponsors')}
                      className="font-medium text-blue-700 hover:underline whitespace-nowrap"
                    >
                      Sponsors
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSubmit} className="flex items-end gap-2.5">
                  <label htmlFor="batigpt-question" className="sr-only">
                    Votre question pour BATIGPT
                  </label>
                  <textarea
                    id="batigpt-question"
                    ref={textareaRef}
                    rows={1}
                    value={input}
                    onChange={handleTextareaChange}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void sendQuestion(input);
                      }
                    }}
                    placeholder="Posez votre question (ex. dosage béton, norme électrique)..."
                    disabled={isLoading}
                    className="min-h-[44px] max-h-[140px] flex-1 resize-none rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-[15px] text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={isLoading || input.trim().length === 0}
                    aria-label="Envoyer la question"
                    className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 shrink-0"
                  >
                    <ArrowUp className="h-5 w-5" />
                  </button>
                </form>
              </div>
            </div>
          </main>
        </div>
      )}
    </div>
  );
}
