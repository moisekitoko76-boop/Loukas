# Security Specification — BATIGPT Firestore

## 1. Data Invariants
- BATIGPT est 100 % gratuit pour tous les utilisateurs : aucune collection d'abonnement payant ni aucune donnée bancaire n'est stockée dans Firestore.
- Chaque message de discussion (`/users/{userId}/messages/{messageId}`) appartient exclusivement à l'utilisateur authentifié et vérifié (`request.auth.uid == userId` et `request.auth.token.email_verified == true`).
- La collection `/sponsors/{sponsorId}` stocke uniquement des fiches informatives sur les sponsors soutenant BATIGPT (aucune donnée de carte bancaire ou paiement automatique).
- Lecture sur `/sponsors/{sponsorId}` : tout utilisateur peut lire (`get`/`list`) uniquement les sponsors actifs (`active == true`). L'administrateur vérifié (`moisekitoko76@gmail.com` ou `/admins/{uid}`) peut lire tous les sponsors (actifs et masqués).
- Écriture (`create`, `update`, `delete`) sur `/sponsors/{sponsorId}` : réservée exclusivement à l'administrateur vérifié (`isAdmin()`), avec validation stricte des champs (`name`, `tagline`, `category`, `websiteUrl` en `https://` optionnel, `active`, `displayOrder`).
- Tous les horodatages (`createdAt`, `updatedAt`) sont strictement validés contre `request.time`.

## 2. Dirty Dozen Payloads (expected PERMISSION_DENIED)
1. Création non authentifiée d'un message ou d'un sponsor (`request.auth == null`).
2. Création d'un message avec `email_verified == false`.
3. Création, modification ou suppression d'un document dans `/sponsors/{sponsorId}` par un utilisateur non administrateur.
4. Lecture (`get` ou `list`) d'un sponsor inactif (`active == false`) par un utilisateur non administrateur.
5. Requête `list` sur `/sponsors` sans filtre `where('active', '==', true)` par un utilisateur non administrateur.
6. Création ou mise à jour d'un sponsor avec une URL non sécurisée (`http://` ou `javascript:`) dans `websiteUrl`.
7. Création ou mise à jour avec un champ fantôme non autorisé (`isAdmin: true`, `priceUsd: 5`, `cardLast4: '4242'`).
8. Création d'un message avec `userId` différent de `request.auth.uid`.
9. Création d'un message avec `text` vide ou dépassant 20 000 caractères.
10. Falsification de `createdAt` ou `updatedAt` (`!= request.time`).
11. Lecture (`get` ou `list`) des messages d'un autre utilisateur.
12. Requête `list` sur `/users/{uid}/messages` sans filtre `where('userId', '==', request.auth.uid)` ou modification (`update`) d'un message existant.
