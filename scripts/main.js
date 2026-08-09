/**
 * PF2e Visioner Fix – Brasigen Custom
 *
 * Objectif
 * --------
 * Garder l'automatisation de Cover de pf2e-visioner, et neutraliser toute sa
 * couche vision/détection, en attendant un correctif amont.
 *
 * Pourquoi un module et pas un réglage
 * ------------------------------------
 * Il n'existe aucun réglage pour ça, vérifié au source de 8.4.2 :
 *  - `initializeDetectionWrapper()` est appelé sans condition (main.js:138,
 *    dans le hook `init`) ;
 *  - `registerDetectionWrappers()` enregistre ses wrappers sans lire un seul
 *    réglage ;
 *  - `isSceneTokenVisionDisabled()` ne teste que `scene.tokenVision === false`,
 *    seule porte de sortie, au prix du brouillard pour les joueurs.
 * Mesuré en jeu de surcroît : le bug se produit avec `autoVisibilityEnabled`
 * déjà à `false`. Couper l'AVS ne coupe pas la couche de détection.
 *
 * La séparation est nette dans le code amont : l'automatisation de Cover ne
 * tient qu'à un seul wrapper, `game.pf2e.Check.roll`
 * (cover/auto-cover/AutoCoverHooks.js:339), et `scripts/cover/` ne référence ni
 * `getVisionerVisibilityBetweenTokens` ni `getVisibilityMap`. On peut donc
 * retirer tout le reste sans toucher au Cover.
 *
 * Méthode
 * -------
 * `libWrapper.unregister(package_id, target, fail)` ne vérifie pas l'appelant :
 * il résout le package par l'id qu'on lui passe. Le seul prérequis est d'agir
 * après le hook `libWrapper.Ready`, ce que garantit `ready`. On retire donc
 * nommément les wrappers de la couche vision, et on laisse `game.pf2e.Check.roll`.
 *
 * Filet de sécurité
 * -----------------
 * Le garde de mesh de la v1.1.0 est conservé. Il corrige le défaut suivant, qui
 * ne peut plus se déclencher une fois les wrappers retirés, mais qui resurgirait
 * si le retrait échouait :
 *
 *   `showSoundwaveRenderSurface()` (during-move-soundwave.js:233) masque le mesh
 *   primaire pour laisser voir l'onde sonore, alors que
 *   `Token#_renderDetectionFilter` dessine cette onde EN RENDANT CE MÊME MESH,
 *   et que `PIXI.Container#render` sort en première ligne sur
 *   `!this.visible || !this.renderable`. Ni l'art, ni l'onde.
 *
 * D'où un test de lecture simple en jeu : pendant un déplacement,
 *  - aucune onde sonore visible  => le retrait des wrappers a fonctionné ;
 *  - une vaguelette par-dessus les tokens => le retrait a échoué et c'est le
 *    garde de mesh qui tient, comme en v1.1.0.
 *
 * Ce qui n'est pas traité : les bugs d'affichage côté joueur (tokens qui
 * clignotent ou deviennent non ciblables) ne sont pas diagnostiqués. Retirer la
 * couche vision devrait les faire disparaître avec elle, puisque le hard-hide
 * de `current-view-hard-hide.js` n'a plus de point d'entrée, mais ce n'est pas
 * démontré.
 */

const MODULE_ID = 'visioner-fix-brasigen';
const VISIONER_ID = 'pf2e-visioner';

/** Conservé : c'est tout ce dont l'automatisation de Cover a besoin. */
const KEPT_TARGET = 'game.pf2e.Check.roll';

/** Wrappers de la couche vision/détection de pf2e-visioner 8.4.2, à retirer. */
const BLOCKED_TARGETS = [
  // Détection, côté core — detection-wrapper-registration.js:31
  'foundry.canvas.perception.DetectionMode.prototype.testVisibility',
  'foundry.canvas.groups.CanvasVisibility.prototype.testVisibility',
  'CONFIG.Canvas.detectionModes.basicSight._canDetect',
  'CONFIG.Canvas.detectionModes.lightPerception._canDetect',
  'CONFIG.Canvas.detectionModes.hearing._canDetect',
  'CONFIG.Canvas.detectionModes.feelTremor._canDetect',
  // Détection, côté Token — detection-wrapper-registration.js:70
  'foundry.canvas.placeables.Token.prototype._canHover',
  'foundry.canvas.placeables.Token.prototype._onHoverIn',
  'foundry.canvas.placeables.Token.prototype._isVisionSource',
  'foundry.canvas.placeables.Token.prototype._refreshVisibility',
  'foundry.canvas.placeables.Token.prototype._refreshTooltip',
  'foundry.canvas.placeables.Token.prototype.control',
  'foundry.canvas.placeables.Token.prototype._renderDetectionFilter',
  'foundry.canvas.placeables.Token.prototype._applyRenderFlags', // Foundry 13 seulement
  'foundry.canvas.placeables.Token.prototype._onDragLeftMove',
  'foundry.canvas.placeables.Token.prototype.initializeSources',
  'TokenDocument.prototype.prepareBaseData',
  // Peek — peek-vision-wrapper.js et peek-door-control.js
  'foundry.canvas.placeables.Token.prototype._getVisionSourceData',
  'foundry.canvas.placeables.Token.prototype._getLightSourceData',
  'foundry.canvas.sources.PointVisionSource.prototype.initialize',
  'foundry.canvas.sources.PointLightSource.prototype.initialize',
  'foundry.canvas.sources.PointDarknessSource.prototype.initialize',
  'foundry.canvas.containers.DoorControl.prototype._onMouseOver',
  'foundry.canvas.containers.DoorControl.prototype._onMouseOut',
];

