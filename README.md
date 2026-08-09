# PF2e Visioner Fix – Brasigen Custom

Pour [pf2e-visioner](https://github.com/roi007leaf/pf2e-visioner) 8.4.2 sur Foundry VTT 14.364 / PF2e 8.4.0.

## Ce que fait la v2.0.0

Garde l'automatisation de **Cover** de pf2e-visioner, et neutralise toute sa **couche vision / détection**, en attendant un correctif amont.

## Pourquoi un module et pas un réglage

Il n'existe aucun réglage pour ça. Vérifié au source de 8.4.2 :

- `initializeDetectionWrapper()` est appelé sans condition (`main.js:138`, dans le hook `init`) ;
- `registerDetectionWrappers()` enregistre ses wrappers sans lire un seul réglage ;
- `isSceneTokenVisionDisabled()` ne teste que `scene.tokenVision === false`, seule porte de sortie, au prix du brouillard pour les joueurs.

Mesuré en jeu de surcroît : le bug d'affichage se produit avec `autoVisibilityEnabled` déjà à `false`. Couper l'AVS ne coupe pas la couche de détection.

La séparation est en revanche nette dans le code amont. L'automatisation de Cover ne tient qu'à **un seul** wrapper, `game.pf2e.Check.roll` (`cover/auto-cover/AutoCoverHooks.js:339`), et `scripts/cover/` ne référence ni `getVisionerVisibilityBetweenTokens` ni `getVisibilityMap`. Tout le reste peut donc partir.

## Méthode

`libWrapper.unregister(package_id, target, fail)` ne vérifie pas l'appelant : il résout le package par l'id qu'on lui passe. Le seul prérequis est d'agir après le hook `libWrapper.Ready`, ce que garantit `ready`.

Le module retire nommément 23 cibles — détection core, détection Token, Peek, contrôles de porte — et laisse `game.pf2e.Check.roll`. Le détail est journalisé dans la console au démarrage :

```
visioner-fix-brasigen | couche vision retirée : 23/23 cibles, 0 échec(s). Conservé : game.pf2e.Check.roll (Cover).
```

Les wrappers étant retirés après que Visioner a pu masquer des tokens au chargement de la scène, un passage de nettoyage relâche l'état laissé derrière — interaction, surfaces de chrome, `_pvCurrentViewHardHidden` — à partir des valeurs d'origine que Visioner avait lui-même capturées. `token.visible` n'est pas forcé : le core le recalcule, et lui seul sait ce qu'un joueur a le droit de voir.

## Filet de sécurité hérité de la v1.1.0

Le garde de mesh de la v1.1.0 est conservé, côté MJ. Il corrige le défaut suivant, qui ne peut plus se déclencher une fois les wrappers retirés, mais qui resurgirait si le retrait échouait.

`showSoundwaveRenderSurface()` (`during-move-soundwave.js:233`) masque le mesh primaire pour laisser voir l'onde sonore :

```js
if ('visible' in target.mesh) target.mesh.visible = false;
if ('renderable' in target.mesh) target.mesh.renderable = false;
```

Mais Foundry dessine cette onde **en rendant ce même mesh** à travers le filtre de détection, dans `Token#_renderDetectionFilter` :

```js
this.mesh.filters = Token.#DETECTION_FILTER_ARRAY;
this.mesh.worldAlpha = 1;
this.mesh.render(renderer);
```

Le core neutralise explicitement `tint` et `worldAlpha` pour que le rendu passe, mais pas `visible` ni `renderable`. Or `PIXI.Container#render` sort en première ligne sur `!this.visible || !this.renderable`. Ni l'art, ni l'onde : le token disparaît environ cinq secondes, jusqu'à ce que `MAX_SETTLE_TICKS = 300` frames le restaure.

Le garde installe un accesseur sur le mesh qui absorbe les écritures `false` tant que le core tient le token pour visible. Réparer après coup sur un hook ne suffisait pas : le masquage est réécrit à chaque frame, depuis une boucle `requestAnimationFrame` et depuis `afterCoreRefresh`.

### Test de lecture en jeu

Pendant un déplacement de token :

- **aucune onde sonore visible** → le retrait des wrappers a fonctionné ;
- **une vaguelette par-dessus les tokens** → le retrait a échoué, c'est le garde de mesh qui tient, comportement de la v1.1.0.

## Ce qui n'est pas traité

Les bugs d'affichage côté joueur — tokens qui clignotent ou deviennent non ciblables — ne sont pas diagnostiqués. Retirer la couche vision devrait les faire disparaître avec elle, puisque le hard-hide de `current-view-hard-hide.js` n'a plus de point d'entrée, mais **ce n'est pas démontré**.

## Historique

- **2.0.0** — retrait de la couche vision, Cover conservé.
- **1.1.0** — garde de mesh non masquable. Source conservée dans `versions/v1.1.0-mesh-guard/`.
- **1.0.0** — réparation sur le hook `refreshToken`. Échec : perdait la course contre les écritures à la frame.

## Installation

Dans Foundry, **Add-on Modules → Install Module**, coller l'URL du manifest :

```
https://github.com/Lightbearer-Fantasy/visioner-fix-brasigen-custom/releases/latest/download/module.json
```

## Désinstallation

À retirer dès que le bug amont sera corrigé. Suivi : <https://github.com/roi007leaf/pf2e-visioner/issues>
