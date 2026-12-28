-- ============================================================
-- LE COMPTE DU SUPERADMINISTRATEUR
-- ------------------------------------------------------------
-- Deux gardes existaient : le *rôle* superadministrateur ne se donne et ne se
-- retire que par un superadministrateur (20261227000000), et il reste toujours
-- un superadministrateur actif (`garder_un_superadmin`, 20260927000000). Le
-- *compte* qui porte ce rôle, lui, restait ouvert à quiconque administre les
-- comptes : le directeur général (`parametres.utilisateurs`) pouvait, par
-- l'API, en changer l'adresse ou le nom, lui imposer un nouveau mot de passe,
-- le désactiver dès qu'il y en a un second — et surtout y écrire une empreinte
-- hors ligne de son choix, puis ouvrir sans réseau le poste du
-- superadministrateur sous son nom. L'écran ne le lui permettait pas, faute
-- de recevoir ce compte ; le serveur, si.
--
-- Deux règles, posées dans `utilisateurs_proteger_colonnes` :
--
-- 1. Le compte d'un superadministrateur ne se modifie que par un
--    superadministrateur actif. Son titulaire désactivé ne se rétablit donc
--    pas lui-même ; il garde ce qui est à lui — baisser son drapeau
--    « mot de passe à changer », écrire son empreinte.
-- 2. L'empreinte hors ligne d'un superadministrateur ne s'écrit que depuis sa
--    propre session : personne, pas même un autre superadministrateur, ne la
--    pose à sa place. Le poste ne l'écrit jamais autrement (`publierEmpreinte`,
--    `changerMotDePasse`).
--
-- Sans session (migration, console SQL, tâche serveur), c'est l'administrateur
-- de la base qui écrit : ces deux règles ne s'appliquent pas à lui
-- (`garder_un_superadmin`, si).
--
-- Le poste n'a rien à envoyer de neuf : on peut appliquer cette migration
-- avant ou après la mise à jour des postes. Rejouable.
-- ============================================================

-- Reprend la fonction de 20260927000000 et y ajoute les deux règles. Elle
-- passe en `security definer` pour lire les rôles sans dépendre de ce que la
-- RLS montre à celui qui écrit.
create or replace function public.utilisateurs_proteger_colonnes()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_administre boolean;
  v_compte_sa  boolean;
begin
  -- Sans session (migration, console SQL, tâche serveur), c'est l'administrateur
  -- de la base qui écrit : la protection ne s'applique pas à lui.
  if auth.uid() is null then return new; end if;

  -- Le compte modifié porte-t-il, avant l'écriture, le rôle superadministrateur ?
  -- (Lui donner ce rôle est gardé par `utilisateurs_aligner_role`.)
  v_compte_sa := exists (select 1 from public.roles where id = old.role_id and est_superadmin);

  if v_compte_sa then
    if new.empreinte_hors_ligne is distinct from old.empreinte_hors_ligne
       and new.id is distinct from auth.uid() then
      raise exception 'L''empreinte hors ligne d''un superadministrateur ne s''écrit que depuis sa propre session.';
    end if;

    if not public.est_superadmin() and (
      new.email is distinct from old.email or new.nom is distinct from old.nom or new.prenom is distinct from old.prenom
      or new.profil is distinct from old.profil or new.filiale_id is distinct from old.filiale_id
      or new.est_actif is distinct from old.est_actif or new.role_id is distinct from old.role_id
      or (new.doit_changer_mot_de_passe is distinct from old.doit_changer_mot_de_passe and new.id is distinct from auth.uid())
    ) then
      raise exception 'Le compte d''un superadministrateur ne se modifie que par un superadministrateur actif.';
    end if;
  end if;

  v_administre := public.est_directeur() or public.a_permission('parametres.utilisateurs');

  if not v_administre and (
    new.email is distinct from old.email or new.nom is distinct from old.nom or new.prenom is distinct from old.prenom
    or new.profil is distinct from old.profil or new.filiale_id is distinct from old.filiale_id
    or new.est_actif is distinct from old.est_actif or new.role_id is distinct from old.role_id
  ) then
    raise exception 'Seul un administrateur peut modifier la fiche d''un utilisateur';
  end if;

  -- Chacun baisse son propre drapeau en changeant son mot de passe ; le lever
  -- pour autrui (« qu'il le change à sa prochaine connexion ») s'administre.
  if new.doit_changer_mot_de_passe is distinct from old.doit_changer_mot_de_passe
     and new.id is distinct from auth.uid() and not v_administre then
    raise exception 'Seul un administrateur peut exiger d''un autre qu''il change son mot de passe';
  end if;

  return new;
end $$;

-- Le déclencheur `trg_utilisateurs_proteger_colonnes` (20260917000000) appelle
-- déjà cette fonction, après `trg_utilisateurs_aligner_role` (ordre des noms) :
-- il voit le profil et la filiale déjà alignés sur le rôle.