function disableVisionLayer() {
  const removed = [];
  const failed = [];
  for (const target of BLOCKED_TARGETS) {
    try {
      // fail = false : une cible non enregistrée sur cette version est ignorée
      // en silence, ce qui est le cas voulu de _applyRenderFlags sur Foundry 14.
      libWrapper.unregister(VISIONER_ID, target, false);
      removed.push(target);
    } catch (error) {
      failed.push({ target, error: String(error) });
    }
  }
  return { removed, failed };
}

/**
 * Les wrappers ayant été retirés après que Visioner a pu masquer des tokens au
 * chargement de la scène, on relâche l'état laissé derrière. Les valeurs
 * d'origine sont celles que Visioner a lui-même capturées.
 * Voir `releaseCurrentViewHardHide` dans current-view-hard-hide.js:330.
 */
function releaseLeftoverHardHide(token) {
  let released = false;

  const interaction = token._pvHardHiddenInteractionState;
  if (interaction) {
    token.eventMode = interaction.eventMode;
    token.cursor = interaction.cursor;
    token.hitArea = interaction.hitArea;
    token.interactiveChildren = interaction.interactiveChildren;
    delete token._pvHardHiddenInteractionState;
    released = true;
  }

  const chrome = token._pvHardHiddenChromeVisibility;
  if (chrome) {
    for (const entry of chrome) {
      try {
        if (entry.surface && 'visible' in entry.surface) entry.surface.visible = entry.visible;
      } catch {
        /* surface détruite entre-temps */
      }
    }
    delete token._pvHardHiddenChromeVisibility;
    released = true;
  }

  if (token._pvCurrentViewHardHidden === true) {
    token._pvCurrentViewHardHidden = false;
    token.renderable = true;
    // On ne force pas `token.visible` : le core le recalcule, et lui seul sait
    // ce qu'un joueur a le droit de voir. `_refreshVisibility` n'est plus
    // enveloppé, donc son résultat est propre.
    token.renderFlags?.set({ refreshVisibility: true, refreshState: true });
    released = true;
  }

  return released;
}

// --- Filet de sécurité : garde de mesh, cf. v1.1.0 ---------------------------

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

function forEachToken(fn) {
  let count = 0;
  for (const token of globalThis.canvas?.tokens?.placeables ?? []) {
    try {
      if (fn(token)) count += 1;
    } catch (error) {
      console.warn(`${MODULE_ID} | token ignoré`, token?.name, error);
    }
  }
  return count;
}

Hooks.once('ready', () => {
  if (!game.modules.get(VISIONER_ID)?.active) {
    console.log(`${MODULE_ID} | pf2e-visioner inactif, patch non appliqué`);
    return;
  }

  if (game.modules.get('lib-wrapper')?.active && typeof libWrapper?.unregister === 'function') {
    const { removed, failed } = disableVisionLayer();
    console.log(
      `${MODULE_ID} | couche vision retirée : ${removed.length}/${BLOCKED_TARGETS.length} cibles, ` +
        `${failed.length} échec(s). Conservé : ${KEPT_TARGET} (Cover).`,
      { removed, failed },
    );
    const cleaned = forEachToken(releaseLeftoverHardHide);
    if (cleaned) console.log(`${MODULE_ID} | état de masquage relâché sur ${cleaned} token(s)`);
  } else {
    console.warn(`${MODULE_ID} | libWrapper absent, la couche vision reste active`);
  }

  // Filet de sécurité, MJ uniquement.
  if (game.user.isGM) {
    forEachToken(guardMesh);
    Hooks.on('drawToken', guardMesh);
    Hooks.on('canvasReady', () => forEachToken(guardMesh));
  }

  console.log(`${MODULE_ID} | actif`);
});
