# PF2e Visioner Fix – Brasigen Custom

Pansement pour [pf2e-visioner](https://github.com/roi007leaf/pf2e-visioner) 8.4.2 sur Foundry VTT 14.364 / PF2e 8.4.0.

## Le problème

Sur une scène avec **Token Vision** activé, déplacer un token fait disparaître l'image de tous les autres tokens. Le cadre, le nom et les barres de vie restent affichés. Les tokens réapparaissent seuls au bout de quelques secondes, ou immédiatement si on les sélectionne.

Le symptôme est particulièrement visible en déplaçant un hazard.

## La cause

Capturée par piège de setter sur `mesh.visible`, avec pile d'appel :

```
showSoundwaveRenderSurface          pf2e-visioner/scripts/services/during-move-soundwave.js
refreshSoundwavesForActiveMovement  idem
afterCoreRefresh                    pf2e-visioner/scripts/services/Detection/detection-token-refresh.js
wrapTokenRefreshVisibility          libWrapper sur Token.prototype._refreshVisibility
```

`showSoundwaveRenderSurface()` applique :

```js
if ('visible' in target.mesh) target.mesh.visible = false;
if ('renderable' in target.mesh) target.mesh.renderable = false;
```

pour ne laisser voir que l'onde sonore rendue en dessous. Quand cette onde n'est pas dessinée, il ne reste rien à l'écran.

Les seules exemptions amont sont `target.controlled` et `isPartyActorToken(target)`. Ni le type d'acteur, ni les sens de l'observateur ne sont testés.

La restauration après quelques secondes vient du core lui-même, `Token#_refreshVisibility` (`foundry.mjs:171985`), une fois le déplacement terminé.

### Pourquoi aucun réglage ne suffit

- Dans `afterCoreRefresh`, l'appel à `refreshSoundwavesForActiveMovement()` est inconditionnel.
- Le wrapper sur `Token.prototype._refreshVisibility` est enregistré sans lecture de réglage.
- Couper **Enable Auto-Visibility System** ne change rien (vérifié empiriquement).
- Le seul interrupteur amont est `scene.tokenVision === false` (`isSceneTokenVisionDisabled`), au prix du brouillard pour les joueurs.

## Le correctif

Le core émet le hook `refreshToken` après `_applyRenderFlags` (`foundry.mjs:54731`), donc après `_refreshVisibility` et après le code que Visioner y greffe. Le module y réapplique la valeur calculée par le core :

```js
mesh.visible = token.visible && token.renderable;
```

Portée volontairement réduite :

- **MJ uniquement.** Côté joueur, Visioner masque légitimement des tokens par le même mécanisme.
- Les tokens masqués via Foundry (`document.hidden`) sont laissés intacts, ce qui préserve le réglage `hideFoundryHiddenTokens`.

## Effets de bord assumés

- Plus d'onde sonore pendant les déplacements. Elle n'était de toute façon pas dessinée.
- La vue « Current View / Observer » de Visioner ne masquera plus rien côté MJ.

Le reste du module amont n'est pas touché : couverture automatique, tooltips, Seek/Hide, murs cachés, états de visibilité manuels.

## Installation

Dans Foundry, **Add-on Modules → Install Module**, coller l'URL du manifest :

```
https://github.com/Lightbearer-Fantasy/visioner-fix-brasigen-custom/releases/latest/download/module.json
```

## Désinstallation

À retirer dès que le bug amont sera corrigé.
