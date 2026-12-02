import React, {useState} from 'react';
import {
  ArrowRight,
  Building2,
  ExternalLink,
  Eye,
  EyeOff,
  Handshake,
  Plus,
  Trash2,
} from 'lucide-react';
import type {CreateSponsorInput} from '../lib/firebase';
import type {SponsorItem} from '../types/chat';

interface SponsorsViewProps {
  sponsors: SponsorItem[];
  isAdminUser: boolean;
  busy: boolean;
  notice: string | null;
  onCreateSponsor: (input: CreateSponsorInput) => Promise<void>;
  onToggleSponsorActive: (sponsorId: string, active: boolean) => Promise<void>;
  onDeleteSponsor: (sponsorId: string) => Promise<void>;
  onGoToChat: () => void;
}

const SPONSOR_CATEGORIES = [
  'Matériaux de construction',
  'Outillage & Équipement',
  'Électricité & Énergie',
  'Plomberie & Sanitaire',
  'Bureau d’études & Ingénierie',
  'Partenaire BTP',
];

export const SponsorsView: React.FC<SponsorsViewProps> = ({
  sponsors,
  isAdminUser,
  busy,
  notice,
  onCreateSponsor,
  onToggleSponsorActive,
  onDeleteSponsor,
  onGoToChat,
}) => {
  const [name, setName] = useState('');
  const [category, setCategory] = useState(SPONSOR_CATEGORIES[0]);
  const [tagline, setTagline] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const activeSponsors = sponsors.filter((s) => s.active);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const trimmedName = name.trim();
    const trimmedTagline = tagline.trim();
    const trimmedUrl = websiteUrl.trim();

    if (trimmedName.length < 2) {
      setFormError('Le nom du sponsor doit contenir au moins 2 caractères.');
      return;
    }
    if (trimmedTagline.length < 4) {
      setFormError('Ajoutez une courte présentation du sponsor (au moins 4 caractères).');
      return;
    }
    if (trimmedUrl.length > 0 && !/^https:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}.*$/.test(trimmedUrl)) {
      setFormError('Le site web doit commencer par https:// (ex. https://entreprise.com).');
      return;
    }

    try {
      await onCreateSponsor({
        name: trimmedName,
        category,
        tagline: trimmedTagline,
        websiteUrl: trimmedUrl || undefined,
        displayOrder: sponsors.length + 1,
        active: true,
      });
      setName('');
      setTagline('');
      setWebsiteUrl('');
      setFormSuccess('Sponsor ajouté et enregistré dans Firebase Firestore.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Impossible d’ajouter le sponsor.');
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 px-4 py-6 sm:px-6 lg:py-10">
      <section className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-wide text-blue-700">
            BATIGPT · Sponsors &amp; Partenaires
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            BATIGPT est 100 % gratuit pour tous
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-slate-600">
            Toutes les fonctions de BATIGPT sont accessibles gratuitement et sans limite de questions. Cet espace
            permet d’accueillir des sponsors du secteur du bâtiment pour financer le service à l’avenir, sans aucun
            abonnement ni paiement demandé aux utilisateurs.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToChat}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <span>Ouvrir la discussion</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>

      {notice && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {notice}
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2">
        <article className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-slate-900">
            <Handshake className="h-5 w-5 text-blue-600 shrink-0" />
            <h2 className="text-base font-semibold">Pourquoi des sponsors ?</h2>
          </div>
          <p className="text-sm leading-relaxed text-slate-600">
            Les partenaires (fournisseurs de matériaux, fabricants d’outillage, bureaux d’études ou acteurs de la
            construction) peuvent soutenir BATIGPT afin de couvrir les frais d’infrastructure IA tout en gardant
            l’outil gratuit sur téléphone et ordinateur.
          </p>
        </article>

        <article className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-slate-900">
            <Building2 className="h-5 w-5 text-emerald-700 shrink-0" />
            <h2 className="text-base font-semibold">Accès libre sans paiement</h2>
          </div>
          <p className="text-sm leading-relaxed text-slate-600">
            Aucun forfait payant, aucun quota bloquant et aucun paiement automatique ne sont présents dans BATIGPT. Vous
            posez vos questions librement à tout moment.
          </p>
        </article>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900">Sponsors officiels de BATIGPT</h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {activeSponsors.length} sponsor{activeSponsors.length > 1 ? 's' : ''} actif
            {activeSponsors.length > 1 ? 's' : ''}
          </span>
        </div>

        {activeSponsors.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center sm:p-8">
            <p className="text-base font-semibold text-slate-900">
              Aucun sponsor publié pour le moment
            </p>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
              L’emplacement est prêt dans Firebase Firestore : dès qu’un partenaire soutiendra BATIGPT, son nom, son
              domaine BTP et son lien apparaîtront ici en toute transparence.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {activeSponsors.map((sponsor) => (
              <article
                key={sponsor.id}
                className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
              >
                <div className="space-y-2">
                  <p className="text-xs font-semibold tracking-wide text-blue-700">
                    {sponsor.category}
                  </p>
                  <h3 className="text-lg font-bold text-slate-900">{sponsor.name}</h3>
                  <p className="text-sm leading-relaxed text-slate-600">{sponsor.tagline}</p>
                </div>

                {sponsor.websiteUrl && (
                  <a
                    href={sponsor.websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline"
                  >
                    <span>Visiter le site partenaire</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {isAdminUser && (
        <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6">
          <div className="space-y-1 border-b border-slate-100 pb-4">
            <p className="text-xs font-semibold text-blue-700">Administration BATIGPT</p>
            <h2 className="text-lg font-bold text-slate-900">Gérer les sponsors futurs</h2>
            <p className="text-sm text-slate-600">
              Ajoutez, masquez ou supprimez des sponsors enregistrés dans Firebase Firestore. Aucun paiement
              automatique n’est déclenché.
            </p>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="sponsor-name" className="block text-xs font-semibold text-slate-700">
                Nom du sponsor
              </label>
              <input
                id="sponsor-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                placeholder="Ex. Matériaux Horizon BTP"
                disabled={busy}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="sponsor-category" className="block text-xs font-semibold text-slate-700">
                Secteur / Catégorie
              </label>
              <select
                id="sponsor-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                disabled={busy}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              >
                {SPONSOR_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="sponsor-tagline" className="block text-xs font-semibold text-slate-700">
                Courte présentation
              </label>
              <input
                id="sponsor-tagline"
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                maxLength={220}
                placeholder="Ex. Fournisseur de ciment, aciers et matériaux certifiés pour vos chantiers."
                disabled={busy}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="sponsor-url" className="block text-xs font-semibold text-slate-700">
                Site web officiel (optionnel, doit commencer par https://)
              </label>
              <input
                id="sponsor-url"
                type="url"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                maxLength={300}
                placeholder="https://www.exemple-btp.com"
                disabled={busy}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            {formError && (
              <div className="sm:col-span-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900">
                {formError}
              </div>
            )}

            {formSuccess && (
              <div className="sm:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
                {formSuccess}
              </div>
            )}

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>{busy ? 'Enregistrement...' : 'Ajouter un sponsor'}</span>
              </button>
            </div>
          </form>

          {sponsors.length > 0 && (
            <div className="space-y-3 border-t border-slate-100 pt-5">
              <h3 className="text-sm font-semibold text-slate-900">
                Sponsors enregistrés ({sponsors.length})
              </h3>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {sponsors.map((sponsor) => (
                  <div
                    key={sponsor.id}
                    className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{sponsor.name}</span>
                        <span className="text-xs text-slate-500">· {sponsor.category}</span>
                        <span
                          className={`text-xs font-semibold ${
                            sponsor.active ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          · {sponsor.active ? 'Visible' : 'Masqué'}
                        </span>
                      </div>
                      <p className="truncate text-xs text-slate-600">{sponsor.tagline}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onToggleSponsorActive(sponsor.id, !sponsor.active)}
                        disabled={busy}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        {sponsor.active ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" />
                            <span>Masquer</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" />
                            <span>Activer</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void onDeleteSponsor(sponsor.id)}
                        disabled={busy}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Supprimer</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
