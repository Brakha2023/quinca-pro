-- ============================================================
-- LES FONCTIONS INTERNES DU SERVEUR NE SONT PLUS DES ROUTES DE L'API
-- ------------------------------------------------------------
-- L'API (PostgREST) laisse appeler toute fonction du schéma public que le rôle
-- de l'appelant peut exécuter, et Supabase donne ce droit d'office à `anon` et
-- à `authenticated` pour chaque fonction créée. Quatre fonctions faites pour
-- le serveur seul s'appelaient donc par n'importe quel compte connecté, et
-- même sans connexion, avec la seule clé anon — qui est dans l'installeur :
--
--   * `rafraichir_fenetre_historique(mois)` : `rafraichir_fenetre_historique(0)`
--     sortait de la fenêtre de synchronisation toutes les pièces soldées, et
--     les retirait ainsi de tous les postes jusqu'au passage quotidien
--     suivant. Le serveur ne perdait rien ; les postes perdaient leur
--     historique pour la journée.
--   * `recalculer_acces_filiales(id)` : recalcul fidèle du périmètre d'un
--     compte, sans effet nuisible, mais sans raison d'être ouvert.
--   * `appliquer_cumul_client` et `appliquer_cumul_fournisseur` : sans effet
--     appelées de l'extérieur, car `ignorer_cumuls_tiers` remet les cumuls ;
--     mais ce n'était qu'une protection de rattrapage.
--
-- Qui les appelle encore, et pourquoi rien ne change pour eux :
--   * le rendez-vous quotidien de pg_cron (`fenetre_historique`, 02:00 UTC),
--     qui tourne sous `postgres`, propriétaire de la fonction ;
--   * les déclencheurs `cumuler_*` (ventes, règlements, commandes) et
--     `trg_*_acces_*` (comptes, établissements), tous en `security definer` :
--     ils appellent ces fonctions avec les droits du propriétaire, quel que
--     soit le compte dont l'écriture les déclenche.
-- Le poste n'en appelle aucune. Et la synchronisation des écritures n'en
-- dépend pas : PowerSync suit le journal des modifications de la base, et une
-- ligne neuve entre dans la fenêtre dès sa création (`dans_fenetre` vaut
-- `true` par défaut).
--
-- La migration se vérifie, et s'arrête sur un message sans rien changer (un
-- seul bloc) si une fonction du serveur appelle l'une des quatre sans tourner
-- avec les droits du propriétaire (le retrait la casserait : une base modifiée
-- à la main, par exemple), si un droit n'a pas pu être retiré, ou si un
-- rendez-vous pg_cron tourne sous un rôle qui ne pourrait plus l'appeler.
--
-- Rejouable. Le poste n'a rien à envoyer de neuf : on peut l'appliquer avant
-- ou après la mise à jour des postes.
--
-- Une fonction interne ajoutée par une migration future doit recevoir le même
-- retrait (`revoke all on function ... from public, anon, authenticated`) ;
-- une route du poste (`creer_compte`…) garde `authenticated` et perd `anon`.
-- `create or replace` garde les droits ; `drop function` puis `create` les
-- remet à ceux de Supabase, ouverts.
-- ============================================================

do $$
declare
  v_fonction regprocedure;
  v_appelant regprocedure;
  v_tache    record;
begin
  -- Ceux qui les appellent doivent garder le droit de le faire : seule une
  -- fonction qui tourne avec les droits de son propriétaire le garde.
  for v_appelant in
    select p.oid::regprocedure
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and not p.prosecdef
      and p.prosrc ~ '(rafraichir_fenetre_historique|recalculer_acces_filiales|appliquer_cumul_client|appliquer_cumul_fournisseur)\s*\('
  loop
    raise exception '% appelle une fonction interne sans tourner avec les droits de son propriétaire (security definer) : le retrait la casserait. Rien n''a changé.',
      v_appelant;
  end loop;

  foreach v_fonction in array array[
    'public.rafraichir_fenetre_historique(integer)',
    'public.recalculer_acces_filiales(uuid)',
    'public.appliquer_cumul_client(uuid, numeric, numeric)',
    'public.appliquer_cumul_fournisseur(uuid, numeric, numeric)'
  ]::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fonction);

    if has_function_privilege('anon', v_fonction, 'execute')
       or has_function_privilege('authenticated', v_fonction, 'execute') then
      raise exception 'Le droit d''exécution de % n''a pas pu être retiré (propriétaire : %). Rien n''a changé.',
        v_fonction, (select proowner::regrole from pg_proc where oid = v_fonction);
    end if;
  end loop;

  -- Le rendez-vous quotidien doit pouvoir appeler la fonction après le retrait.
  if to_regclass('cron.job') is not null then
    for v_tache in execute
      'select jobname, username from cron.job where command ~ ''rafraichir_fenetre_historique'''
    loop
      if not has_function_privilege(v_tache.username, 'public.rafraichir_fenetre_historique(integer)'::regprocedure, 'execute') then
        raise exception 'Le rendez-vous pg_cron « % » tourne sous « % », qui ne pourrait plus rafraîchir la fenêtre d''historique. Reprogrammez-le sous postgres, puis rejouez cette migration. Rien n''a changé.',
          v_tache.jobname, v_tache.username;
      end if;
    end loop;
  end if;
end $$;
