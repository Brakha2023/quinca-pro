-- ============================================================
-- COMPTES CRÉÉS DEPUIS L'APPLICATION, RÔLES PROPRES À UN ÉTABLISSEMENT
-- ------------------------------------------------------------
-- Deux demandes de la maison, une migration.
--
-- 1. Le superadministrateur crée les comptes depuis l'écran Paramètres →
--    Utilisateurs. Jusqu'ici un compte naissait dans le tableau de bord
--    Supabase (Authentication → Add user), et l'application ne faisait que lui
--    donner un rôle. Le poste ne détient que la clé publique (`anon`) : il ne
--    peut pas fabriquer un compte de connexion lui-même. C'est donc le serveur
--    qui le fait, par `creer_compte()`, et seulement pour un superadministrateur.
--
--    La fonction écrit dans `auth.users` comme le font déjà la migration
--    20260927000000 (le compte livré) et `supabase/outils/reinitialiser_essais.sql`
--    (les comptes d'essai) : la méthode a fait ses preuves sur cette base. Si une
--    version de Supabase change les colonnes d'`auth.users`, ce sont ces trois
--    endroits qu'il faudra reprendre ensemble.
--
-- 2. Un rôle peut appartenir à un établissement — la maison mère ou une
--    filiale. `roles.filiale_id` vide : le rôle sert dans toute la maison (les
--    cinq rôles livrés sont de ceux-là). Renseigné : le rôle n'est proposé, et
--    le serveur ne l'accepte, que pour un compte de cet établissement.
--
-- Au passage, une brèche se ferme. Le directeur général administre les comptes
-- (`parametres.utilisateurs`) sans définir les rôles : la migration
-- 20260927000000 le veut ainsi, « décider qui a le droit de quoi reste au
-- compte qui administre l'application ». Mais rien ne l'empêchait de se donner
-- le rôle superadministrateur, qui a tout. Ce rôle ne se donne et ne se retire
-- plus que par un superadministrateur.
--
-- À appliquer **avant** de déployer les postes qui l'attendent : un poste à
-- jour envoie `roles.filiale_id`, que l'ancien serveur refuserait — l'écriture
-- atterrirait dans `echecs_envoi`, et le bandeau de schéma le signalerait.
-- Rejouable : la coller deux fois dans le SQL Editor ne casse rien.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Le rôle peut appartenir à un établissement
-- ------------------------------------------------------------
alter table public.roles
  add column if not exists filiale_id uuid references public.filiales(id);

create index if not exists idx_roles_filiale on public.roles(filiale_id);

-- Un rôle qui voit toutes les filiales n'appartient à aucune : c'est la règle
-- des comptes (`utilisateurs_filiale_selon_profil`), portée aux rôles.
alter table public.roles drop constraint if exists roles_direction_sans_etablissement;
alter table public.roles add constraint roles_direction_sans_etablissement
  check (profil <> 'DIRECTEUR' or filiale_id is null);

-- Les rôles livrés servent partout : c'est ce qui permet de les livrer.
alter table public.roles drop constraint if exists roles_systeme_communs;
alter table public.roles add constraint roles_systeme_communs
  check (not est_systeme or filiale_id is null);

-- ------------------------------------------------------------
-- 2. Ce que le rôle impose au compte qui le porte
-- ------------------------------------------------------------
-- Reprend `utilisateurs_aligner_role` de 20260927000000 — la portée du rôle
-- recopiée sur la fiche, la filiale effacée pour la direction et exigée pour
-- les autres — et y ajoute deux règles. Le refus parle désormais
-- d'« établissement » : la maison mère en est un, et elle n'est pas une filiale.
create or replace function public.utilisateurs_aligner_role()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_nom           text;
  v_profil        text;
  v_actif         boolean;
  v_etablissement uuid;
begin
  -- Le rôle superadministrateur ne se donne et ne se retire que par un
  -- superadministrateur. Sans session (migration, console SQL), c'est
  -- l'administrateur de la base qui écrit : la règle ne s'applique pas à lui.
  if auth.uid() is not null and not public.est_superadmin() then
    if tg_op = 'INSERT' then
      if exists (select 1 from public.roles where id = new.role_id and est_superadmin) then
        raise exception 'Seul un superadministrateur donne le rôle superadministrateur.';
      end if;
    elsif new.role_id is distinct from old.role_id then
      if exists (select 1 from public.roles where id in (new.role_id, old.role_id) and est_superadmin) then
        raise exception 'Seul un superadministrateur donne ou retire le rôle superadministrateur.';
      end if;
    end if;
  end if;

  if new.role_id is null then return new; end if;

  select nom, profil, est_actif, filiale_id into v_nom, v_profil, v_actif, v_etablissement
  from public.roles where id = new.role_id;
  if v_profil is null then
    raise exception 'Rôle inconnu.';
  end if;
  if not v_actif then
    raise exception 'Le rôle « % » est désactivé : il ne peut pas être affecté.', v_nom;
  end if;

  new.profil := v_profil;
  if v_profil = 'DIRECTEUR' then
    -- Un directeur n'est rattaché à aucune filiale : il les voit toutes.
    new.filiale_id := null;
  else
    -- Un rôle propre à un établissement y rattache le compte : on complète la
    -- fiche qui n'en nomme aucun, on refuse celle qui en nomme un autre. Un
    -- compte déplacé ailleurs sans changer de rôle est refusé de même.
    if v_etablissement is not null then
      if new.filiale_id is null then
        new.filiale_id := v_etablissement;
      elsif new.filiale_id <> v_etablissement then
        raise exception 'Le rôle « % » est propre à « % » : il ne se donne qu''à un compte de cet établissement.',
          v_nom, (select nom from public.filiales where id = v_etablissement);
      end if;
    end if;
    if new.filiale_id is null then
      raise exception 'Le rôle « % » travaille dans un établissement : choisissez-le sur la fiche de l''utilisateur.', v_nom;
    end if;
  end if;
  return new;
end $$;

-- ------------------------------------------------------------
-- 3. Ce qu'on ne fait pas à un rôle
-- ------------------------------------------------------------
-- Reprend `roles_proteger` de 20260927000000 : l'établissement d'un rôle livré
-- est figé comme son code et sa portée, et un rôle ne se rattache pas à un
-- établissement tant que des comptes d'ailleurs le portent — le déclencheur
-- des comptes ne les reverrait pas, ils garderaient un rôle qui leur est
-- interdit.
create or replace function public.roles_proteger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_porteurs integer;
begin
  if tg_op = 'DELETE' then
    if old.est_systeme then
      raise exception 'Le rôle « % » est livré avec l''application : il ne se supprime pas (désactivez-le).', old.nom;
    end if;
    select count(*) into v_porteurs from public.utilisateurs where role_id = old.id;
    if v_porteurs > 0 then
      raise exception 'Le rôle « % » est encore affecté à % utilisateur(s) : donnez-leur un autre rôle d''abord.', old.nom, v_porteurs;
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and old.est_systeme then
    if new.code is distinct from old.code or new.profil is distinct from old.profil
       or new.est_systeme is distinct from old.est_systeme or new.est_superadmin is distinct from old.est_superadmin
       or new.filiale_id is distinct from old.filiale_id then
      raise exception 'Le rôle « % » est livré avec l''application : son code, sa portée, sa nature et son établissement sont figés (le nom, la description et les permissions, non).', old.nom;
    end if;
    if old.est_superadmin and not new.est_actif then
      raise exception 'Le rôle superadministrateur ne se désactive pas.';
    end if;
  end if;

  if tg_op = 'UPDATE' and new.filiale_id is not null and new.filiale_id is distinct from old.filiale_id then
    select count(*) into v_porteurs from public.utilisateurs
    where role_id = old.id and filiale_id is distinct from new.filiale_id;
    if v_porteurs > 0 then
      raise exception 'Le rôle « % » est porté par % compte(s) d''un autre établissement : donnez-leur un autre rôle d''abord.', old.nom, v_porteurs;
    end if;
  end if;
  return new;
end $$;

-- ------------------------------------------------------------
-- 4. Créer un compte
-- ------------------------------------------------------------
-- Appelée par le poste (`supabase.rpc('creer_compte', …)`), en ligne : un
-- compte de connexion naît sur le serveur ou nulle part. La fiche métier
-- (`utilisateurs`) est posée par `trg_auth_user_created`, à partir des
-- métadonnées écrites ici — le rôle y est nommé par son code, comme le lit
-- `handle_new_auth_user` — et passe par les mêmes déclencheurs qu'une
-- affectation faite depuis l'écran : ce qui est refusé là l'est ici.
--
-- Le mot de passe est provisoire : le superadministrateur le connaît, il le
-- donne de vive voix. Le drapeau `doit_changer_mot_de_passe` oblige le titulaire
-- à en choisir un à lui dès sa première connexion.
--
-- Les règles du mot de passe sont celles du poste (`verifierForce`, dans
-- apps/desktop/src/core/parametres/comptes.ts) : on les vérifie là-bas pour le
-- dire tout de suite, ici pour qu'un poste trafiqué ne les contourne pas.
create or replace function public.creer_compte(
  p_email        text,
  p_mot_de_passe text,
  p_nom          text,
  p_prenom       text,
  p_role_id      uuid,
  p_filiale_id   uuid
) returns uuid
language plpgsql security definer
-- pgcrypto vit dans `extensions` sur Supabase, dans `public` sur un Postgres
-- nu : `crypt()` et `gen_salt()` se trouvent par le chemin.
set search_path = public, extensions, pg_temp
as $$
declare
  v_email   text := lower(trim(coalesce(p_email, '')));
  v_nom     text := trim(coalesce(p_nom, ''));
  v_prenom  text := nullif(trim(coalesce(p_prenom, '')), '');
  v_role    public.roles%rowtype;
  v_filiale uuid;
  v_id      uuid := gen_random_uuid();
begin
  if not public.est_superadmin() then
    raise exception 'Seul le superadministrateur crée des comptes.';
  end if;

  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Adresse e-mail invalide : « % ».', coalesce(p_email, '');
  end if;
  if length(v_nom) < 2 then
    raise exception 'Le nom est obligatoire.';
  end if;
  if length(coalesce(p_mot_de_passe, '')) < 8 then
    raise exception 'Le mot de passe doit faire au moins 8 caractères.';
  end if;
  if p_mot_de_passe !~ '[A-Za-z]' or p_mot_de_passe !~ '[0-9]' then
    raise exception 'Le mot de passe doit mêler des lettres et des chiffres.';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Un compte existe déjà pour %.', v_email;
  end if;

  select * into v_role from public.roles where id = p_role_id;
  if not found then
    raise exception 'Rôle inconnu.';
  end if;

  -- Le rattachement suit le rôle. `utilisateurs_aligner_role` le vérifiera de
  -- nouveau ; on le calcule ici parce que la fiche doit naître cohérente
  -- (contrainte `utilisateurs_filiale_selon_profil`), et pour refuser en clair
  -- un établissement que le rôle n'autorise pas — sans quoi le rôle propre
  -- l'emporterait en silence sur le choix fait à l'écran.
  if v_role.profil = 'DIRECTEUR' then
    v_filiale := null;
  else
    if v_role.filiale_id is not null and p_filiale_id is not null and p_filiale_id <> v_role.filiale_id then
      raise exception 'Le rôle « % » est propre à « % » : il ne se donne qu''à un compte de cet établissement.',
        v_role.nom, (select nom from public.filiales where id = v_role.filiale_id);
    end if;
    v_filiale := coalesce(v_role.filiale_id, p_filiale_id);
    if v_filiale is null then
      raise exception 'Le rôle « % » travaille dans un établissement : choisissez-le.', v_role.nom;
    end if;
    if not exists (select 1 from public.filiales where id = v_filiale and est_active) then
      raise exception 'Cet établissement n''existe pas ou n''est plus actif.';
    end if;
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
    v_email, crypt(p_mot_de_passe, gen_salt('bf', 10)), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('nom', v_nom, 'prenom', v_prenom, 'profil', v_role.profil,
                       'filiale_id', v_filiale, 'role', v_role.code),
    now(), now(), '', '', '', ''
  );

  -- `auth.identities` n'existe pas sur les très anciennes versions de GoTrue,
  -- et sa colonne `provider_id` est plus récente que la table.
  if to_regclass('auth.identities') is not null then
    if exists (select 1 from information_schema.columns
               where table_schema = 'auth' and table_name = 'identities' and column_name = 'provider_id') then
      insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), v_id::text, v_id,
              jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
              'email', now(), now(), now());
    else
      insert into auth.identities (id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), v_id,
              jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
              'email', now(), now(), now());
    end if;
  end if;

  -- La fiche est née du déclencheur, avec le rôle nommé dans les métadonnées.
  -- Si elle n'est pas là, ou pas avec ce rôle, c'est que `handle_new_auth_user`
  -- n'est plus celui qu'on croit : mieux vaut tout annuler que laisser un
  -- compte de connexion sans fiche.
  update public.utilisateurs
  set doit_changer_mot_de_passe = true
  where id = v_id and role_id = v_role.id;
  if not found then
    raise exception 'Le compte n''a pas reçu sa fiche : la création est annulée.';
  end if;

  return v_id;
end $$;

comment on function public.creer_compte(text, text, text, text, uuid, uuid) is
  'Crée un compte de connexion et sa fiche. Réservée au superadministrateur. Voir la migration 20261227000000.';

-- Supabase accorde par défaut l'exécution des fonctions de `public` aux rôles
-- `anon` et `authenticated` : on la retire à tous, puis on la rend aux seuls
-- comptes connectés. La fonction vérifie de toute façon qui l'appelle.
revoke all on function public.creer_compte(text, text, text, text, uuid, uuid) from public;
revoke all on function public.creer_compte(text, text, text, text, uuid, uuid) from anon;
grant execute on function public.creer_compte(text, text, text, text, uuid, uuid) to authenticated;

-- PostgREST garde en cache la liste des fonctions : sans ce signal, l'appel du
-- poste répondrait « fonction introuvable » jusqu'au prochain rechargement.
notify pgrst, 'reload schema';
