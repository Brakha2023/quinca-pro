-- ============================================================
-- MODIFIER, FERMER ET ROUVRIR UN ÉTABLISSEMENT DEPUIS L'APPLICATION
-- ------------------------------------------------------------
-- La suite de 20261227100000. Le superadministrateur ouvre un établissement
-- depuis l'écran Paramètres → Établissements ; il le modifie, le ferme et le
-- rouvre désormais du même endroit. Trois fonctions, réservées à lui seul,
-- appelées en ligne comme `creer_etablissement` : chacune vérifie ce que le
-- poste ne peut pas voir, et réussit ou échoue en entier.
--
-- Modifier : le nom, le type et les coordonnées. **Pas le code** : il entre
-- dans celui des rôles propres à l'établissement (`role_…_ABJ`), un code
-- changé les laisserait parler d'un établissement qui n'existe plus. La fiche
-- d'identité (`parametres_filiale`, ce qui s'imprime en tête des pièces) suit
-- le nom et les coordonnées, sauf ce qu'« Entreprise & filiales » y a réglé
-- à part — et sauf la raison sociale, qui engage la société.
--
-- Fermer : `est_active` passe à faux, rien n'est effacé. Le déclencheur
-- `trg_filiales_acces_directeurs` (20260916100000) retire l'établissement du
-- périmètre des directeurs : ses ventes, son stock et ses caisses quittent les
-- postes, et reviennent si on le rouvre. Deux choses l'empêchent, parce
-- qu'elles casseraient en silence :
--   * un compte actif qui y travaille — il se connecterait à un établissement
--     que personne d'autre ne voit plus ;
--   * un transfert en route, de stock ou d'espèces, depuis ou vers lui —
--     personne ne pourrait plus le réceptionner.
-- Et l'on ne ferme pas le dernier établissement ouvert.
--
-- Rouvrir : `est_active` repasse à vrai, les directeurs le retrouvent. Ses
-- comptes désactivés le restent : on les réactive un par un, en connaissance
-- de cause.
--
-- Pour que l'écran montre les établissements fermés, et qu'un rôle ou un
-- transfert continue de nommer le sien, le flux de synchronisation envoie
-- désormais tout l'annuaire, fermés compris (`supabase/sync-streams.yaml`) :
-- à redéployer dans le tableau de bord PowerSync avec cette migration. Les
-- listes de choix du poste écartaient déjà les fermés.
--
-- À appliquer après 20261227100000, avant de déployer les postes qui
-- proposent ces gestes. Sans elle, l'écran le dit (« pas encore installée sur
-- le serveur ») et rien ne casse. Rejouable.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Modifier un établissement
-- ------------------------------------------------------------
-- Les règles du nom sont celles de la création, et celles du poste
-- (`apps/desktop/src/core/parametres/gestionEtablissement.ts`).
create or replace function public.modifier_etablissement(
  p_id          uuid,
  p_type        text,
  p_nom         text,
  p_ville       text,
  p_adresse     text,
  p_telephone   text,
  p_responsable text
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_type        text := upper(trim(coalesce(p_type, '')));
  v_nom         text := trim(coalesce(p_nom, ''));
  v_ville       text := nullif(trim(coalesce(p_ville, '')), '');
  v_adresse     text := nullif(trim(coalesce(p_adresse, '')), '');
  v_telephone   text := nullif(trim(coalesce(p_telephone, '')), '');
  v_responsable text := nullif(trim(coalesce(p_responsable, '')), '');
  v_avant       public.filiales%rowtype;
  v_autre       text;
begin
  if not public.est_superadmin() then
    raise exception 'Seul le superadministrateur modifie les établissements.';
  end if;

  select * into v_avant from public.filiales where id = p_id for update;
  if not found then
    raise exception 'Établissement introuvable.';
  end if;
  if not v_avant.est_active then
    raise exception 'L''établissement « % » est fermé : rouvrez-le avant de le modifier.', v_avant.nom;
  end if;

  if v_type not in ('FILIALE', 'MAISON_MERE') then
    raise exception 'Type d''établissement inconnu : « % ».', coalesce(p_type, '');
  end if;
  if length(v_nom) < 2 then
    raise exception 'Le nom est obligatoire.';
  end if;
  -- Parmi tous les autres, fermés compris ; le sien, à la casse près, se garde.
  select nom into v_autre from public.filiales
  where id <> p_id and lower(trim(nom)) = lower(v_nom) limit 1;
  if found then
    raise exception 'Un établissement s''appelle déjà « % ».', v_autre;
  end if;

  update public.filiales
  set type = v_type, nom = v_nom, ville = v_ville, adresse = v_adresse,
      telephone = v_telephone, responsable = v_responsable
  where id = p_id;

  -- La fiche d'identité suit ce qu'elle tenait encore de l'établissement :
  -- une valeur égale à l'ancienne n'a jamais été réglée à part. Le blanc vaut
  -- le vide des deux côtés, l'écran d'identité enregistrant l'un ou l'autre.
  update public.parametres_filiale p
  set nom_commercial      = n.nom_commercial,
      adresse             = n.adresse,
      ville               = n.ville,
      telephone_principal = n.telephone_principal
  from (
    select q.id,
      case when trim(q.nom_commercial) = trim(v_avant.nom) then v_nom else q.nom_commercial end as nom_commercial,
      case when nullif(trim(coalesce(q.adresse, '')), '') is not distinct from nullif(trim(coalesce(v_avant.adresse, '')), '')
           then v_adresse else q.adresse end as adresse,
      case when nullif(trim(coalesce(q.ville, '')), '') is not distinct from nullif(trim(coalesce(v_avant.ville, '')), '')
           then v_ville else q.ville end as ville,
      case when nullif(trim(coalesce(q.telephone_principal, '')), '') is not distinct from nullif(trim(coalesce(v_avant.telephone, '')), '')
           then v_telephone else q.telephone_principal end as telephone_principal
    from public.parametres_filiale q
    where q.filiale_id = p_id
  ) n
  where p.id = n.id
    -- Rien de changé, rien d'écrit : ni horodatage, ni ligne de journal.
    and (p.nom_commercial, p.adresse, p.ville, p.telephone_principal)
        is distinct from (n.nom_commercial, n.adresse, n.ville, n.telephone_principal);
end $$;

comment on function public.modifier_etablissement(uuid, text, text, text, text, text, text) is
  'Modifie le nom, le type et les coordonnées d''un établissement ouvert — pas son code. Réservée au superadministrateur. Voir la migration 20261227200000.';

-- ------------------------------------------------------------
-- 2. Fermer un établissement
-- ------------------------------------------------------------
-- Le poste montre les mêmes obstacles avant l'envoi, dans les mêmes mots
-- (`obstaclesFermeture`), à partir de ce qu'il a reçu ; le serveur les
-- vérifie de nouveau, sur tout.
create or replace function public.fermer_etablissement(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_filiale    public.filiales%rowtype;
  v_comptes    integer;
  v_noms       text;
  v_transferts integer;
begin
  if not public.est_superadmin() then
    raise exception 'Seul le superadministrateur ferme les établissements.';
  end if;

  select * into v_filiale from public.filiales where id = p_id for update;
  if not found then
    raise exception 'Établissement introuvable.';
  end if;
  if not v_filiale.est_active then
    raise exception 'L''établissement « % » est déjà fermé.', v_filiale.nom;
  end if;

  if not exists (select 1 from public.filiales where id <> p_id and est_active) then
    raise exception '« % » est le dernier établissement ouvert : il ne se ferme pas.', v_filiale.nom;
  end if;

  select count(*), string_agg(trim(coalesce(prenom, '') || ' ' || nom), ', ' order by nom, prenom)
  into v_comptes, v_noms
  from public.utilisateurs
  where filiale_id = p_id and est_actif;
  if v_comptes > 0 then
    raise exception '% compte(s) actif(s) travaillent encore à « % » (%) : rattachez-les à un autre établissement ou désactivez-les d''abord.',
      v_comptes, v_filiale.nom, v_noms;
  end if;

  select
    (select count(*) from public.transferts_stock
      where statut = 'EN_TRANSIT' and (filiale_source_id = p_id or filiale_destination_id = p_id))
  + (select count(*) from public.transferts_filiales
      where statut = 'EN_TRANSIT' and (filiale_source_id = p_id or filiale_destination_id = p_id))
  into v_transferts;
  if v_transferts > 0 then
    raise exception '% transfert(s) sont en route depuis ou vers « % » : réceptionnez-les ou annulez-les d''abord.',
      v_transferts, v_filiale.nom;
  end if;

  update public.filiales set est_active = false where id = p_id;
end $$;

comment on function public.fermer_etablissement(uuid) is
  'Ferme un établissement sans rien effacer. Refusée tant qu''un compte actif y travaille ou qu''un transfert est en route. Réservée au superadministrateur. Voir la migration 20261227200000.';

-- ------------------------------------------------------------
-- 3. Rouvrir un établissement
-- ------------------------------------------------------------
create or replace function public.rouvrir_etablissement(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_filiale public.filiales%rowtype;
begin
  if not public.est_superadmin() then
    raise exception 'Seul le superadministrateur rouvre les établissements.';
  end if;

  select * into v_filiale from public.filiales where id = p_id for update;
  if not found then
    raise exception 'Établissement introuvable.';
  end if;
  if v_filiale.est_active then
    raise exception 'L''établissement « % » est déjà ouvert.', v_filiale.nom;
  end if;

  update public.filiales set est_active = true where id = p_id;
end $$;

comment on function public.rouvrir_etablissement(uuid) is
  'Rouvre un établissement fermé ; ses comptes désactivés le restent. Réservée au superadministrateur. Voir la migration 20261227200000.';

-- ------------------------------------------------------------
-- 4. Qui les appelle
-- ------------------------------------------------------------
-- Supabase accorde par défaut l'exécution des fonctions de `public` aux rôles
-- `anon` et `authenticated` : on la retire à tous, puis on la rend aux seuls
-- comptes connectés. Chaque fonction vérifie de toute façon qui l'appelle.
revoke all on function public.modifier_etablissement(uuid, text, text, text, text, text, text) from public;
revoke all on function public.modifier_etablissement(uuid, text, text, text, text, text, text) from anon;
grant execute on function public.modifier_etablissement(uuid, text, text, text, text, text, text) to authenticated;

revoke all on function public.fermer_etablissement(uuid) from public;
revoke all on function public.fermer_etablissement(uuid) from anon;
grant execute on function public.fermer_etablissement(uuid) to authenticated;

revoke all on function public.rouvrir_etablissement(uuid) from public;
revoke all on function public.rouvrir_etablissement(uuid) from anon;
grant execute on function public.rouvrir_etablissement(uuid) to authenticated;

-- PostgREST garde en cache la liste des fonctions : sans ce signal, l'appel du
-- poste répondrait « fonction introuvable » jusqu'au prochain rechargement.
notify pgrst, 'reload schema';
