-- ============================================================
-- MODIFIER OU ANNULER UN VERSEMENT CLIENT, UN RÈGLEMENT FOURNISSEUR
-- ============================================================
-- Jusqu'ici un règlement ne se touchait plus une fois écrit : une erreur de
-- saisie (50 000 tapés pour 5 000, la mauvaise caisse, le chèque noté en
-- espèces) restait au compte. Le poste sait désormais :
--
--   * **modifier** un règlement — montant, mode, caisse, date, référence, et
--     pour un client les factures qu'il règle. La pièce garde son numéro et
--     prend les nouvelles valeurs ; l'ancienne ne se relit plus que dans le
--     journal d'audit (`audit_trigger`, déjà posé sur ces tables). La caisse,
--     elle, ne s'efface pas : le poste y écrit des lignes de correction ;
--   * **annuler** un règlement. Il reste au compte, marqué annulé, avec son
--     motif, qui et quand ; il ne compte plus dans le solde, et le poste
--     contre-passe la caisse par une ligne de sortie (ou d'entrée, pour un
--     fournisseur). Une annulation est définitive.
--
-- Ce que cette migration fait au serveur :
--
--   1. cinq colonnes sur chaque table : `annule_le`, `annule_par`,
--      `motif_annulation`, `modifie_le`, `modifie_par` ;
--   2. une annulation se motive (contrainte) et ne se défait pas (déclencheur) ;
--      un paiement fait au comptoir avec sa vente ne s'annule ni ne change de
--      montant ici — il se corrige par la vente ;
--   3. les cumuls des comptes suivent la **modification** et l'**annulation** :
--      `cumuler_reglement_client` / `_fournisseur` ne réagissaient qu'à l'ajout
--      et à la suppression. Un règlement compte pour son montant tant qu'il
--      n'est pas annulé, pour rien ensuite ;
--   4. le droit « Modifier ou annuler » (`clients.corriger_reglement`,
--      `fournisseurs.corriger_reglement`) est donné aux rôles livrés Directeur
--      général et Gérant de filiale. Le caissier ne le reçoit pas : celui qui
--      encaisse ne défait pas son propre encaissement. Un rôle fait sur mesure
--      le reçoit depuis l'écran des rôles.
--
-- La caisse n'a besoin de rien ici : son solde est déjà calculé sur toute
-- ligne de journal portant une caisse (`cumuls_serveur`), lignes de
-- correction comprises. Les imputations d'un versement annulé sont effacées
-- par le poste (la facture redevient due) ; celles d'un versement modifié sont
-- réécrites. Leur contrôle (`controler_imputation_reglement_client`) relit le
-- montant du versement au moment de l'insertion, donc le nouveau.
--
-- Rejouable : colonnes, contraintes, fonctions et déclencheurs sont posés
-- « si absents » ou remplacés ; les droits ne sont donnés qu'une fois.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Les colonnes
-- ------------------------------------------------------------
alter table public.reglements_clients
  add column if not exists annule_le        timestamptz,
  add column if not exists annule_par       uuid references public.utilisateurs(id),
  add column if not exists motif_annulation text,
  add column if not exists modifie_le       timestamptz,
  add column if not exists modifie_par      uuid references public.utilisateurs(id);

alter table public.reglements_fournisseurs
  add column if not exists annule_le        timestamptz,
  add column if not exists annule_par       uuid references public.utilisateurs(id),
  add column if not exists motif_annulation text,
  add column if not exists modifie_le       timestamptz,
  add column if not exists modifie_par      uuid references public.utilisateurs(id);

-- ------------------------------------------------------------
-- 2. Une annulation se motive, et ne se défait pas
-- ------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reglements_clients_annulation_motivee') then
    alter table public.reglements_clients add constraint reglements_clients_annulation_motivee
      check (annule_le is null or length(btrim(coalesce(motif_annulation, ''))) > 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'reglements_fournisseurs_annulation_motivee') then
    alter table public.reglements_fournisseurs add constraint reglements_fournisseurs_annulation_motivee
      check (annule_le is null or length(btrim(coalesce(motif_annulation, ''))) > 0);
  end if;
end $$;

