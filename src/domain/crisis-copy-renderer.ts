// FILE: src/domain/crisis-copy-renderer.ts
// LAYER: 1 - Domain
// PURPOSE: Render the owner-written crisis copy the person sees, filled with their name.
// ALLOWED IMPORTS: ../contracts/safety.ts (CrisisState), ../contracts/snapshot.ts (CrisisPanelView, CrisisChoiceView), ../contracts/config.ts (CrisisScriptConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: displayName: string; crisis: CrisisState (resourcesExpanded); script: CrisisScriptConfig (responderLines, resourceTitle, resourceLines, choicePromptText, resumeLabel, stayLabel, stayClosingLines, nameToken)
// OUTPUTS: renderSupportText -> string (non-empty); renderStayClosing -> string (non-empty); renderPanel -> CrisisPanelView; renderChoice -> CrisisChoiceView
// STATUS: TRANSLATED

// SIGNATURE: renderSupportText(displayName: string, script: CrisisScriptConfig): string; renderStayClosing(displayName: string, script: CrisisScriptConfig): string; renderPanel(crisis: CrisisState, script: CrisisScriptConfig): CrisisPanelView; renderChoice(script: CrisisScriptConfig): CrisisChoiceView

import type { CrisisState } from '../contracts/safety';
import type { CrisisChoiceView, CrisisPanelView } from '../contracts/snapshot';
import type { CrisisScriptConfig } from '../contracts/config';

// STEP 1: Fill a line: replace every script.nameToken with displayName by plain global string replace (never a regex built from the name). A name cannot add a token: intake-validator.ts rejects token delimiters.
function fillName(line: string, displayName: string, script: CrisisScriptConfig): string {
	return script.nameToken.length === 0 ? line : line.split(script.nameToken).join(displayName);
}
// STEP 2: renderSupportText: fill each responderLines entry in order and join them with '\n', the line separator contracts/transcript.ts declares for crisis_script. run-crisis-beat.ts stores the result as ONE crisis_script entry (speaker = script.responderSlug, crisisFlagged true) per support beat, and the renderer splits it on '\n'. content-validator rejects any configured line that itself contains '\n'.
export function renderSupportText(displayName: string, script: CrisisScriptConfig): string {
	return script.responderLines.map((line) => fillName(line, displayName, script)).join('\n');
}
// STEP 3: renderStayClosing: fill each stayClosingLines entry and join them with '\n' the same way. resolve-crisis-choice.ts stores it as ONE room_line entry in the Stay commit.
export function renderStayClosing(displayName: string, script: CrisisScriptConfig): string {
	return script.stayClosingLines.map((line) => fillName(line, displayName, script)).join('\n');
}
// STEP 4: renderPanel: { expanded: crisis.resourcesExpanded, title: script.resourceTitle, resourceLines: script.resourceLines }. The banner and every helpline number are always rendered; expanded only adds emphasis and never returns to false once true.
export function renderPanel(crisis: CrisisState, script: CrisisScriptConfig): CrisisPanelView {
	return { expanded: crisis.resourcesExpanded, title: script.resourceTitle, resourceLines: [...script.resourceLines] };
}
// STEP 5: renderChoice: { promptText: script.choicePromptText, resumeLabel: script.resumeLabel, stayLabel: script.stayLabel }, verbatim. The projector puts it in RoomSnapshot.crisisChoice; no component holds its own copy.
export function renderChoice(script: CrisisScriptConfig): CrisisChoiceView {
	return { promptText: script.choicePromptText, resumeLabel: script.resumeLabel, stayLabel: script.stayLabel };
}
// STEP 6: Nothing in this file calls or imitates a model. The crisis response is owner-reviewed copy from crisis-script.data.ts; this file only fills the name token and joins lines.
