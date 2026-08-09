# PF2e Visioner Fix – Brasigen Custom

Pansement pour [pf2e-visioner](https://github.com/roi007leaf/pf2e-visioner) 8.4.2 sur Foundry VTT 14.364 / PF2e 8.4.0.

## Le problème

Sur une scène avec **Token Vision** activé, déplacer un token fait disparaître complètement les autres tokens pendant environ cinq secondes. Ni l'art du token, ni l'onde sonore censée le remplacer. Se produit aussi bien en déplaçant un hazard qu'une créature.

## La cause

`showSoundwaveRenderSurface()` (`during-move-soundwave.js:233`) masque le mesh primaire pour ne laisser voir que l'onde sonore rendue en dessous :

```js
if ('visible' in target.mesh) target.mesh.visible = false;
if ('renderable' in target.mesh) target.mesh.renderable = false;
```

Mais Foundry 14.364 dessine cette onde **en rendant ce même mesh** à travers le filtre de détection, dans `Token#_renderDetectionFilter` :

```js
this.mesh.filters = Token.#DETECTION_FILTER_ARRAY;
this.mesh.worldAlpha = 1;
this.mesh.render(renderer);
```

Le core neutralise explicitement `tint` et `worldAlpha` pour que le rendu passe, mais pas `visible` ni `renderable`. Or `PIXI.Container#render` sort en première ligne sur `!this.visible || !this.renderable`.

Le code amont détruit donc exactement la surface dont l'onde a besoin pour exister. Le mesh ne rend ni l'art ni l'onde, et le token disparaît.

Les seules exemptions amont sont `target.controlled` et `isPartyActorToken(target)`. Ni le type d'acteur, ni les sens de l'observateur ne sont testés, ce qui explique que hazards et créatures soient touchés de la même façon.

### Ce que la mesure montre

Pendant tout l'épisode, `token.visible = 1` et `token.renderable = 1` — le core tient le token pour visible — tandis que `mesh.visible = 0`, `mesh.renderable = 0`, `detectionFilter` présent et `detectionFilterMesh` à visible / renderable / alpha = 1 / 1 / 1. Tout ce que Visioner pilote indique que l'onde devrait s'afficher, et l'écran est vide.

Le masquage survit d'environ cinq secondes à la fin du mouvement : le drapeau `__pf2eVisionerHasActivePendingTokenMovement` retombe presque aussitôt (`PENDING_MOVEMENT_TTL_MS = 2500`), mais la restauration n'arrive qu'au bout de `MAX_SETTLE_TICKS = 300` frames.

### Pourquoi aucun réglage ne suffit

- Dans `afterCoreRefresh` (`detection-token-refresh.js:147`), l'appel à `refreshSoundwavesForActiveMovement()` est inconditionnel, et trois wrappers libWrapper y mènent : `_refreshVisibility`, `_refreshState`, `_applyRenderFlags`.
- `grep` sur `scripts/settings.js` : aucune occurrence de « soundwave ».
- Le seul interrupteur amont est `scene.tokenVision === false` (`isSceneTokenVisionDisabled`), au prix du brouillard pour les joueurs.

## Le correctif

Le masquage est réécrit à chaque frame, depuis une boucle `requestAnimationFrame` (`ensureDuringMoveSoundwaveRefresh`, ligne 496) et depuis `afterCoreRefresh`. Réparer après coup sur un hook perd la course — c'est ce qui faisait clignoter la v1.0.0.

La v1.1.0 rend donc la propriété non masquable plutôt que de la réparer : un accesseur installé sur le mesh absorbe les écritures `false` tant que le core, lui, tient le token pour visible.

```js
set(next) {
  if (next === false && coreWantsMeshShown(token)) return;
  value = next;
}
```

Puisque le mesh reste rendu, `_renderDetectionFilter` peut enfin faire son travail : **l'onde sonore s'affiche par-dessus l'art du token**, au lieu de ne rien afficher du tout. La fonctionnalité amont est rétablie, pas supprimée.

Portée volontairement réduite :

- **MJ uniquement.** Côté joueur, Visioner masque légitimement des tokens par le même mécanisme.
- `document.hidden` respecté, ce qui préserve `hideFoundryHiddenTokens`.
- `_pvCurrentViewHardHidden` respecté, ce qui préserve la vue « Current View / Observer ». Visioner repose ce drapeau à chaque refresh, et son propre chemin de hard-hide met `token.visible = false` avant de toucher au mesh, donc le garde s'efface devant lui.

Le reste du module amont n'est pas touché : couverture automatique, tooltips, Seek/Hide, murs cachés, états de visibilité manuels.

## Installation

Dans Foundry, **Add-on Modules → Install Module**, coller l'URL du manifest :

```
https://github.com/Lightbearer-Fantasy/visioner-fix-brasigen-custom/releases/latest/download/module.json
```

## Désinstallation

À retirer dès que le bug amont sera corrigé. Suivi : <https://github.com/roi007leaf/pf2e-visioner/issues>
