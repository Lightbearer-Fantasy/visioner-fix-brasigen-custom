/**
 * PF2e Visioner Fix – Brasigen Custom
 *
 * Symptôme corrigé
 * ----------------
 * Sur une scène avec Token Vision activé, déplacer un token fait disparaître
 * complètement les autres tokens pendant environ cinq secondes. Ni l'art, ni
 * l'onde sonore censée le remplacer. Se produit aussi bien sur un hazard que
 * sur une créature (vidéos `problème.mp4` et `preuve-creature.mp4`).
 *
 * Cause, établie par mesure puis lecture des deux sources
 * ------------------------------------------------------
 * pf2e-visioner 8.4.2, `showSoundwaveRenderSurface()`
 * (scripts/services/during-move-soundwave.js:233) masque le mesh primaire pour
 * ne laisser voir que l'onde sonore rendue en dessous :
 *
 *     if ('visible' in target.mesh) target.mesh.visible = false;
 *     if ('renderable' in target.mesh) target.mesh.renderable = false;
 *
 * Mais Foundry 14.364 dessine cette onde EN RENDANT CE MÊME MESH à travers le
 * filtre de détection, dans `Token#_renderDetectionFilter` :
 *
 *     this.mesh.filters = Token.#DETECTION_FILTER_ARRAY;
 *     this.mesh.worldAlpha = 1;
 *     this.mesh.render(renderer);
 *
 * Le core neutralise explicitement `tint` et `worldAlpha` pour que le rendu
 * passe, mais pas `visible` ni `renderable`. Or `PIXI.Container#render` sort en
 * première ligne sur `!this.visible || !this.renderable`. Le code amont détruit
 * donc exactement la surface dont l'onde a besoin pour exister : le mesh ne
 * rend ni l'art ni l'onde, et le token disparaît purement et simplement.
 *
 * Mesures confirmant la chaîne (sonde `probe-2.js`, Foundry 14.364) : pendant
 * tout l'épisode `token.visible = 1`, `token.renderable = 1` — le core tient le
 * token pour visible — tandis que `mesh.visible = 0`, `mesh.renderable = 0`,
 * `detectionFilter` présent et `detectionFilterMesh` à visible/renderable/alpha
 * = 1/1/1. Tout ce que Visioner pilote indique que l'onde devrait s'afficher, et
 * l'écran est vide.
 *
 * Le masquage survit d'environ cinq secondes à la fin du mouvement : le drapeau
 * `__pf2eVisionerHasActivePendingTokenMovement` retombe presque aussitôt
 * (`PENDING_MOVEMENT_TTL_MS = 2500`), mais la restauration n'arrive qu'au bout
 * de `MAX_SETTLE_TICKS = 300` frames, soit environ cinq secondes à 60 fps.
 *
 * Correctif
 * ---------
 * Le masquage est réécrit à chaque frame, depuis une boucle
 * `requestAnimationFrame` (`ensureDuringMoveSoundwaveRefresh`, ligne 496) et
 * depuis `afterCoreRefresh` (detection-token-refresh.js:147), appelé sans
 * condition par trois wrappers libWrapper. Réparer après coup sur un hook perd
 * la course, c'est ce qui faisait clignoter la v1.0.0.
 *
 * On rend donc la propriété non masquable plutôt que de la réparer : un
 * accesseur sur le mesh absorbe les écritures `false` tant que le core, lui,
 * tient le token pour visible. Aucun écrivain ne peut plus gagner la course.
 *
 * Effet de bord : puisque le mesh reste rendu, `_renderDetectionFilter` peut
 * enfin faire son travail. L'onde sonore s'affiche par-dessus l'art du token,
 * au lieu de ne rien afficher du tout. La fonctionnalité amont est rétablie,
 * pas supprimée.
 *
 * Portée volontairement réduite
 * -----------------------------
 *  - MJ uniquement : côté joueur, Visioner masque légitimement des tokens par
 *    le même mécanisme, on ne veut pas les révéler.
 *  - `document.hidden` respecté, ce qui préserve `hideFoundryHiddenTokens`.
 *  - `_pvCurrentViewHardHidden` respecté, ce qui préserve la vue
 *    « Current View / Observer ». Visioner repose ce drapeau à chaque refresh,
 *    et son propre chemin de hard-hide met `token.visible = false` avant de
 *    toucher au mesh, donc le garde s'efface devant lui.
 *
 * À désinstaller quand le bug amont sera corrigé.
 * Suivi : https://github.com/roi007leaf/pf2e-visioner/issues
 */

const MODULE_ID = 'visioner-fix-brasigen';
const GUARDED = Symbol.for(`${MODULE_ID}.guarded`);

/** Le core veut-il que ce mesh soit rendu ? Si oui, personne d'autre ne le masque. */
function coreWantsMeshShown(token) {
  return (
    token.visible === true &&
    token.renderable === true &&
    token.document?.hidden !== true &&
    token._pvCurrentViewHardHidden !== true
  );
}

function guardMesh(token) {
  const mesh = token?.mesh;
  if (!mesh || mesh[GUARDED]) return;

  for (const prop of ['visible', 'renderable']) {
    const descriptor = Object.getOwnPropertyDescriptor(mesh, prop);
    if (!descriptor || !('value' in descriptor)) continue;
    let value = descriptor.value;
    Object.defineProperty(mesh, prop, {
      configurable: true,
      enumerable: descriptor.enumerable,
      get: () => value,
      set(next) {
        if (next === false && coreWantsMeshShown(token)) return;
        value = next;
      },
    });
  }

  mesh[GUARDED] = true;
}

function guardAllMeshes() {
  for (const token of globalThis.canvas?.tokens?.placeables ?? []) guardMesh(token);
}

Hooks.once('ready', () => {
  if (!game.modules.get('pf2e-visioner')?.active) {
    console.log(`${MODULE_ID} | pf2e-visioner inactif, patch non appliqué`);
    return;
  }
  if (!game.user.isGM) {
    console.log(`${MODULE_ID} | joueur, patch non appliqué`);
    return;
  }

  guardAllMeshes();
  // Le mesh est recréé par Token#_draw, donc à chaque redessin du token.
  Hooks.on('drawToken', guardMesh);
  Hooks.on('canvasReady', guardAllMeshes);

  console.log(`${MODULE_ID} | actif`);
});
