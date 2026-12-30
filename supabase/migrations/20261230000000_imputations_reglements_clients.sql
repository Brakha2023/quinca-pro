-- ============================================================
-- UN VERSEMENT CLIENT RÈGLE UNE OU PLUSIEURS FACTURES
-- ------------------------------------------------------------
-- Jusqu'ici, un versement saisi depuis le compte client (menu « Clients »)
-- allait au compte global : le solde baissait, mais aucune facture n'était
-- désignée. Seul le point de vente reliait un règlement à **une** vente
-- (`reglements_clients.vente_id`, ce qui a été encaissé au comptoir).
--
-- Une imputation dit : « sur ce versement, tant va à cette facture ». Un
-- versement peut en porter plusieurs ; ce qui n'est imputé à aucune facture
-- reste une avance, comme avant.
--
-- ### Pourquoi `ventes.reste_a_payer` ne bouge pas
--
-- Cette colonne est la part de la vente laissée à crédit **le jour de la
-- vente**, et le poste s'en sert comme telle : la modification d'une vente
-- reprend ce qu'elle avait mis au compte du client. La diminuer à chaque
-- versement fausserait ce calcul, et deux postes hors ligne qui imputent la
-- même facture s'écraseraient l'un l'autre. Le reste dû d'une facture se
-- calcule donc : sa part à crédit, moins ses imputations. Les imputations ne
-- font que s'ajouter ; deux postes ne peuvent pas se contredire.
--
-- Le solde du client ne change pas de règle : il suit les règlements
-- (`cumuler_reglement_client`), imputés ou non.
--
-- ### Ce que le serveur refuse
--
--   * une imputation dont la facture ou le versement n'est pas du même
--     client ou de la même filiale que l'imputation ;
--   * des imputations qui, ensemble, dépassent le montant du versement.
-- Le poste vérifie la même chose avant d'écrire ; le serveur le refait pour un
-- poste en retard d'une version. Les refus portent le code `23514`, que le
-- poste met de côté avec le motif (voir `codes_refus_declencheurs`).
--
-- Une facture imputée au-delà de son reste (deux postes hors ligne, le même
-- jour) n'est pas refusée : l'argent a bien été reçu. Le surplus compte comme
-- une avance.
--
-- ### Ordre de déploiement
--
--   1. cette migration ;
--   2. `supabase/sync-streams.yaml` redéployé dans PowerSync (la table y
--      entre) : sans cela, le poste efface ses imputations au checkpoint
--      suivant, en attendant que le flux les lui rende ;
--   3. les postes, en 1.5.0 ou plus.
-- Un poste plus ancien n'écrit pas d'imputation : rien ne casse pour lui.
--
-- Rejouable.
-- ============================================================

create table if not exists public.imputations_reglements_clients (
  id            uuid primary key default gen_random_uuid(),
  -- Un versement effacé à la main emporte ses imputations : elles n'ont pas de
  -- sens sans lui.
  reglement_id  uuid not null references public.reglements_clients(id) on delete cascade,
  vente_id      uuid not null references public.ventes(id),
  -- Recopié du versement : le compte d'un client se lit sans jointure, sur le
  -- poste comme ici.
  client_id     uuid not null references public.clients(id),
  montant       numeric(14,2) not null check (montant > 0),
  filiale_id    uuid not null references public.filiales(id) on delete cascade,
  -- Fenêtre d'historique synchronisée (voir migration `fenetre_historique`).
  dans_fenetre  boolean not null default true,
  created_at    timestamptz not null default now(),
  -- Un versement ne paie pas deux fois la même facture : il la paie d'un
  -- montant, en une ligne.
  unique (reglement_id, vente_id)
);

create index if not exists idx_imputations_rc_vente     on public.imputations_reglements_clients(vente_id);
create index if not exists idx_imputations_rc_client    on public.imputations_reglements_clients(client_id);
create index if not exists idx_imputations_rc_filiale   on public.imputations_reglements_clients(filiale_id);
create index if not exists idx_imputations_rc_dans_fenetre on public.imputations_reglements_clients(dans_fenetre) where dans_fenetre;

-- ------------------------------------------------------------
-- Cohérence avec le versement et la facture
-- ------------------------------------------------------------
create or replace function public.controler_imputation_reglement_client()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_reglement public.reglements_clients%rowtype;
  v_vente     public.ventes%rowtype;
  v_impute    numeric(14,2);
begin
  select * into v_reglement from public.reglements_clients where id = new.reglement_id;
  select * into v_vente from public.ventes where id = new.vente_id;
  -- Pièce absente : la clé étrangère le dira, avec son propre code.
  if v_reglement.id is null or v_vente.id is null then
    return new;
  end if;

  if v_reglement.client_id is distinct from new.client_id or v_vente.client_id is distinct from new.client_id then
    raise exception 'Imputation refusée : la facture % et le versement % ne sont pas au compte du même client.',
      v_vente.numero, v_reglement.numero using errcode = '23514';
  end if;
  if v_reglement.filiale_id is distinct from new.filiale_id or v_vente.filiale_id is distinct from new.filiale_id then
    raise exception 'Imputation refusée : la facture % et le versement % ne sont pas de la même filiale.',
      v_vente.numero, v_reglement.numero using errcode = '23514';
  end if;

  select coalesce(sum(montant), 0) into v_impute
    from public.imputations_reglements_clients
   where reglement_id = new.reglement_id and id <> new.id;
  if v_impute + new.montant > v_reglement.montant then
    raise exception 'Imputation refusée : le versement % (%) serait imputé de % sur ses factures.',
      v_reglement.numero, round(v_reglement.montant)::bigint, round(v_impute + new.montant)::bigint using errcode = '23514';
  end if;

  return new;
