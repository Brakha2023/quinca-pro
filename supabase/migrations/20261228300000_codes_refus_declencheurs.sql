-- ============================================================
-- LES REFUS DES DÉCLENCHEURS PORTENT UN CODE
-- ------------------------------------------------------------
-- Un `raise exception '…'` sans code lève `P0001`. Le poste ne sait pas si un
-- tel refus est définitif : il rejoue l'écriture sans fin, et toute sa file
-- d'envoi attend derrière elle — ventes, règlements, mouvements de stock
-- compris (« Envoi bloqué »). Il suffisait d'une modification de rôle ou de
-- fiche refusée, envoyée par un poste en retard d'une version ou croisée avec
-- celle d'un collègue.
--
-- Les quatre déclencheurs qui refusaient ainsi reçoivent un code de ceux que
-- le poste met de côté (`echecs_envoi`, avec le motif) : la file repart, et
-- un responsable voit ce qui a été refusé et pourquoi.
--
--   * `42501` (droits insuffisants) : donner ou retirer le rôle
--     superadministrateur sans l'être ;
--   * `23503` (ligne liée absente) : un rôle inconnu — souvent un rôle dont
--     l'envoi a lui-même échoué avant ;
--   * `23502` (champ obligatoire vide) : un rôle d'établissement sans
--     établissement sur la fiche ;
--   * `23001` (ligne dont d'autres dépendent) : supprimer un rôle encore
--     affecté, ou le rattacher à un établissement où ses porteurs ne sont pas ;
--   * `23514` (règle de valeur) : rôle désactivé, rôle propre à un autre
--     établissement, champs figés d'un rôle livré, rôle superadministrateur
--     désactivé, permission accordée au superadministrateur ;
--   * `23000` (règle d'intégrité) : supprimer un rôle livré, laisser
--     l'application sans superadministrateur actif.
--
-- Les messages ne changent pas d'une lettre : le poste en reprend plusieurs
-- mot pour mot (`etablissements.ts`, `roles.ts`, `RolesRepository.ts`).
--
-- Les fonctions appelées en direct par le poste (`creer_compte`, et les
-- quatre des établissements) gardent `P0001`, à dessein : le poste en affiche
-- le message tel quel (`refusServeur.ts`) ; leurs refus ne passent pas par la
-- file. Le seul refus de déclencheur que `creer_compte` peut rencontrer — un
-- rôle désactivé entre l'ouverture du formulaire et l'envoi — s'affiche
-- désormais précédé de « La création de compte a été refusée par le
-- serveur : ».
--
-- Les postes déjà installés reconnaissent ces codes (classes 22 et 23, et
-- 42501, depuis la mise de côté des écritures refusées) : on peut appliquer
-- cette migration avant ou après leur mise à jour. Rejouable.
--
-- Un déclencheur ajouté par une migration future refuse avec un code :
--   raise exception '…' using errcode = '23514';
-- ============================================================

-- Reprend 20261227000000 ; seuls les codes changent.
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
        raise exception 'Seul un superadministrateur donne le rôle superadministrateur.' using errcode = '42501';
      end if;
    elsif new.role_id is distinct from old.role_id then
      if exists (select 1 from public.roles where id in (new.role_id, old.role_id) and est_superadmin) then
        raise exception 'Seul un superadministrateur donne ou retire le rôle superadministrateur.' using errcode = '42501';
      end if;
    end if;
  end if;

  if new.role_id is null then return new; end if;

  select nom, profil, est_actif, filiale_id into v_nom, v_profil, v_actif, v_etablissement
  from public.roles where id = new.role_id;
  if v_profil is null then
    raise exception 'Rôle inconnu.' using errcode = '23503';
  end if;
  if not v_actif then
    raise exception 'Le rôle « % » est désactivé : il ne peut pas être affecté.', v_nom using errcode = '23514';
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
          v_nom, (select nom from public.filiales where id = v_etablissement) using errcode = '23514';
      end if;
    end if;
    if new.filiale_id is null then
      raise exception 'Le rôle « % » travaille dans un établissement : choisissez-le sur la fiche de l''utilisateur.', v_nom using errcode = '23502';
    end if;
  end if;
  return new;
end $$;

-- Reprend 20261227000000 ; seuls les codes changent.
create or replace function public.roles_proteger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_porteurs integer;
begin
  if tg_op = 'DELETE' then
    if old.est_systeme then
      raise exception 'Le rôle « % » est livré avec l''application : il ne se supprime pas (désactivez-le).', old.nom using errcode = '23000';
    end if;
    select count(*) into v_porteurs from public.utilisateurs where role_id = old.id;
    if v_porteurs > 0 then
      raise exception 'Le rôle « % » est encore affecté à % utilisateur(s) : donnez-leur un autre rôle d''abord.', old.nom, v_porteurs using errcode = '23001';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and old.est_systeme then
    if new.code is distinct from old.code or new.profil is distinct from old.profil
       or new.est_systeme is distinct from old.est_systeme or new.est_superadmin is distinct from old.est_superadmin
       or new.filiale_id is distinct from old.filiale_id then
      raise exception 'Le rôle « % » est livré avec l''application : son code, sa portée, sa nature et son établissement sont figés (le nom, la description et les permissions, non).', old.nom using errcode = '23514';
    end if;
    if old.est_superadmin and not new.est_actif then
      raise exception 'Le rôle superadministrateur ne se désactive pas.' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' and new.filiale_id is not null and new.filiale_id is distinct from old.filiale_id then
    select count(*) into v_porteurs from public.utilisateurs
    where role_id = old.id and filiale_id is distinct from new.filiale_id;
    if v_porteurs > 0 then
      raise exception 'Le rôle « % » est porté par % compte(s) d''un autre établissement : donnez-leur un autre rôle d''abord.', old.nom, v_porteurs using errcode = '23001';
    end if;
  end if;
  return new;
end $$;

-- Reprend 20260927000000 ; seuls les codes changent.
create or replace function public.roles_permissions_proteger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.roles where id = new.role_id and est_superadmin) then
    raise exception 'Le superadministrateur détient toutes les permissions : il n''y a rien à lui accorder ni à lui retirer.' using errcode = '23514';
  end if;
  return new;
end $$;

-- Reprend 20260927000000 ; seuls les codes changent.
create or replace function public.garder_un_superadmin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.utilisateurs u join public.roles r on r.id = u.role_id
    where u.est_actif and r.est_superadmin
  ) then
    raise exception 'Il doit rester au moins un superadministrateur actif : l''application ne s''administrerait plus.' using errcode = '23000';
  end if;
  return null;
end $$;
