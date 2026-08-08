/**
 * PF2e Visioner Fix – Brasigen Custom
 *
 * Symptôme corrigé
 * ----------------
 * Sur une scène avec Token Vision activé, déplacer un token (typiquement un
 * hazard) fait disparaître l'image de tous les autres tokens. Le cadre, le nom
 * et les barres restent dessinés. Les tokens réapparaissent seuls au bout de
 * quelques secondes, ou immédiatement si on les sélectionne.
 *
 * Cause, établie par capture de pile
 * ----------------------------------
 *   showSoundwaveRenderSurface        pf2e-visioner/scripts/services/during-move-soundwave.js
 *   refreshSoundwavesForActiveMovement            idem
 *   afterCoreRefresh                  pf2e-visioner/scripts/services/Detection/detection-token-refresh.js
 *   wrapTokenRefreshVisibility        libWrapper sur Token.prototype._refreshVisibility
 *
 * showSoundwaveRenderSurface() applique :
 *   if ('visible' in target.mesh) target.mesh.visible = false;
 *   if ('renderable' in target.mesh) target.mesh.renderable = false;
 * afin de ne laisser voir que l'onde sonore rendue en dessous. Quand cette onde
 * n'est pas dessinée, il ne reste rien.
 *
 * Les seules exemptions du module amont sont `target.controlled` et
 * `isPartyActorToken(target)`. Le type d'acteur et les sens de l'observateur ne
 * sont pas testés. Aucun réglage de pf2e-visioner ne gate cet appel : dans
 * afterCoreRefresh il est inconditionnel, et le wrapper sur _refreshVisibility
 * est enregistré sans lecture de réglage. Le seul interrupteur amont est
 * scene.tokenVision === false, qui coûte le brouillard aux joueurs.
 *
 * Correctif
 * ---------
 * Le core émet le hook `refreshToken` après _applyRenderFlags
 * (foundry.mjs:54731), donc après _refreshVisibility et après le code que
 * Visioner y greffe. On y réapplique la valeur calculée par le core à
 * foundry.mjs:171985 :
 *     mesh.visible = token.visible && token.renderable
 *
 * Portée volontairement réduite
 * -----------------------------
 *  - MJ uniquement : côté joueur, Visioner masque légitimement des tokens par
 *    le même mécanisme, on ne veut pas les révéler.
 *  - Les tokens masqués via Foundry (document.hidden) sont laissés intacts, ce
 *    qui préserve le réglage hideFoundryHiddenTokens de Visioner.
 *
 * Effets de bord assumés : plus d'onde sonore pendant les déplacements, et la
 * vue « Current View / Observer » de Visioner ne masquera plus rien côté MJ.
 *
 * À désinstaller quand le bug amont sera corrigé.
 * Suivi : https://github.com/roi007leaf/pf2e-visioner/issues
 */

const MODULE_ID = "visioner-fix-brasigen";

Hooks.once("ready", () => {
    if (!game.modules.get("pf2e-visioner")?.active) {
        console.log(`${MODULE_ID} | pf2e-visioner inactif, patch non appliqué`);
        return;
    }

    Hooks.on("refreshToken", (token) => {
        if (!game.user.isGM) return;
        if (token.document?.hidden) return;

        const mesh = token.mesh;
        if (!mesh) return;

        if (mesh.renderable !== true) mesh.renderable = true;

        const expected = token.visible && token.renderable;
        if (mesh.visible !== expected) mesh.visible = expected;
    });

    console.log(`${MODULE_ID} | actif`);
});