end $$;

revoke all on function public.controler_imputation_reglement_client() from public, anon, authenticated;

drop trigger if exists trg_imputations_rc_controle on public.imputations_reglements_clients;
create trigger trg_imputations_rc_controle
  before insert or update on public.imputations_reglements_clients
  for each row execute function public.controler_imputation_reglement_client();

-- De l'argent affecté à une facture se retrace, comme le versement lui-même.
drop trigger if exists trg_imputations_rc_audit on public.imputations_reglements_clients;
create trigger trg_imputations_rc_audit after insert or update or delete on public.imputations_reglements_clients
  for each row execute function public.audit_trigger();

alter table public.imputations_reglements_clients enable row level security;

drop policy if exists imputations_reglements_clients_par_filiale on public.imputations_reglements_clients;
create policy imputations_reglements_clients_par_filiale on public.imputations_reglements_clients for all to authenticated
  using (public.est_directeur() or filiale_id = public.current_filiale_id())
  with check (public.est_directeur() or filiale_id = public.current_filiale_id());

do $$
begin
  alter publication powersync add table public.imputations_reglements_clients;
exception
  when duplicate_object then null;
end $$;

-- ------------------------------------------------------------
-- La fenêtre d'historique, étendue aux imputations
-- ------------------------------------------------------------
-- Reprend la migration `depenses`, avec deux changements :
--
--   * une vente ne reste plus dans la fenêtre pour sa seule part à crédit :
--     il faut qu'il en reste à payer **après ses imputations**. Une facture
--     soldée par versement quitte les postes à son heure, comme une autre ;
--   * les imputations suivent leurs pièces : elles restent tant que leur
--     facture ou leur versement est sur les postes — sans elles, une facture
--     encore affichée y paraîtrait de nouveau impayée. `ventes` et
--     `reglements_clients` passent avant elles dans la boucle.
--
-- `create or replace` garde les droits retirés par `fermer_fonctions_internes`.
create or replace function public.rafraichir_fenetre_historique(mois integer default 12)
returns integer language plpgsql security definer set search_path = public as $$
declare
  t         text;
  c         text;
  garder    text;
  modifiees integer;
  total     integer := 0;
  noms     text[] := array['ventes','lignes_vente','reglements_clients','proformas','lignes_proforma','livraisons',
                           'mouvements_stock','productions','lignes_production','commandes_fournisseurs',
                           'lignes_commande_fournisseur','reglements_fournisseurs','mouvements_tresorerie',
                           'transferts_filiales','pointages','avances_salaire','paies','depenses',
                           'imputations_reglements_clients'];
  colonnes text[] := array['date_vente','created_at','date_reglement','date_proforma','created_at','created_at',
                           'created_at','created_at','created_at','date_commande',
                           'created_at','date_reglement','date_operation',
                           'created_at','date_pointage','date_avance','created_at','date_depense',
                           'created_at'];
begin
  for i in 1..array_length(noms, 1) loop
    t := noms[i];
    c := colonnes[i];
    garder := case t
      when 'ventes' then ' or (statut <> ''ANNULEE'' and reste_a_payer > coalesce((select sum(i.montant) from public.imputations_reglements_clients i where i.vente_id = ventes.id), 0))'
      when 'commandes_fournisseurs' then ' or statut in (''BROUILLON'', ''ENVOYEE'', ''PARTIELLE'') or (reste_a_payer > 0 and statut <> ''ANNULEE'')'
      when 'livraisons' then ' or statut in (''A_PREPARER'', ''EN_COURS'')'
      when 'transferts_filiales' then ' or statut = ''EN_TRANSIT'''
      when 'depenses' then ' or statut = ''EN_ATTENTE'''
      when 'imputations_reglements_clients' then
        ' or exists (select 1 from public.ventes v where v.id = vente_id and v.dans_fenetre)'
        ' or exists (select 1 from public.reglements_clients r where r.id = reglement_id and r.dans_fenetre)'
      else ''
    end;

    execute format(
      'update public.%I set dans_fenetre = (%I > now() - make_interval(months => $1)%s)
        where dans_fenetre is distinct from (%I > now() - make_interval(months => $1)%s)',
      t, c, garder, c, garder)
      using mois;
    get diagnostics modifiees = row_count;
    total := total + modifiees;
  end loop;

  return total;
end $$;

comment on function public.rafraichir_fenetre_historique(integer) is
  'Marque les lignes à synchroniser sur les postes. À exécuter une fois par jour (pg_cron).';
