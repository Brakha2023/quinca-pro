-- ============================================================
-- UN COMPTE DÉSACTIVÉ NE PEUT PLUS RIEN ;
-- UNE EMPREINTE HORS LIGNE N'APPARTIENT QU'À SON TITULAIRE
-- ------------------------------------------------------------
-- 1. Le compte désactivé.
--
--    `current_profil()` et `current_filiale_id()` lisaient la fiche sans
--    regarder `est_actif` : un compte désactivé gardait, par l'API, la lecture
--    et l'écriture de toute sa filiale — de toute l'entreprise pour un
--    directeur, qui pouvait même se rétablir lui-même. `a_permission()` et
--    `est_superadmin()` regardaient déjà `est_actif` ; ces deux-là aussi,
--    désormais. Un compte désactivé ne lit plus que sa propre fiche (le poste
--    y lit « Compte désactivé ») et ce que la RLS ouvre à tout compte connecté
--    (établissements, rôles, paramètres de l'entreprise).
--
--    Ses écritures, elles, sont refusées par une garde posée sur chaque table,
--    au niveau de l'instruction, et non par la seule RLS : la RLS écarte sans
--    bruit un UPDATE ou un DELETE qui sort de ses droits. Or la file d'envoi
--    d'un poste part avec le jeton de la dernière connexion *en ligne* : sur
--    un poste partagé dont ce compte porte la session, les modifications de
--    ses collègues auraient disparu sans laisser de trace. La garde lève
--    `28000` (autorisation invalide), que le poste ne prend pas pour un refus
--    définitif : la file attend, intacte, qu'un compte actif se reconnecte en
--    ligne, puis part avec son jeton. Rien n'est mis de côté, rien n'est perdu.
--
-- 2. L'empreinte hors ligne.
--
--    Celui qui administre les comptes (`parametres.utilisateurs`) pouvait
--    écrire l'empreinte d'un collègue, puis ouvrir hors ligne un poste sous
--    son nom. L'empreinte d'un compte ne s'écrit plus que depuis sa propre
--    session ; écrite par un autre, elle est **ignorée**, sans erreur. Le poste
--    n'écrit jamais que celle de qui vient de se connecter, mais sur un poste
--    partagé cette écriture peut partir avec le jeton du suivant : un refus la
--    coincerait dans sa file. La règle vaut pour tous les comptes, le
--    superadministrateur compris : elle remplace celle de 20261228000000, qui
--    refusait.
--
-- 3. Les refus de `utilisateurs_proteger_colonnes` portent le code `42501`
--    (droits insuffisants). Sans code, Postgres lève `P0001`, que le poste
--    rejoue sans fin en bloquant toute sa file ; `42501`, il le met de côté
--    avec son motif, et la file repart.
--
-- Sans session (migration, console SQL, tâche serveur), rien de tout cela ne
-- s'applique. Le poste n'a rien à envoyer de neuf : on peut appliquer cette
-- migration avant ou après la mise à jour des postes. Rejouable.
--
-- Toute table créée par une migration future doit recevoir la garde :
--   select public.poser_garde_compte_desactive('public.<table>');
-- ============================================================

-- ------------------------------------------------------------
-- 1. Le compte désactivé
-- ------------------------------------------------------------
-- `est_directeur()` lit `current_profil()` : il suit sans être réécrit.
create or replace function public.current_profil()
returns text language sql stable security definer set search_path = public as $$
  select profil from public.utilisateurs where id = auth.uid() and est_actif
$$;

create or replace function public.current_filiale_id()
returns uuid language sql stable security definer set search_path = public as $$
  select filiale_id from public.utilisateurs where id = auth.uid() and est_actif
$$;

-- La garde. Elle vise les comptes désactivés, et eux seuls : une session sans
-- fiche n'a de toute façon aucun droit, et la RLS le lui dit.
--
-- Elle juge la requête, pas ce que le serveur écrit en conséquence : une
-- écriture faite par un autre déclencheur (`pg_trigger_depth() > 1`) passe.
-- Sans cela, un compte qui se désactive — le dernier superadministrateur qui
-- s'y essaie, par exemple — serait arrêté par le recalcul d'`acces_filiales`,
-- avec un motif faux, au lieu de l'être par la règle qui le concerne. Ce n'est
-- pas une porte : toute écriture directe d'un compte désactivé, ou d'une
-- fonction qu'il appelle, passe d'abord par la garde au premier niveau.
create or replace function public.refuser_compte_desactive()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return null; end if;

  if auth.uid() is not null
     and exists (select 1 from public.utilisateurs where id = auth.uid() and not est_actif) then
    raise exception using
      errcode = '28000',
      message = 'Compte désactivé : le serveur refuse ses écritures. Reconnectez-vous en ligne avec un compte actif ; les écritures en attente sur ce poste partiront alors.';
  end if;
  return null;
end $$;

-- Pose (ou repose) la garde sur une table. Au niveau de l'instruction, elle
-- passe même quand aucune ligne n'est touchée — c'est ce qui la distingue de
-- la RLS — et avant elle.
create or replace function public.poser_garde_compte_desactive(p_table regclass)
returns void language plpgsql set search_path = public as $$
begin
  execute format('drop trigger if exists trg_refuser_compte_desactive on %s', p_table);
  execute format(
    'create trigger trg_refuser_compte_desactive before insert or update or delete on %s '
    'for each statement execute function public.refuser_compte_desactive()',
    p_table);
end $$;

-- Un outil de migration, pas une route de l'API.
revoke all on function public.poser_garde_compte_desactive(regclass) from public;
revoke all on function public.poser_garde_compte_desactive(regclass) from anon;
revoke all on function public.poser_garde_compte_desactive(regclass) from authenticated;

-- Toutes les tables du schéma public : l'API n'en atteint pas d'autres.
do $$
declare
  t regclass;
begin
  for t in
    select c.oid::regclass
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
    order by c.relname
  loop
    perform public.poser_garde_compte_desactive(t);
  end loop;
end $$;

-- ------------------------------------------------------------
-- 2 et 3. L'empreinte, et les codes de refus
-- ------------------------------------------------------------
-- Reprend la fonction de 20261228000000. Ce qui change : l'empreinte écrite
-- par un autre que son titulaire est ignorée (pour tous les comptes), et les
-- refus portent le code `42501`.
create or replace function public.utilisateurs_proteger_colonnes()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_administre boolean;
begin
  -- Sans session (migration, console SQL, tâche serveur), c'est l'administrateur
  -- de la base qui écrit : la protection ne s'applique pas à lui.
  if auth.uid() is null then return new; end if;

  -- L'empreinte hors ligne n'appartient qu'à son titulaire. Écrite par un
  -- autre, elle est ignorée plutôt que refusée : voir l'en-tête.
  if new.id is distinct from auth.uid() then
    new.empreinte_hors_ligne := old.empreinte_hors_ligne;
  end if;

  -- Le compte d'un superadministrateur (avant l'écriture) ne se modifie que par
  -- un superadministrateur actif. Lui donner ce rôle est gardé par
  -- `utilisateurs_aligner_role`.
  if exists (select 1 from public.roles where id = old.role_id and est_superadmin)
     and not public.est_superadmin() and (
      new.email is distinct from old.email or new.nom is distinct from old.nom or new.prenom is distinct from old.prenom
      or new.profil is distinct from old.profil or new.filiale_id is distinct from old.filiale_id
      or new.est_actif is distinct from old.est_actif or new.role_id is distinct from old.role_id
      or (new.doit_changer_mot_de_passe is distinct from old.doit_changer_mot_de_passe and new.id is distinct from auth.uid())
  ) then
    raise exception using errcode = '42501',
      message = 'Le compte d''un superadministrateur ne se modifie que par un superadministrateur actif.';
  end if;

  v_administre := public.est_directeur() or public.a_permission('parametres.utilisateurs');

  if not v_administre and (
    new.email is distinct from old.email or new.nom is distinct from old.nom or new.prenom is distinct from old.prenom
    or new.profil is distinct from old.profil or new.filiale_id is distinct from old.filiale_id
    or new.est_actif is distinct from old.est_actif or new.role_id is distinct from old.role_id
  ) then
    raise exception using errcode = '42501',
      message = 'Seul un administrateur peut modifier la fiche d''un utilisateur';
  end if;

  -- Chacun baisse son propre drapeau en changeant son mot de passe ; le lever
  -- pour autrui (« qu'il le change à sa prochaine connexion ») s'administre.
  if new.doit_changer_mot_de_passe is distinct from old.doit_changer_mot_de_passe
     and new.id is distinct from auth.uid() and not v_administre then
    raise exception using errcode = '42501',
      message = 'Seul un administrateur peut exiger d''un autre qu''il change son mot de passe';
  end if;

  return new;
end $$;

-- Le déclencheur `trg_utilisateurs_proteger_colonnes` (20260917000000) appelle
-- déjà cette fonction, après `trg_utilisateurs_aligner_role` (ordre des noms).