-- Un règlement annulé est figé. Seule la fenêtre d'historique (`dans_fenetre`,
-- tenue par `rafraichir_fenetre_historique`) peut encore le toucher : un
-- règlement annulé vieillit comme les autres.
--
-- Côté client, s'y ajoute le paiement du comptoir (`vente_id`) : il est le
-- règlement d'une vente, qui le crée, le retire et le reprend à son
-- annulation (`cumuler_vente_client`). L'annuler ou en changer le montant ici
-- le ferait compter deux fois — ou pas du tout — le jour où la vente bouge.
create or replace function public.proteger_reglement()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.annule_le is not null
     and (to_jsonb(new) - 'dans_fenetre') is distinct from (to_jsonb(old) - 'dans_fenetre') then
    raise exception 'Le règlement % est annulé : il ne se modifie plus.', old.numero
      using errcode = '23514';
  end if;
  if tg_table_name = 'reglements_clients' and (to_jsonb(old) ->> 'vente_id') is not null
     and (new.annule_le is not null or new.montant is distinct from old.montant) then
    raise exception 'Le règlement % a été payé au comptoir avec sa vente : il se corrige par la vente.', old.numero
      using errcode = '23514';
  end if;
  return new;
end $$;

revoke all on function public.proteger_reglement() from public, anon, authenticated;

drop trigger if exists trg_reglements_clients_proteger on public.reglements_clients;
create trigger trg_reglements_clients_proteger
  before update on public.reglements_clients
  for each row execute function public.proteger_reglement();

drop trigger if exists trg_reglements_fournisseurs_proteger on public.reglements_fournisseurs;
create trigger trg_reglements_fournisseurs_proteger
  before update on public.reglements_fournisseurs
  for each row execute function public.proteger_reglement();

-- ------------------------------------------------------------
-- 3. Les cumuls suivent la modification et l'annulation
-- ------------------------------------------------------------
-- Même patron que `cumuler_vente_client` : la contribution de la pièce avant
-- et après, et l'on applique la différence. Un règlement contribue de son
-- montant tant qu'il vit, de rien une fois annulé. Le changement de tiers
-- est traité pour que la base reste juste si quelqu'un le fait à la main ;
-- l'application ne le propose pas.
create or replace function public.cumuler_reglement_client()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_avant numeric(14,2) := 0;
  v_apres numeric(14,2) := 0;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_avant := case when old.annule_le is null then coalesce(old.montant, 0) else 0 end;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_apres := case when new.annule_le is null then coalesce(new.montant, 0) else 0 end;
  end if;

  if tg_op = 'DELETE' then
    perform public.appliquer_cumul_client(old.client_id, 0, -v_avant);
  elsif tg_op = 'UPDATE' and old.client_id is distinct from new.client_id then
    perform public.appliquer_cumul_client(old.client_id, 0, -v_avant);
    perform public.appliquer_cumul_client(new.client_id, 0, v_apres);
  else
    perform public.appliquer_cumul_client(new.client_id, 0, v_apres - v_avant);
  end if;
  return null;
end $$;

drop trigger if exists trg_reglements_clients_cumul on public.reglements_clients;
create trigger trg_reglements_clients_cumul
  after insert or update or delete on public.reglements_clients
  for each row execute function public.cumuler_reglement_client();

create or replace function public.cumuler_reglement_fournisseur()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_avant numeric(14,2) := 0;
  v_apres numeric(14,2) := 0;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_avant := case when old.annule_le is null then coalesce(old.montant, 0) else 0 end;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_apres := case when new.annule_le is null then coalesce(new.montant, 0) else 0 end;
  end if;

  if tg_op = 'DELETE' then
    perform public.appliquer_cumul_fournisseur(old.fournisseur_id, 0, -v_avant);
  elsif tg_op = 'UPDATE' and old.fournisseur_id is distinct from new.fournisseur_id then
    perform public.appliquer_cumul_fournisseur(old.fournisseur_id, 0, -v_avant);
    perform public.appliquer_cumul_fournisseur(new.fournisseur_id, 0, v_apres);
  else
    perform public.appliquer_cumul_fournisseur(new.fournisseur_id, 0, v_apres - v_avant);
  end if;
  return null;
end $$;

drop trigger if exists trg_reglements_fournisseurs_cumul on public.reglements_fournisseurs;
create trigger trg_reglements_fournisseurs_cumul
  after insert or update or delete on public.reglements_fournisseurs
  for each row execute function public.cumuler_reglement_fournisseur();

-- ------------------------------------------------------------
-- 4. Le droit, aux rôles livrés Directeur général et Gérant de filiale
-- ------------------------------------------------------------
-- `ROLES_SYSTEME` (core/parametres/roles.ts) en est le miroir : ces deux
-- rôles y reçoivent tout le catalogue (hors paramétrage pour le gérant).
-- Le superadministrateur détient `*` : rien à lui accorder.
insert into public.roles_permissions (role_id, permission)
select r.id, p.permission
from public.roles r
cross join (values ('clients.corriger_reglement'), ('fournisseurs.corriger_reglement')) as p(permission)
where r.est_systeme
  and not r.est_superadmin
  and r.code in ('role_directeur', 'role_gestionnaire')
  and not exists (
    select 1 from public.roles_permissions rp
    where rp.role_id = r.id and rp.permission = p.permission
  );
