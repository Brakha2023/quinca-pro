-- ============================================================
-- OUVRIR UN ÉTABLISSEMENT DEPUIS L'APPLICATION
-- ------------------------------------------------------------
-- Le superadministrateur crée une filiale ou une maison mère depuis l'écran
-- Paramètres → Établissements. Jusqu'ici un établissement naissait à la main
-- dans le SQL Editor, et il fallait penser à lui ouvrir un dépôt et une
-- caisse : sans eux, son point de vente refusait de s'ouvrir.
--
-- `creer_etablissement()` fait les trois d'un seul geste — l'établissement,
-- son dépôt principal, sa caisse principale, les mêmes que `seed.sql` a donnés
-- aux quatre premiers — et tout échoue si l'un échoue. Les déclencheurs déjà
-- en place font le reste :
--   * `trg_filiales_creer_parametres` (20261025000000) lui pose sa fiche
--     d'identité, reprise de son nom et de ses coordonnées ;
--   * `trg_filiales_acces_directeurs` (20260916100000) l'ajoute au périmètre
--     de chaque directeur, superadministrateur compris.
-- Les familles d'articles ne sont pas semées : l'import du catalogue crée
-- celles qu'il rencontre.
--
-- Au passage, l'écriture directe dans `filiales` se resserre. La politique de
-- 20260916000000 l'ouvrait à tout compte de direction ; elle est désormais
-- réservée au superadministrateur — celui qui ouvre les établissements est
-- celui qui crée les comptes. Aucun écran n'écrivait cette table : rien ne
-- change pour les postes. Le SQL Editor, lui, n'a pas de session et passe
-- comme avant.
--
-- À appliquer avant de déployer les postes qui proposent l'écran. Sans elle,
-- l'écran le dit (« pas encore installée sur le serveur ») et rien ne casse.
-- Rejouable : la coller deux fois dans le SQL Editor ne casse rien.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Créer un établissement
-- ------------------------------------------------------------
-- Appelée par le poste (`supabase.rpc('creer_etablissement', …)`), en ligne.
-- Les règles du code et des doublons sont celles du poste
-- (`apps/desktop/src/core/parametres/creationEtablissement.ts`) : on les dit
-- là-bas avant l'envoi, ici pour qu'un poste trafiqué ne les contourne pas —
-- et parce qu'un poste ne connaît que les établissements ouverts.
create or replace function public.creer_etablissement(
  p_type        text,
  p_code        text,
  p_nom         text,
  p_ville       text,
  p_adresse     text,
  p_telephone   text,
  p_responsable text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_type  text := upper(trim(coalesce(p_type, '')));
  v_code  text := upper(trim(coalesce(p_code, '')));
  v_nom   text := trim(coalesce(p_nom, ''));
  v_autre text;
  v_id    uuid;
begin
  if not public.est_superadmin() then
    raise exception 'Seul le superadministrateur crée des établissements.';
  end if;

  if v_type not in ('FILIALE', 'MAISON_MERE') then
    raise exception 'Type d''établissement inconnu : « % ».', coalesce(p_type, '');
  end if;
  if v_code !~ '^[A-Z0-9]{2,6}$' then
    raise exception 'Le code fait 2 à 6 lettres ou chiffres, sans espace ni accent.';
  end if;
  if length(v_nom) < 2 then
    raise exception 'Le nom est obligatoire.';
  end if;

  -- Parmi tous les établissements, fermés compris : un code ne ressert pas,
  -- et deux établissements du même nom se confondraient dans chaque liste.
  select nom into v_autre from public.filiales where upper(code) = v_code limit 1;
  if found then
    raise exception 'Le code « % » est déjà pris par « % ».', v_code, v_autre;
  end if;
  select nom into v_autre from public.filiales where lower(trim(nom)) = lower(v_nom) limit 1;
  if found then
    raise exception 'Un établissement s''appelle déjà « % ».', v_autre;
  end if;

  begin
    insert into public.filiales (code, nom, type, ville, adresse, telephone, responsable)
    values (
      v_code, v_nom, v_type,
      nullif(trim(coalesce(p_ville, '')), ''),
      nullif(trim(coalesce(p_adresse, '')), ''),
      nullif(trim(coalesce(p_telephone, '')), ''),
      nullif(trim(coalesce(p_responsable, '')), '')
    )
    returning id into v_id;
  exception when unique_violation then
    -- Deux superadministrateurs, le même code, la même seconde.
    raise exception 'Le code « % » vient d''être pris : choisissez-en un autre.', v_code;
  end;

  -- De quoi ouvrir le comptoir dès la première connexion.
  insert into public.depots (code, nom, filiale_id) values ('DEP-01', 'Dépôt principal', v_id);
  insert into public.caisses (code, nom, filiale_id) values ('C01', 'Caisse principale', v_id);

  return v_id;
end $$;

comment on function public.creer_etablissement(text, text, text, text, text, text, text) is
  'Crée un établissement avec son dépôt principal et sa caisse principale. Réservée au superadministrateur. Voir la migration 20261227100000.';

-- Supabase accorde par défaut l'exécution des fonctions de `public` aux rôles
-- `anon` et `authenticated` : on la retire à tous, puis on la rend aux seuls
-- comptes connectés. La fonction vérifie de toute façon qui l'appelle.
revoke all on function public.creer_etablissement(text, text, text, text, text, text, text) from public;
revoke all on function public.creer_etablissement(text, text, text, text, text, text, text) from anon;
grant execute on function public.creer_etablissement(text, text, text, text, text, text, text) to authenticated;

-- ------------------------------------------------------------
-- 2. Qui écrit dans `filiales`
-- ------------------------------------------------------------
-- La lecture reste ouverte à tout compte connecté (`filiales_select`) : le
-- transfert entre filiales doit pouvoir nommer sa destination.
drop policy if exists filiales_write on public.filiales;
create policy filiales_write on public.filiales for all to authenticated
  using (public.est_superadmin()) with check (public.est_superadmin());

-- PostgREST garde en cache la liste des fonctions : sans ce signal, l'appel du
-- poste répondrait « fonction introuvable » jusqu'au prochain rechargement.
notify pgrst, 'reload schema';
