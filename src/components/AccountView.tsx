import React from 'react';
import type {User} from 'firebase/auth';
import {ArrowRight, CheckCircle2, LogIn, LogOut, ShieldCheck, User as UserIcon} from 'lucide-react';

interface AccountViewProps {
  authReady: boolean;
  user: User | null;
  isAdminUser: boolean;
  busy: boolean;
  notice: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onGoToSponsors: () => void;
  onGoToChat: () => void;
}

export const AccountView: React.FC<AccountViewProps> = ({
  authReady,
  user,
  isAdminUser,
  busy,
  notice,
  onSignIn,
  onSignOut,
  onGoToSponsors,
  onGoToChat,
}) => {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-8 px-4 py-6 sm:px-6 lg:py-10">
      <section className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-wide text-blue-700">
            BATIGPT · Espace utilisateur
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Mon compte BATIGPT
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-slate-600">
            Connectez votre compte Google pour sauvegarder vos discussions sur tous vos appareils. BATIGPT est
            entièrement gratuit et illimité pour tous les utilisateurs.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToSponsors}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <span>Espace Sponsors</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>

      {notice && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {notice}
        </div>
      )}

      {!authReady ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-sm text-slate-600">Vérification de votre session BATIGPT en cours...</p>
        </section>
      ) : !user ? (
        <section className="grid gap-6 md:grid-cols-2">
          <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center gap-2.5 text-slate-900">
              <UserIcon className="h-5 w-5 text-blue-600 shrink-0" />
              <h2 className="text-base font-semibold">Connexion à votre espace BATIGPT</h2>
            </div>
            <p className="text-sm leading-relaxed text-slate-600">
              Vous utilisez actuellement BATIGPT en mode local sur cet appareil. Connectez-vous gratuitement avec
              Google pour retrouver vos discussions sur tous vos téléphones et ordinateurs.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
            >
              <LogIn className="h-4 w-4" />
              <span>{busy ? 'Connexion...' : 'Se connecter avec Google'}</span>
            </button>
          </article>

          <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs text-slate-500">Accès utilisateur</p>
                <h2 className="text-lg font-bold text-slate-900">100 % gratuit et illimité</h2>
              </div>
              <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
            </div>
            <p className="text-sm leading-relaxed text-slate-600">
              Toutes les fonctionnalités (calculs de chantier, adaptation par pays, exemples, diagnostic et guide
              Firebase) sont accessibles gratuitement sans aucune limite ni carte bancaire.
            </p>
            <button
              type="button"
              onClick={onGoToChat}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <span>Retourner à la discussion</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </article>
        </section>
      ) : (
        <div className="space-y-6">
          <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Compte Google connecté</span>
                <span aria-hidden="true">·</span>
                <span>{user.emailVerified ? 'Email vérifié' : 'Email non vérifié'}</span>
                {isAdminUser && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-blue-700">Propriétaire BATIGPT</span>
                  </>
                )}
              </div>
              <h2 className="truncate text-lg font-bold text-slate-900">
                {user.displayName || user.email || 'Utilisateur BATIGPT'}
              </h2>
              {user.email && <p className="truncate text-sm text-slate-600">{user.email}</p>}
            </div>

            <button
              type="button"
              onClick={onSignOut}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-4 w-4" />
              <span>Se déconnecter</span>
            </button>
          </section>

          <section className="grid gap-6 md:grid-cols-2">
            <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs text-slate-500">Accès BATIGPT</p>
                  <h3 className="text-xl font-bold text-slate-900">Gratuit et illimité</h3>
                </div>
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
              </div>
              <p className="text-sm leading-relaxed text-slate-600">
                Vous bénéficiez d’un accès illimité à toutes les fonctions de BATIGPT : calculs techniques, conseils
                adaptés à votre pays, diagnostic Gemini en direct et synchronisation cloud Firebase.
              </p>
              <p className="text-xs text-slate-500">
                Aucun abonnement et aucun moyen de paiement ne sont demandés.
              </p>
            </article>

            <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs text-slate-500">Sauvegarde cloud</p>
                  <h3 className="text-xl font-bold text-slate-900">Historique synchronisé</h3>
                </div>
                <ShieldCheck className="h-5 w-5 text-blue-600 shrink-0" />
              </div>
              <p className="text-sm leading-relaxed text-slate-600">
                Vos échanges BATIGPT sont enregistrés de manière sécurisée dans votre espace personnel Firebase
                Firestore.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onGoToChat}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                >
                  <span>Retourner à la discussion BATIGPT</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                {isAdminUser && (
                  <button
                    type="button"
                    onClick={onGoToSponsors}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <span>Gérer les sponsors</span>
                  </button>
                )}
              </div>
            </article>
          </section>
        </div>
      )}
    </div>
  );
};
